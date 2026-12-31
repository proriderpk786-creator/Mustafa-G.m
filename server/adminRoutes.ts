import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { db } from './db.ts';
import { requireRole, type AuthedRequest } from './auth.ts';
import { emitToAll, emitToRole, emitToUser, getWsHealthMetrics, normalizeFleetCategoryId } from './ws.ts';
import { getDispatchHealthSnapshot } from './dispatchQueue.ts';
import { getPushSubscriptionStats, sendPushBroadcastAll, sendPushToUser } from './push.ts';
import {
  buildMonthlySchedulePayload,
  computeMonthlyAgreementFinancials,
  invalidatePublicConfigCache,
  purgeExpiredBookings,
  refundMonthlyAdvanceIfEligible,
  refreshPartnerBusyState,
  resolveMonthlyCommissionRate,
  resolveMonthlyWalletRule,
  settleVerifiedMonthlyDays,
  syncMonthlyContactUnlock,
} from './routes.ts';
import { runAdminAiAssistantInteraction } from './gemini.ts';
import { createDatabaseBackup, getSafeBackupFilePath, listDatabaseBackups } from './backup.ts';

function genId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export function registerAdminRoutes(app: Express) {
  app.get('/api/admin/dispatch-health', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    res.json({
      ws: getWsHealthMetrics(),
      dispatch: getDispatchHealthSnapshot(),
      push: getPushSubscriptionStats(),
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/admin/push/broadcast', requireRole('admin'), async (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const body = String(req.body?.body || '').trim().slice(0, 280);
    const url = String(req.body?.url || '').trim().slice(0, 240);
    const rawRole = String(req.body?.targetRole || 'all').trim();
    const targetRole: 'all' | 'partner' | 'passenger' =
      rawRole === 'partner' || rawRole === 'passenger' ? rawRole : 'all';

    if (!title || !body) {
      res.status(400).json({ error: 'Title and message body are required for push broadcast.' });
      return;
    }
    if (url && !url.startsWith('/')) {
      res.status(400).json({ error: 'Broadcast URL must be a relative in-app path starting with /.' });
      return;
    }

    const stats = await sendPushBroadcastAll({
      title,
      body,
      url: url || undefined,
      targetRole,
      urgent: req.body?.urgent !== false,
    });
    res.json({ ok: true, targetRole, ...stats });
  });

  app.get('/api/admin/overview', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const totalPassengers = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'passenger'`).get() as any).c;
    const totalPartners = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'partner'`).get() as any).c;
    const pendingPartners = (
      db.prepare(`SELECT COUNT(*) as c FROM partner_profiles WHERE verification_status IN ('documents_pending', 'under_review')`).get() as any
    ).c;
    const activeBookings = (
      db.prepare(`SELECT COUNT(*) as c FROM bookings WHERE status IN ('searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started')`).get() as any
    ).c;
    const completedBookings = (db.prepare(`SELECT COUNT(*) as c FROM bookings WHERE status = 'completed'`).get() as any).c;
    const pendingMonthlyAppsCount = (
      db.prepare(`
        SELECT COUNT(*) as c
        FROM booking_applications ba
        JOIN bookings b ON b.id = ba.booking_id
        WHERE ba.status = 'pending' AND b.partner_id IS NULL AND b.status IN ('searching', 'negotiating')
      `).get() as any
    ).c;
    const revenueRow = db
      .prepare(`
        SELECT COALESCE(SUM(CASE WHEN status = 'completed' THEN total_bill_pkr ELSE 0 END), 0) AS gmv,
               COALESCE(SUM(
                 CASE
                   WHEN booking_mode = 'schedule' AND COALESCE(escrow_commission_pkr, 0) > 0 THEN escrow_commission_pkr
                   WHEN status = 'completed' THEN commission_pkr
                   ELSE 0
                 END
               ), 0) AS commission
        FROM bookings
      `)
      .get() as { gmv: number; commission: number };

    const onlinePartners = db
      .prepare(`
        SELECT u.id, u.full_name, u.phone, u.whatsapp, u.city, pp.vehicle_name, pp.vehicle_number, pp.vehicle_category_id, pp.current_lat, pp.current_lng, pp.last_location_at, pp.is_busy
        FROM partner_profiles pp
        JOIN users u ON u.id = pp.user_id
        WHERE pp.verification_status = 'approved' AND pp.is_online = 1
      `)
      .all();

    const mapBookings = db
      .prepare(`
        SELECT id, service_type, status, pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, total_bill_pkr
        FROM bookings
        WHERE status NOT IN ('cancelled')
        ORDER BY created_at DESC LIMIT 40
      `)
      .all();

    res.json({
      kpis: {
        totalPassengers,
        totalPartners,
        pendingPartners,
        activeBookings,
        completedBookings,
        pendingMonthlyAppsCount,
        gmvPkr: revenueRow.gmv,
        commissionPkr: revenueRow.commission,
      },
      onlinePartners,
      mapBookings,
    });
  });

  app.get('/api/admin/partners', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const partners = db
      .prepare(`
        SELECT u.id, u.full_name, u.phone, u.whatsapp, u.email, u.city, u.operating_area, u.phone_verified, u.status AS user_status, u.created_at,
               pp.*,
               (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = u.id AND cb.status = 'completed') AS completed_trips_count,
               (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = u.id) AS avg_rating,
               (SELECT COUNT(*) FROM booking_ratings br WHERE br.partner_id = u.id) AS rating_count,
               MAX(0, (
                 (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = u.id AND role = 'partner' AND status = 'confirmed' AND type IN ('credit', 'settlement')) -
                 (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = u.id AND role = 'partner' AND status = 'confirmed' AND type IN ('commission', 'withdrawal')) -
                 (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = u.id AND role = 'partner' AND status = 'pending' AND type = 'withdrawal')
               )) AS wallet_balance_pkr
        FROM users u
        LEFT JOIN partner_profiles pp ON pp.user_id = u.id
        WHERE u.role = 'partner'
        ORDER BY COALESCE(pp.updated_at, u.created_at) DESC
      `)
      .all() as any[];

    const docsStmt = db.prepare(`
      SELECT id, partner_id, doc_type, file_name,
             '' AS file_data_url,
             CASE WHEN LENGTH(COALESCE(file_data_url, '')) > 10 THEN 1 ELSE 0 END AS has_file,
             status, expiry_date, is_public, review_notes, uploaded_at
      FROM partner_documents
      WHERE partner_id = ?
    `);
    const aiLogStmt = db.prepare(
      'SELECT * FROM partner_ai_verification_logs WHERE partner_id = ? ORDER BY created_at DESC LIMIT 1'
    );
    const normalizePhone = (raw?: string | null) => {
      const d = String(raw || '').replace(/\D+/g, '');
      const normalized = d.startsWith('92') && d.length >= 11 ? `0${d.slice(2)}` : d;
      if (normalized.length < 10) return '';
      if (/^0+$/.test(normalized) || /^030{8,9}$/.test(normalized)) return '';
      return normalized;
    };
    const isSyntheticEmail = (em: string) =>
      !em || em.endsWith('@prorider.pk') || em.endsWith('@phone.prorider.pk');
    const statusPriority = (s?: string) =>
      s === 'approved' ? 5 : s === 'under_review' ? 4 : s === 'documents_pending' ? 3 : s === 'incomplete' ? 2 : 1;

    const dedupMap = new Map<string, any>();
    const emailToKey = new Map<string, string>();
    const phoneToKey = new Map<string, string>();

    for (const p of partners) {
      const docs = docsStmt.all(p.id) as any[];
      const aiRow = aiLogStmt.get(p.id) as any;
      const aiVerification = aiRow
        ? {
            id: aiRow.id,
            status: aiRow.status,
            vehicle_type: aiRow.vehicle_type,
            make: aiRow.make,
            model: aiRow.model,
            year: aiRow.model_year ?? null,
            engine_cc: aiRow.engine_cc ?? null,
            plate_number_doc: aiRow.plate_number_doc,
            plate_number_photo: aiRow.plate_number_photo,
            plate_match: Boolean(aiRow.plate_match),
            visual_model_match: Boolean(aiRow.visual_model_match),
            owner_name: aiRow.owner_name,
            full_name_cnic: aiRow.full_name_cnic,
            full_name_license: aiRow.full_name_license,
            name_match: Boolean(aiRow.name_match),
            cnic_number: aiRow.cnic_number,
            license_number: aiRow.license_number,
            license_expiry_date: aiRow.license_expiry_date,
            license_vehicle_class: aiRow.license_vehicle_class,
            license_valid: Boolean(aiRow.license_valid),
            assigned_category: aiRow.assigned_category_label,
            assigned_category_id: aiRow.assigned_category_id,
            confidence_score: Number(aiRow.confidence_score || 0),
            flags: (() => {
              try {
                return JSON.parse(aiRow.flags_json || '[]');
              } catch {
                return [];
              }
            })(),
            images_checked: (() => {
              try {
                return JSON.parse(aiRow.images_checked_json || '[]');
              } catch {
                return [];
              }
            })(),
            category_locked: Boolean(aiRow.category_locked),
            created_at: aiRow.created_at,
          }
        : null;
      const mapped = {
        ...p,
        user_id: p.user_id || p.id,
        service_eligibility: JSON.parse(p.service_eligibility || '[]'),
        pending_vehicle_review: p.pending_vehicle_review ? JSON.parse(p.pending_vehicle_review) : null,
        documents: docs,
        docs_count: docs.length,
        ai_verification: aiVerification,
      };
      const emailKey = String(mapped.email || '').trim().toLowerCase();
      const realEmailKey = !isSyntheticEmail(emailKey) ? emailKey : '';
      const phoneKey = normalizePhone(mapped.phone);
      const emailMatchedKey = realEmailKey ? emailToKey.get(realEmailKey) || '' : '';
      const phoneCandidateKey = phoneKey ? phoneToKey.get(phoneKey) || '' : '';
      const phoneCandidateRow = phoneCandidateKey ? dedupMap.get(phoneCandidateKey) : null;
      const phoneCandidateRealEmail =
        phoneCandidateRow && !isSyntheticEmail(String(phoneCandidateRow.email || '').trim().toLowerCase())
          ? String(phoneCandidateRow.email).trim().toLowerCase()
          : '';
      const safePhoneMatch =
        Boolean(phoneCandidateKey) &&
        (!realEmailKey || !phoneCandidateRealEmail || realEmailKey === phoneCandidateRealEmail);

      const matchKey =
        emailMatchedKey ||
        (safePhoneMatch ? phoneCandidateKey : '') ||
        mapped.user_id;

      const existing = dedupMap.get(matchKey);
      if (!existing) {
        dedupMap.set(matchKey, mapped);
        if (realEmailKey) emailToKey.set(realEmailKey, matchKey);
        if (phoneKey) phoneToKey.set(phoneKey, matchKey);
      } else {
        const mergedDocsMap = new Map<string, any>();
        for (const d of [...(existing.documents || []), ...(mapped.documents || [])]) {
          if (d?.doc_type) {
            const prevDoc = mergedDocsMap.get(d.doc_type);
            if (!prevDoc || d.status === 'approved') mergedDocsMap.set(d.doc_type, d);
          }
        }
        const preferMapped = statusPriority(mapped.verification_status) > statusPriority(existing.verification_status);
        const primary = preferMapped ? mapped : existing;
        const secondary = preferMapped ? existing : mapped;
        const isRealNum = (v?: string | null) => {
          const s = String(v || '').trim();
          return Boolean(s && !s.startsWith('G-') && !s.startsWith('E-') && !s.startsWith('P-') && !s.startsWith('R-') && s.replace(/\D/g, '').length >= 7);
        };
        const mergedPhone = isRealNum(primary.phone)
          ? primary.phone
          : isRealNum(secondary.phone)
          ? secondary.phone
          : primary.phone || secondary.phone;
        const mergedWhatsapp = isRealNum(primary.whatsapp)
          ? primary.whatsapp
          : isRealNum(secondary.whatsapp)
          ? secondary.whatsapp
          : isRealNum(mergedPhone)
          ? mergedPhone
          : '';
        const mergedDocs = Array.from(mergedDocsMap.values());
        dedupMap.set(matchKey, {
          ...secondary,
          ...primary,
          phone: mergedPhone,
          whatsapp: mergedWhatsapp,
          email: primary.email || secondary.email,
          wallet_balance_pkr: Math.max(Number(existing.wallet_balance_pkr || 0), Number(mapped.wallet_balance_pkr || 0)),
          documents: mergedDocs,
          docs_count: mergedDocs.length,
        });
        if (realEmailKey && !emailToKey.has(realEmailKey)) emailToKey.set(realEmailKey, matchKey);
        if (phoneKey && !phoneToKey.has(phoneKey)) phoneToKey.set(phoneKey, matchKey);
      }
    }

    res.json({ partners: Array.from(dedupMap.values()) });
  });

  app.get('/api/admin/partners/:id/documents', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const partnerId = String(req.params.id || '').trim();
    if (!partnerId) {
      res.status(400).json({ error: 'Partner ID is required.' });
      return;
    }
    const documents = db
      .prepare('SELECT * FROM partner_documents WHERE partner_id = ? ORDER BY uploaded_at DESC')
      .all(partnerId);
    res.json({ partnerId, documents });
  });

  app.post('/api/admin/partners/:id/review', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const partnerId = req.params.id;
    const { verificationStatus, adminNotes, approvePendingVehicle, documentReviews } = req.body || {};
    const allowed = ['not_registered', 'incomplete', 'documents_pending', 'under_review', 'approved', 'rejected', 'suspended'];
    if (!allowed.includes(verificationStatus)) {
      res.status(400).json({ error: 'Invalid verification status' });
      return;
    }

    const current = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(partnerId) as any;
    if (!current) {
      res.status(404).json({ error: 'Pro Partner not found' });
      return;
    }

    db.transaction(() => {
      if (approvePendingVehicle && current.pending_vehicle_review) {
        const pv = JSON.parse(current.pending_vehicle_review);
        db.prepare(`
          UPDATE partner_profiles
          SET vehicle_category_id = COALESCE(?, vehicle_category_id),
              vehicle_name = COALESCE(?, vehicle_name),
              vehicle_number = COALESCE(?, vehicle_number),
              seating_capacity = COALESCE(?, seating_capacity),
              fuel_type = COALESCE(?, fuel_type),
              service_eligibility = COALESCE(?, service_eligibility),
              pending_vehicle_review = ''
          WHERE user_id = ?
        `).run(
          pv.vehicleCategoryId ?? null,
          pv.vehicleName ?? null,
          pv.vehicleNumber ?? null,
          pv.seatingCapacity ? Number(pv.seatingCapacity) : null,
          pv.fuelType ?? null,
          Array.isArray(pv.serviceEligibility) ? JSON.stringify(pv.serviceEligibility) : null,
          partnerId
        );
      }

      db.prepare(`
        UPDATE partner_profiles
        SET verification_status = ?,
            admin_notes = COALESCE(?, admin_notes),
            is_online = CASE WHEN ? != 'approved' THEN 0 ELSE is_online END,
            updated_at = datetime('now')
        WHERE user_id = ?
      `).run(verificationStatus, adminNotes ?? null, verificationStatus, partnerId);

      if (Array.isArray(documentReviews)) {
        for (const dr of documentReviews) {
          if (dr.docId && ['pending', 'approved', 'rejected'].includes(dr.status)) {
            db.prepare('UPDATE partner_documents SET status = ?, review_notes = ? WHERE id = ? AND partner_id = ?').run(
              dr.status,
              dr.notes || '',
              dr.docId,
              partnerId
            );
          }
        }
      } else if (verificationStatus === 'approved') {
        db.prepare(`
          UPDATE partner_documents
          SET status = 'approved',
              review_notes = CASE WHEN COALESCE(review_notes, '') = '' THEN COALESCE(?, 'Verified by Super Admin') ELSE review_notes END
          WHERE partner_id = ? AND status = 'pending'
        `).run(adminNotes || null, partnerId);
      }
    })();

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body)
      VALUES (?, ?, 'partner', 'Document Review', ?, ?)
    `).run(
      genId('NTF'),
      partnerId,
      `Account Status: ${verificationStatus.replaceAll('_', ' ').toUpperCase()}`,
      adminNotes || `Admin updated your Pro Partner verification status to ${verificationStatus}.`
    );

    emitToUser(partnerId, 'partner', 'partner:verification_updated', { verificationStatus, adminNotes });
    res.json({ updated: true });
  });

  app.post('/api/admin/partners/:id/wallet', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const partnerId = req.params.id;
    const { amountPkr, type, note } = req.body || {};
    const amt = Math.round(Number(amountPkr));
    const txType = type === 'debit' ? 'commission' : 'credit';
    if (!Number.isFinite(amt) || amt <= 0 || amt > 500000) {
      res.status(400).json({ error: 'Amount must be between Rs. 1 and Rs. 500,000.' });
      return;
    }
    const partner = db.prepare(`SELECT id, full_name FROM users WHERE id = ? AND role = 'partner'`).get(partnerId) as any;
    if (!partner) {
      res.status(404).json({ error: 'Pro Partner not found.' });
      return;
    }

    const txRef = `ADM-WAL-${crypto.randomInt(100000, 999999)}`;
    db.prepare(`
      INSERT INTO wallet_transactions (id, tx_ref, user_id, role, type, amount_pkr, payment_method, status, description)
      VALUES (?, ?, ?, 'partner', ?, ?, 'admin_adjustment', 'confirmed', ?)
    `).run(
      genId('WTX'),
      txRef,
      partnerId,
      txType,
      amt,
      note ? String(note).trim() : `Admin wallet ${txType === 'credit' ? 'top-up credit' : 'debit'} (${txRef})`
    );

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body)
      VALUES (?, ?, 'partner', 'Payment Updates', ?, ?)
    `).run(
      genId('NTF'),
      partnerId,
      txType === 'credit' ? `Wallet Credited Rs. ${amt.toLocaleString()}` : `Wallet Debited Rs. ${amt.toLocaleString()}`,
      note ? String(note).trim() : `Admin adjusted your wallet (${txRef}).`
    );

    emitToUser(partnerId, 'partner', 'notification:new', { title: 'Wallet Updated' });
    logAdminAudit(req, 'ADMIN_PARTNER_WALLET', 'success', `${txType.toUpperCase()} Rs. ${amt} for partner ${partnerId} (${txRef})`);
    res.json({ ok: true, txRef });
  });

  app.patch('/api/admin/partners/:id/preferences', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const partnerId = req.params.id;
    const { acceptLowerCategories, vehicleCategoryId } = req.body || {};
    const current = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(partnerId) as any;
    if (!current) {
      res.status(404).json({ error: 'Pro Partner profile not found.' });
      return;
    }

    const nextLower =
      typeof acceptLowerCategories === 'boolean'
        ? acceptLowerCategories
          ? 1
          : 0
        : current.accept_lower_categories ?? 0;

    const enforcedCategory = vehicleCategoryId
      ? normalizeFleetCategoryId(String(vehicleCategoryId), current.vehicle_name) || String(vehicleCategoryId)
      : current.vehicle_category_id;

    db.prepare(`
      UPDATE partner_profiles
      SET accept_lower_categories = ?,
          vehicle_category_id = COALESCE(NULLIF(?, ''), vehicle_category_id),
          updated_at = datetime('now')
      WHERE user_id = ?
    `).run(nextLower, enforcedCategory || '', partnerId);

    emitToUser(partnerId, 'partner', 'partner:verification_updated', {
      acceptLowerCategories: nextLower === 1,
      vehicleCategoryId: enforcedCategory,
    });
    logAdminAudit(
      req,
      'UPDATE_PARTNER_PREFERENCES',
      'success',
      `Updated partner ${partnerId}: accept_lower_categories=${nextLower}, category=${enforcedCategory || current.vehicle_category_id}`
    );

    res.json({
      updated: true,
      partnerId,
      acceptLowerCategories: nextLower === 1,
      vehicleCategoryId: enforcedCategory,
    });
  });

  app.get('/api/admin/bookings', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    purgeExpiredBookings();
    const bookings = db
      .prepare(`
        SELECT b.*,
               fc.name AS vehicle_category_name,
               p.full_name AS passenger_name, p.phone AS passenger_phone,
               d.full_name AS partner_name, d.phone AS partner_phone,
               d.whatsapp AS partner_whatsapp, d.email AS partner_email,
               pp.vehicle_name AS partner_vehicle_name,
               pp.vehicle_number AS partner_vehicle_number,
               pp.vehicle_category_id AS partner_vehicle_category_id,
               pp.operating_city AS partner_operating_city,
               pp.cnic_number AS partner_cnic,
               pp.licence_number AS partner_licence,
               pp.seating_capacity AS partner_seating_capacity,
               pp.verification_status AS partner_verification_status,
               (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = b.partner_id AND cb.status = 'completed') AS partner_completed_trips,
               (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = b.partner_id) AS partner_avg_rating
        FROM bookings b
        LEFT JOIN fleet_categories fc ON fc.id = b.vehicle_category_id
        LEFT JOIN users p ON p.id = b.passenger_id
        LEFT JOIN users d ON d.id = b.partner_id
        LEFT JOIN partner_profiles pp ON pp.user_id = b.partner_id
        ORDER BY b.created_at DESC
      `)
      .all() as any[];

    const appsStmt = db.prepare(`
      SELECT ba.*,
             u.full_name AS partner_name,
             u.phone AS partner_phone,
             u.whatsapp AS partner_whatsapp,
             u.email AS partner_email,
             u.city AS partner_city,
             pp.vehicle_name AS partner_vehicle_name,
             pp.vehicle_number AS partner_vehicle_number,
             pp.seating_capacity AS partner_seating_capacity,
             pp.verification_status AS partner_verification_status,
             pp.operating_city AS partner_operating_city,
             (SELECT COUNT(*) FROM bookings cb WHERE cb.partner_id = ba.partner_id AND cb.status = 'completed') AS completed_trips,
             (SELECT ROUND((20.0 + COALESCE(SUM(br.rating), 0.0)) / (8.0 + COUNT(br.rating)), 1) FROM booking_ratings br WHERE br.partner_id = ba.partner_id) AS avg_rating,
             MAX(0, (
               (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = ba.partner_id AND role = 'partner' AND status = 'confirmed' AND type IN ('credit', 'settlement')) -
               (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = ba.partner_id AND role = 'partner' AND status = 'confirmed' AND type IN ('commission', 'withdrawal')) -
               (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = ba.partner_id AND role = 'partner' AND status = 'pending' AND type = 'withdrawal')
             )) AS wallet_balance_pkr
      FROM booking_applications ba
      JOIN users u ON u.id = ba.partner_id
      LEFT JOIN partner_profiles pp ON pp.user_id = ba.partner_id
      WHERE ba.booking_id = ?
      ORDER BY CASE WHEN ba.status = 'approved' THEN 0 WHEN ba.status = 'pending' THEN 1 ELSE 2 END, ba.created_at ASC
    `);

    const enriched = bookings.map((b) => {
      const applications = appsStmt.all(b.id) as any[];
      const fin = computeMonthlyAgreementFinancials(b);
      return {
        ...b,
        monthly_wallet_rule: fin.walletRule,
        advance_commission_pkr: fin.advanceCommissionPkr,
        advance_commission_paid_pkr: fin.advancePaidPkr,
        remaining_driver_fare_pkr: fin.remainingDriverFarePkr,
        contact_unlocked: fin.shouldUnlock ? 1 : Number(b.contact_unlocked || 0),
        applications,
        total_applicants_count: applications.filter((a) => a.status === 'pending').length,
      };
    });

    res.json({ bookings: enriched });
  });

  app.post('/api/admin/bookings/:id/approve-partner', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { applicationId, partnerId, agreedFarePkr } = req.body || {};

    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (['completed', 'cancelled'].includes(booking.status)) {
      res.status(400).json({ error: 'Cannot assign a partner to a completed or cancelled booking.' });
      return;
    }

    let targetPartnerId = partnerId ? String(partnerId) : '';
    let targetApp: any = null;
    if (applicationId) {
      targetApp = db
        .prepare('SELECT * FROM booking_applications WHERE id = ? AND booking_id = ?')
        .get(String(applicationId), bookingId);
      if (!targetApp) {
        res.status(404).json({ error: 'Driver application not found for this booking.' });
        return;
      }
      targetPartnerId = targetApp.partner_id;
    }

    if (!targetPartnerId) {
      res.status(400).json({ error: 'partnerId or applicationId is required.' });
      return;
    }

    const partnerUser = db
      .prepare(`SELECT u.id, u.full_name, u.phone, pp.verification_status, pp.vehicle_name, pp.vehicle_number FROM users u LEFT JOIN partner_profiles pp ON pp.user_id = u.id WHERE u.id = ? AND u.role = 'partner'`)
      .get(targetPartnerId) as any;
    if (!partnerUser) {
      res.status(404).json({ error: 'Target Pro Partner not found.' });
      return;
    }

    const fleet = db.prepare('SELECT commission_pct, commission_enabled FROM fleet_categories WHERE id = ?').get(booking.vehicle_category_id) as any;
    const masterEnabledRow = db.prepare(`SELECT value FROM platform_settings WHERE key = 'instant_commission_enabled'`).get() as any;
    const useGlobal = db.prepare(`SELECT value FROM platform_settings WHERE key = 'use_global_instant_commission'`).get() as any;
    const globalPctRow = db.prepare(`SELECT value FROM platform_settings WHERE key = 'instant_commission_pct'`).get() as any;
    const commPct =
      booking.booking_mode === 'schedule'
        ? resolveMonthlyCommissionRate()
        : masterEnabledRow?.value !== '1'
        ? 0
        : useGlobal?.value === '1' && Number.isFinite(Number(globalPctRow?.value))
        ? Number(globalPctRow.value)
        : Number(fleet?.commission_enabled) === 1
        ? Number(fleet?.commission_pct ?? booking.commission_pct ?? 0)
        : 0;

    const agreed = Number.isFinite(Number(agreedFarePkr)) && Number(agreedFarePkr) > 0
      ? Math.round(Number(agreedFarePkr))
      : Number(targetApp?.proposed_fare_pkr || booking.agreed_fare_pkr || booking.proposed_fare_pkr);
    const commissionPkr = Math.round((agreed * commPct) / 100);

    const rejectedApps = db
      .prepare(`SELECT id, partner_id FROM booking_applications WHERE booking_id = ? AND partner_id != ? AND status = 'pending'`)
      .all(bookingId, targetPartnerId) as Array<{ id: string; partner_id: string }>;

    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET partner_id = ?, agreed_fare_pkr = ?, total_bill_pkr = ?, commission_pct = ?, commission_pkr = ?,
            advance_commission_pkr = CASE WHEN booking_mode = 'schedule' THEN ? ELSE advance_commission_pkr END,
            monthly_wallet_rule = CASE WHEN booking_mode = 'schedule' THEN ? ELSE monthly_wallet_rule END,
            status = 'confirmed', confirmed_at = COALESCE(confirmed_at, datetime('now')), updated_at = datetime('now')
        WHERE id = ?
      `).run(
        targetPartnerId,
        agreed,
        agreed,
        commPct,
        commissionPkr,
        commissionPkr,
        resolveMonthlyWalletRule(),
        bookingId
      );

      db.prepare(`
        UPDATE monthly_duty_logs
        SET partner_id = ?, updated_at = datetime('now')
        WHERE booking_id = ?
      `).run(targetPartnerId, bookingId);

      db.prepare(`
        UPDATE booking_applications
        SET status = 'approved', reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE booking_id = ? AND partner_id = ?
      `).run(bookingId, targetPartnerId);

      db.prepare(`
        UPDATE booking_applications
        SET status = 'rejected', reviewed_at = datetime('now'), updated_at = datetime('now')
        WHERE booking_id = ? AND partner_id != ? AND status = 'pending'
      `).run(bookingId, targetPartnerId);

      db.prepare(`UPDATE booking_offers SET status = 'rejected' WHERE booking_id = ? AND status = 'pending'`).run(bookingId);
    })();

    const unlockRes = syncMonthlyContactUnlock(bookingId);
    refreshPartnerBusyState(targetPartnerId);

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, 'passenger', 'Booking Updates', ?, ?, ?)
    `).run(
      genId('NTF'),
      booking.passenger_id,
      `Monthly Driver Assigned (${bookingId})`,
      `Admin approved ${partnerUser.full_name} (${partnerUser.vehicle_name || 'Verified Vehicle'}) for your booking at Rs. ${agreed.toLocaleString()}.${unlockRes.unlocked ? ' Direct Phone & WhatsApp unlocked!' : ' Sign Digital Agreement & hold Advance Commission to unlock Phone & WhatsApp.'}`,
      bookingId
    );

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, 'partner', 'Booking Confirmations', ?, ?, ?)
    `).run(
      genId('NTF'),
      targetPartnerId,
      `ACCEPTED · Booking ${bookingId} Approved!`,
      `Admin approved your request for Monthly ${booking.service_type.replaceAll('_', ' ')} (${booking.pickup_address} → ${booking.dropoff_address}) at Rs. ${agreed.toLocaleString()}. Open Requested Rides to sign Agreement & unlock Passenger contact!`,
      bookingId
    );

    for (const rej of rejectedApps) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
        VALUES (?, ?, 'partner', 'Booking Updates', ?, ?, ?)
      `).run(
        genId('NTF'),
        rej.partner_id,
        `Booking ${bookingId} Assigned`,
        `Admin assigned booking ${bookingId} to another Pro Partner. Browse other open monthly requests!`,
        bookingId
      );
      emitToUser(rej.partner_id, 'partner', 'booking:updated', { bookingId, status: 'confirmed' });
    }

    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId, status: 'confirmed' });
    emitToUser(targetPartnerId, 'partner', 'booking:monthly_approved', {
      bookingId,
      status: 'confirmed',
      agreedFarePkr: agreed,
      pickupAddress: booking.pickup_address,
      dropoffAddress: booking.dropoff_address,
    });
    emitToUser(targetPartnerId, 'partner', 'booking:updated', { bookingId, status: 'confirmed', monthlyApproved: true });
    emitToUser(targetPartnerId, 'partner', 'notification:new', {
      title: `ACCEPTED · Booking ${bookingId} Approved!`,
      bookingId,
    });
    emitToAll('booking:updated', { bookingId, status: 'confirmed' });

    void sendPushToUser(targetPartnerId, 'partner', {
      title: `🎉 ACCEPTED! آپ کی رائیڈ لگ گئی (${bookingId})`,
      body: `${booking.pickup_address} → ${booking.dropoff_address} · Rs. ${agreed.toLocaleString()} — Requested Rides کھولیں!`,
      url: '/?portal=partner&tab=trips&subtab=requested',
      bookingId,
      urgent: true,
      playSound: true,
      callAlertEnabled: true,
      ringDurationSec: 5,
    });

    logAdminAudit(req, 'APPROVE_MONTHLY_PARTNER', 'success', `Assigned partner ${partnerUser.full_name} (${targetPartnerId}) to booking ${bookingId}`);
    res.json({ approved: true, partnerId: targetPartnerId, contactUnlocked: unlockRes.unlocked });
  });

  app.post('/api/admin/bookings/:id/applications/:appId/reject', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const appId = req.params.appId;
    const appRow = db
      .prepare('SELECT * FROM booking_applications WHERE id = ? AND booking_id = ?')
      .get(appId, bookingId) as any;
    if (!appRow) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    db.prepare(`
      UPDATE booking_applications SET status = 'rejected', reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?
    `).run(appId);

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, 'partner', 'Booking Updates', ?, ?, ?)
    `).run(
      genId('NTF'),
      appRow.partner_id,
      `Application Declined (${bookingId})`,
      `Your application for booking ${bookingId} was not selected by Admin.`,
      bookingId
    );

    emitToUser(appRow.partner_id, 'partner', 'booking:updated', { bookingId });
    logAdminAudit(req, 'REJECT_BOOKING_APPLICATION', 'success', `Rejected application ${appId} on booking ${bookingId}`);
    res.json({ rejected: true });
  });

function logAdminAudit(
  req: AuthedRequest,
  action: string,
  status: string,
  details = ''
) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 120);
  const userId = req.auth?.sub || '';
  const email = req.auth?.email || '';
  try {
    db.prepare(`
      INSERT INTO admin_security_logs (id, user_id, email, action, status, ip, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(genId('AUD'), userId, email, action, status, ip, details);
  } catch {
    // ignore
  }
}

  app.get('/api/admin/fleet', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const fleet = db
      .prepare('SELECT * FROM fleet_categories ORDER BY sort_order ASC, name ASC')
      .all()
      .map((f: any) => ({ ...f, services_eligible: JSON.parse(f.services_eligible || '[]') }));
    res.json({ fleet });
  });

  app.post('/api/admin/fleet', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const f = req.body || {};
    if (!f.name) {
      res.status(400).json({ error: 'Vehicle category name is required.' });
      return;
    }
    const id = f.id ? String(f.id).trim().toLowerCase() : genId('FLT').toLowerCase();
    const slug = String(f.slug || f.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + crypto.randomInt(10, 99);
    db.prepare(`
      INSERT INTO fleet_categories (
        id, slug, name, tagline, image_url, seating_capacity, base_fare_pkr,
        per_km_min_pkr, per_km_max_pkr, waiting_charge_per_min, extra_stop_pkr,
        commission_pct, commission_enabled, services_eligible, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      slug,
      String(f.name).trim(),
      String(f.tagline || 'Custom Fleet Class').trim(),
      String(f.image_url || ''),
      Number(f.seating_capacity || 4),
      Number(f.base_fare_pkr || 200),
      Number(f.per_km_min_pkr || 35),
      Number(f.per_km_max_pkr || 45),
      Number(f.waiting_charge_per_min || 5),
      Number(f.extra_stop_pkr || 50),
      Number(f.commission_pct ?? 0),
      f.commission_enabled === true || Number(f.commission_enabled) === 1 ? 1 : 0,
      JSON.stringify(Array.isArray(f.services_eligible) ? f.services_eligible : ['pick_and_drop']),
      f.is_active === false ? 0 : 1,
      Number(f.sort_order || 10)
    );

    logAdminAudit(req, 'CREATE_VEHICLE_CATEGORY', 'success', `Created vehicle category ${f.name} (${id})`);
    emitToAll('config:updated', { updatedAt: Date.now(), fleetId: id });
    res.status(201).json({ id, created: true });
  });

  app.patch('/api/admin/fleet/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const f = req.body || {};
    db.prepare(`
      UPDATE fleet_categories
      SET name = COALESCE(?, name),
          tagline = COALESCE(?, tagline),
          image_url = COALESCE(?, image_url),
          seating_capacity = COALESCE(?, seating_capacity),
          base_fare_pkr = COALESCE(?, base_fare_pkr),
          per_km_min_pkr = COALESCE(?, per_km_min_pkr),
          per_km_max_pkr = COALESCE(?, per_km_max_pkr),
          waiting_charge_per_min = COALESCE(?, waiting_charge_per_min),
          extra_stop_pkr = COALESCE(?, extra_stop_pkr),
          commission_pct = COALESCE(?, commission_pct),
          commission_enabled = COALESCE(?, commission_enabled),
          services_eligible = COALESCE(?, services_eligible),
          is_active = COALESCE(?, is_active),
          sort_order = COALESCE(?, sort_order)
      WHERE id = ?
    `).run(
      f.name !== undefined ? String(f.name).trim() : null,
      f.tagline !== undefined ? String(f.tagline).trim() : null,
      f.image_url !== undefined ? String(f.image_url) : null,
      f.seating_capacity !== undefined ? Number(f.seating_capacity) : null,
      f.base_fare_pkr !== undefined ? Number(f.base_fare_pkr) : null,
      f.per_km_min_pkr !== undefined ? Number(f.per_km_min_pkr) : null,
      f.per_km_max_pkr !== undefined ? Number(f.per_km_max_pkr) : null,
      f.waiting_charge_per_min !== undefined ? Number(f.waiting_charge_per_min) : null,
      f.extra_stop_pkr !== undefined ? Number(f.extra_stop_pkr) : null,
      f.commission_pct !== undefined ? Number(f.commission_pct) : null,
      typeof f.commission_enabled === 'boolean'
        ? (f.commission_enabled ? 1 : 0)
        : f.commission_enabled !== undefined
        ? Number(f.commission_enabled)
        : null,
      Array.isArray(f.services_eligible) ? JSON.stringify(f.services_eligible) : null,
      typeof f.is_active === 'boolean' ? (f.is_active ? 1 : 0) : f.is_active !== undefined ? Number(f.is_active) : null,
      f.sort_order !== undefined ? Number(f.sort_order) : null,
      req.params.id
    );

    logAdminAudit(req, 'UPDATE_VEHICLE_CATEGORY', 'success', `Updated vehicle category ${req.params.id}`);
    emitToAll('config:updated', { updatedAt: Date.now(), fleetId: req.params.id });
    res.json({ updated: true });
  });

  app.delete('/api/admin/fleet/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const id = req.params.id;
    const activeCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM bookings WHERE vehicle_category_id = ? AND status IN ('searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started')`
        )
        .get(id) as any
    )?.c || 0;

    if (activeCount > 0) {
      res.status(409).json({
        error: `Cannot delete vehicle category while ${activeCount} active booking(s) are in progress. Please disable the category instead.`,
      });
      return;
    }

    db.prepare('DELETE FROM fleet_categories WHERE id = ?').run(id);
    logAdminAudit(req, 'DELETE_VEHICLE_CATEGORY', 'success', `Deleted vehicle category ${id}`);
    emitToAll('config:updated', { updatedAt: Date.now(), fleetId: id });
    res.json({ deleted: true });
  });

  app.get('/api/admin/zones', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const zones = db.prepare('SELECT * FROM service_zones ORDER BY city ASC, area_name ASC').all();
    res.json({ zones });
  });

  app.post('/api/admin/zones', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const z = req.body || {};
    if (!z.city || !z.area_name || !Number.isFinite(Number(z.center_lat)) || !Number.isFinite(Number(z.center_lng))) {
      res.status(400).json({ error: 'City, area name, and valid coordinates are required.' });
      return;
    }
    const id = z.id ? String(z.id).trim().toLowerCase() : `zone-${genId('ZN').toLowerCase()}`;
    db.prepare(`
      INSERT INTO service_zones (
        id, city, area_name, center_lat, center_lng, radius_km, demand_level,
        rickshaw_enabled, rickshaw_rate_pkr, rickshaw_hours, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(z.city).trim(),
      String(z.area_name).trim(),
      Number(z.center_lat),
      Number(z.center_lng),
      Number(z.radius_km || 10),
      ['low', 'medium', 'high'].includes(z.demand_level) ? z.demand_level : 'medium',
      z.rickshaw_enabled ? 1 : 0,
      Number(z.rickshaw_rate_pkr || 20),
      String(z.rickshaw_hours || '6 AM - 10 PM'),
      z.is_active === false ? 0 : 1
    );

    logAdminAudit(req, 'CREATE_SERVICE_ZONE', 'success', `Created service zone ${z.area_name}, ${z.city} (${id})`);
    res.status(201).json({ id, created: true });
  });

  app.patch('/api/admin/zones/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const z = req.body || {};
    db.prepare(`
      UPDATE service_zones
      SET city = COALESCE(?, city),
          area_name = COALESCE(?, area_name),
          center_lat = COALESCE(?, center_lat),
          center_lng = COALESCE(?, center_lng),
          radius_km = COALESCE(?, radius_km),
          demand_level = COALESCE(?, demand_level),
          rickshaw_enabled = COALESCE(?, rickshaw_enabled),
          rickshaw_rate_pkr = COALESCE(?, rickshaw_rate_pkr),
          rickshaw_hours = COALESCE(?, rickshaw_hours),
          is_active = COALESCE(?, is_active)
      WHERE id = ?
    `).run(
      z.city !== undefined ? String(z.city).trim() : null,
      z.area_name !== undefined ? String(z.area_name).trim() : null,
      z.center_lat !== undefined ? Number(z.center_lat) : null,
      z.center_lng !== undefined ? Number(z.center_lng) : null,
      z.radius_km !== undefined ? Number(z.radius_km) : null,
      z.demand_level ?? null,
      typeof z.rickshaw_enabled === 'boolean' ? (z.rickshaw_enabled ? 1 : 0) : z.rickshaw_enabled !== undefined ? Number(z.rickshaw_enabled) : null,
      z.rickshaw_rate_pkr !== undefined ? Number(z.rickshaw_rate_pkr) : null,
      z.rickshaw_hours ?? null,
      typeof z.is_active === 'boolean' ? (z.is_active ? 1 : 0) : z.is_active !== undefined ? Number(z.is_active) : null,
      req.params.id
    );

    logAdminAudit(req, 'UPDATE_SERVICE_ZONE', 'success', `Updated service zone ${req.params.id}`);
    res.json({ updated: true });
  });

  app.delete('/api/admin/zones/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM service_zones WHERE id = ?').run(req.params.id);
    logAdminAudit(req, 'DELETE_SERVICE_ZONE', 'success', `Deleted service zone ${req.params.id}`);
    res.json({ deleted: true });
  });

  app.get('/api/admin/packages', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const packages = db.prepare('SELECT * FROM monthly_packages ORDER BY base_monthly_pkr ASC').all();
    res.json({ packages });
  });

  app.post('/api/admin/packages', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const p = req.body || {};
    if (!p.name || !p.vehicle_category_id) {
      res.status(400).json({ error: 'Package name and vehicle category required.' });
      return;
    }
    const id = genId('PKG').toLowerCase();
    db.prepare(`
      INSERT INTO monthly_packages (id, name, service_type, vehicle_category_id, duration_days, trips_included, discount_pct, base_monthly_pkr, description, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      id,
      String(p.name).trim(),
      String(p.service_type || 'pick_and_drop'),
      String(p.vehicle_category_id),
      Number(p.duration_days || 22),
      Number(p.trips_included || 44),
      Number(p.discount_pct || 15),
      Number(p.base_monthly_pkr || 22000),
      String(p.description || '').trim()
    );

    logAdminAudit(req, 'CREATE_PACKAGE', 'success', `Created monthly package ${p.name} (${id})`);
    res.status(201).json({ id, created: true });
  });

  app.patch('/api/admin/packages/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const p = req.body || {};
    db.prepare(`
      UPDATE monthly_packages
      SET name = COALESCE(?, name),
          service_type = COALESCE(?, service_type),
          vehicle_category_id = COALESCE(?, vehicle_category_id),
          duration_days = COALESCE(?, duration_days),
          trips_included = COALESCE(?, trips_included),
          base_monthly_pkr = COALESCE(?, base_monthly_pkr),
          discount_pct = COALESCE(?, discount_pct),
          description = COALESCE(?, description),
          is_active = COALESCE(?, is_active)
      WHERE id = ?
    `).run(
      p.name !== undefined ? String(p.name).trim() : null,
      p.service_type ?? null,
      p.vehicle_category_id ?? null,
      p.duration_days !== undefined ? Number(p.duration_days) : null,
      p.trips_included !== undefined ? Number(p.trips_included) : null,
      p.base_monthly_pkr !== undefined ? Number(p.base_monthly_pkr) : null,
      p.discount_pct !== undefined ? Number(p.discount_pct) : null,
      p.description !== undefined ? String(p.description).trim() : null,
      typeof p.is_active === 'boolean' ? (p.is_active ? 1 : 0) : p.is_active !== undefined ? Number(p.is_active) : null,
      req.params.id
    );

    logAdminAudit(req, 'UPDATE_PACKAGE', 'success', `Updated monthly package ${req.params.id}`);
    res.json({ updated: true });
  });

  app.delete('/api/admin/packages/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    db.prepare('DELETE FROM monthly_packages WHERE id = ?').run(req.params.id);
    logAdminAudit(req, 'DELETE_PACKAGE', 'success', `Deleted package ${req.params.id}`);
    res.json({ deleted: true });
  });

  app.get('/api/admin/passengers', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const passengers = db
      .prepare(`
        SELECT u.id, u.full_name, u.phone, u.whatsapp, u.email, u.city, u.operating_area,
               u.phone_verified, COALESCE(u.status, 'active') AS status, u.created_at,
               (SELECT COUNT(*) FROM bookings WHERE passenger_id = u.id) AS total_bookings,
               (
                 (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = u.id AND type = 'credit' AND status = 'confirmed') -
                 (SELECT COALESCE(SUM(amount_pkr), 0) FROM wallet_transactions WHERE user_id = u.id AND type = 'debit' AND status = 'confirmed')
               ) AS wallet_balance_pkr
        FROM users u
        WHERE u.role = 'passenger'
        ORDER BY u.created_at DESC
      `)
      .all();
    res.json({ passengers });
  });

  app.patch('/api/admin/passengers/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const p = req.body || {};
    db.prepare(`
      UPDATE users
      SET full_name = COALESCE(?, full_name),
          phone = COALESCE(?, phone),
          whatsapp = COALESCE(?, whatsapp),
          email = COALESCE(?, email),
          city = COALESCE(?, city),
          phone_verified = COALESCE(?, phone_verified),
          status = COALESCE(?, status)
      WHERE id = ? AND role = 'passenger'
    `).run(
      p.full_name ?? null,
      p.phone ?? null,
      p.whatsapp ?? null,
      p.email ?? null,
      p.city ?? null,
      p.phone_verified !== undefined ? (p.phone_verified ? 1 : 0) : null,
      p.status ?? null,
      req.params.id
    );

    logAdminAudit(req, 'UPDATE_PASSENGER', 'success', `Updated passenger account ${req.params.id}`);
    res.json({ updated: true });
  });

  app.patch('/api/admin/bookings/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const hasPartnerUpdate = Object.prototype.hasOwnProperty.call(b, 'partner_id');
    const requestedPartnerId = hasPartnerUpdate
      ? (b.partner_id === null || b.partner_id === '' ? null : String(b.partner_id).trim())
      : undefined;

    let resolvedPartner: any = null;
    if (requestedPartnerId) {
      resolvedPartner = db.prepare(`
        SELECT u.id, u.full_name, u.phone, p.vehicle_name, p.vehicle_number
        FROM users u
        LEFT JOIN partner_profiles p ON p.user_id = u.id
        WHERE u.id = ?
        LIMIT 1
      `).get(requestedPartnerId) as any;
    }

    const nextStatus = b.status || existing.status;
    const isReactivating =
      b.status &&
      ['searching', 'negotiating', 'confirmed', 'driver_on_the_way', 'arrived', 'in_progress'].includes(b.status) &&
      ['completed', 'cancelled'].includes(existing.status);

    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET status = COALESCE(?, status),
            payment_status = COALESCE(?, payment_status),
            notes = COALESCE(?, notes),
            partner_id = CASE WHEN ? = 1 THEN ? ELSE partner_id END,
            confirmed_at = CASE WHEN ? = 'confirmed' AND confirmed_at IS NULL THEN datetime('now') ELSE confirmed_at END,
            cancelled_at = CASE WHEN ? = 'cancelled' AND cancelled_at IS NULL THEN datetime('now') WHEN ? = 1 THEN NULL ELSE cancelled_at END,
            completed_at = CASE WHEN ? = 1 THEN NULL ELSE completed_at END,
            chained_partner_id = CASE WHEN ? = 'cancelled' THEN NULL ELSE chained_partner_id END,
            chained_after_booking_id = CASE WHEN ? = 'cancelled' THEN NULL ELSE chained_after_booking_id END,
            chained_score = CASE WHEN ? = 'cancelled' THEN NULL ELSE chained_score END,
            chained_assigned_at = CASE WHEN ? = 'cancelled' THEN NULL ELSE chained_assigned_at END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        b.status ?? null,
        b.payment_status ?? null,
        b.notes ?? null,
        hasPartnerUpdate ? 1 : 0,
        requestedPartnerId ?? null,
        b.status ?? null,
        b.status ?? null,
        isReactivating ? 1 : 0,
        isReactivating ? 1 : 0,
        b.status ?? null,
        b.status ?? null,
        b.status ?? null,
        b.status ?? null,
        req.params.id
      );

      if (b.status === 'cancelled') {
        db.prepare(`
          UPDATE bookings
          SET chained_partner_id = NULL,
              chained_after_booking_id = NULL,
              chained_score = NULL,
              chained_assigned_at = NULL,
              updated_at = datetime('now')
          WHERE chained_after_booking_id = ?
        `).run(req.params.id);
      }
    })();

    const finalPartnerId = hasPartnerUpdate ? requestedPartnerId : existing.partner_id;
    if (existing.partner_id) {
      refreshPartnerBusyState(existing.partner_id);
    }
    if (finalPartnerId && finalPartnerId !== existing.partner_id) {
      refreshPartnerBusyState(finalPartnerId);
    }

    const partnerChanged = hasPartnerUpdate && requestedPartnerId !== existing.partner_id;
    if ((b.status && b.status !== existing.status) || partnerChanged) {
      if (partnerChanged && finalPartnerId) {
        const captainName = resolvedPartner?.full_name || b.partner_name || 'Pro Captain';
        db.prepare(`
          INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
          VALUES (?, ?, 'passenger', 'Booking Updates', ?, ?, ?)
        `).run(
          genId('NTF'),
          existing.passenger_id,
          `Captain Assigned · ${existing.id}`,
          `${captainName} has been assigned to your ride by Admin.`,
          existing.id
        );
        db.prepare(`
          INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
          VALUES (?, ?, 'partner', 'Ride Requests', ?, ?, ?)
        `).run(
          genId('NTF'),
          finalPartnerId,
          `Ride Assigned by Admin · ${existing.id}`,
          `You have been assigned to ride ${existing.id}. Open Active Trips to view details.`,
          existing.id
        );
      } else if (b.status && b.status !== existing.status && nextStatus === 'confirmed') {
        db.prepare(`
          INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
          VALUES (?, ?, 'passenger', 'Booking Updates', ?, ?, ?)
        `).run(
          genId('NTF'),
          existing.passenger_id,
          `Booking ${existing.id} Confirmed`,
          'Your booking has been confirmed and moved to Active rides.',
          existing.id
        );
      }

      emitToUser(existing.passenger_id, 'passenger', 'booking:updated', {
        bookingId: existing.id,
        status: nextStatus,
        partnerId: finalPartnerId,
      });
      if (existing.partner_id) {
        emitToUser(existing.partner_id, 'partner', 'booking:updated', {
          bookingId: existing.id,
          status: nextStatus,
          partnerId: finalPartnerId,
        });
      }
      if (finalPartnerId && finalPartnerId !== existing.partner_id) {
        emitToUser(finalPartnerId, 'partner', 'booking:updated', {
          bookingId: existing.id,
          status: nextStatus,
          partnerId: finalPartnerId,
        });
      }
    }

    logAdminAudit(
      req,
      'UPDATE_BOOKING',
      'success',
      `Updated booking ${req.params.id} (Status: ${b.status || 'unchanged'}${partnerChanged ? `, Captain: ${finalPartnerId || 'Unassigned'}` : ''})`
    );
    res.json({ updated: true, status: nextStatus, partner_id: finalPartnerId });
  });

  app.post('/api/admin/bookings/:id/record-escrow-deposit', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const bookingId = req.params.id;
    const { amountPkr, method, note } = req.body || {};
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    if (booking.booking_mode !== 'schedule') {
      res.status(400).json({ error: 'Escrow deposits are only applicable to monthly schedule bookings.' });
      return;
    }
    if (booking.status === 'cancelled') {
      res.status(400).json({ error: 'Cannot deposit escrow for a cancelled booking.' });
      return;
    }

    const totalBill = Math.max(0, Number(booking.agreed_fare_pkr || booking.total_bill_pkr || booking.proposed_fare_pkr || 0));
    const currentPaid = Math.max(0, Number(booking.amount_paid_pkr || 0));
    const maxAllowed = Math.max(0, totalBill - currentPaid);
    const depositAmt = Math.round(Number(amountPkr));

    if (!Number.isFinite(depositAmt) || depositAmt <= 0 || depositAmt > Math.max(maxAllowed, 500000)) {
      res.status(400).json({ error: `Deposit amount must be between Rs. 1 and Rs. ${Math.max(maxAllowed, 500000).toLocaleString()}.` });
      return;
    }

    const allowedMethods = ['jazzcash', 'easypaisa', 'bank_transfer', 'admin_adjustment', 'wallet'];
    const pm = allowedMethods.includes(String(method)) ? String(method) : 'admin_adjustment';
    const cleanNote = String(note || '').trim().slice(0, 200);
    const txRef = `ESC-${crypto.randomInt(100000, 999999)}`;
    const nextPaid = currentPaid + depositAmt;
    const nextPaymentStatus = nextPaid >= totalBill && totalBill > 0 ? 'PAID' : 'PARTIALLY_PAID';

    db.transaction(() => {
      db.prepare(`
        INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
        VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, ?, 'confirmed', ?)
      `).run(
        genId('WTX'),
        txRef,
        booking.passenger_id,
        booking.id,
        depositAmt,
        pm,
        cleanNote
          ? `Admin Escrow Deposit (${txRef}) for ${booking.id} — ${cleanNote}`
          : `Admin Escrow Deposit (${txRef}) for ${booking.id}`
      );

      db.prepare(`
        UPDATE bookings
        SET amount_paid_pkr = ?,
            payment_status = ?,
            escrow_balance_pkr = COALESCE(escrow_balance_pkr, 0) + ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(nextPaid, nextPaymentStatus, depositAmt, booking.id);
    })();

    const settledNow = settleVerifiedMonthlyDays(booking.id);
    const commPct = resolveMonthlyCommissionRate();

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, 'passenger', 'Invoice Notifications', ?, ?, ?)
    `).run(
      genId('NTF'),
      booking.passenger_id,
      `Monthly Escrow Funded (${txRef})`,
      `Admin recorded Rs. ${depositAmt.toLocaleString()} into App Escrow for ${booking.id}. Funds release daily (${100 - commPct}% driver / ${commPct}% app fee) only on verified duty days.`,
      booking.id
    );

    if (booking.partner_id) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
        VALUES (?, ?, 'partner', 'Wallet Settlements', ?, ?, ?)
      `).run(
        genId('NTF'),
        booking.partner_id,
        `Monthly Escrow Funded (${booking.id})`,
        `Rs. ${depositAmt.toLocaleString()} is secured in App Escrow for ${booking.id}. Complete each scheduled day on your calendar to receive ${100 - commPct}% automatically into your wallet.`,
        booking.id
      );
      emitToUser(booking.partner_id, 'partner', 'booking:updated', { bookingId: booking.id });
    }
    emitToUser(booking.passenger_id, 'passenger', 'booking:updated', { bookingId: booking.id });
    emitToRole('admin', 'booking:updated', { bookingId: booking.id });

    logAdminAudit(req, 'MONTHLY_ESCROW_DEPOSIT', 'success', `Deposited Rs. ${depositAmt} (${txRef}) into App Escrow for ${booking.id}`);
    const updatedBooking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) as any;
    res.json({
      ...buildMonthlySchedulePayload(updatedBooking),
      txRef,
      settledNow,
    });
  });

  app.post('/api/admin/bookings/purge-expired', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const purgedCount = purgeExpiredBookings();
    emitToRole('passenger', 'booking:updated', { purgedExpired: true });
    emitToRole('partner', 'booking:updated', { purgedExpired: true });
    emitToRole('admin', 'booking:updated', { purgedExpired: true });
    logAdminAudit(req, 'PURGE_EXPIRED_BOOKINGS', 'success', `Purged ${purgedCount} expired idle booking(s).`);
    res.json({ ok: true, purgedCount });
  });

  app.delete('/api/admin/bookings/clear-all', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    let deletedCount = 0;
    db.transaction(() => {
      deletedCount = (db.prepare(`SELECT COUNT(*) AS c FROM bookings`).get() as { c: number }).c;
      db.prepare(`UPDATE wallet_transactions SET booking_id = NULL WHERE booking_id IS NOT NULL`).run();
      db.prepare(`DELETE FROM notifications WHERE booking_id IS NOT NULL`).run();
      db.prepare(`DELETE FROM bookings`).run();
      db.prepare(`UPDATE partner_profiles SET is_busy = 0, active_booking_id = NULL`).run();
    })();
    emitToRole('passenger', 'booking:updated', { clearedAll: true });
    emitToRole('partner', 'booking:updated', { clearedAll: true });
    emitToRole('admin', 'booking:updated', { clearedAll: true });
    logAdminAudit(req, 'CLEAR_ALL_BOOKINGS', 'success', `Cleared ${deletedCount} ride(s) from database.`);
    res.json({ cleared: true, deletedCount });
  });

  app.post('/api/admin/bookings/:id/cancel', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (existing.status === 'completed') {
      res.status(400).json({ error: 'Completed bookings cannot be cancelled.' });
      return;
    }
    let refundedAdvancePkr = 0;
    db.transaction(() => {
      db.prepare(`
        UPDATE bookings
        SET status = 'cancelled',
            cancelled_at = COALESCE(cancelled_at, datetime('now')),
            cancelled_by_role = 'admin',
            chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(existing.id);

      db.prepare(`
        UPDATE bookings
        SET chained_partner_id = NULL,
            chained_after_booking_id = NULL,
            chained_score = NULL,
            chained_assigned_at = NULL,
            updated_at = datetime('now')
        WHERE chained_after_booking_id = ?
      `).run(existing.id);

      if (existing.booking_mode === 'schedule') {
        refundedAdvancePkr = refundMonthlyAdvanceIfEligible(existing, 'admin');
      }
    })();

    if (refundedAdvancePkr > 0) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
        VALUES (?, ?, 'passenger', 'Wallet Refund', ?, ?, ?)
      `).run(
        genId('NTF'),
        existing.passenger_id,
        `100% Advance Commission Refunded (+Rs. ${refundedAdvancePkr.toLocaleString()})`,
        `Rs. ${refundedAdvancePkr.toLocaleString()} advance commission for ${existing.id} was refunded 100% to your wallet.`,
        existing.id
      );
      emitToUser(existing.passenger_id, 'passenger', 'wallet:updated', {
        bookingId: existing.id,
        refundedAdvancePkr,
      });
    }

    let partnerBusy = false;
    if (existing.partner_id) {
      partnerBusy = refreshPartnerBusyState(existing.partner_id);
      emitToUser(existing.partner_id, 'partner', 'booking:updated', {
        bookingId: existing.id,
        id: existing.id,
        status: 'cancelled',
        taken: true,
        isBusy: partnerBusy,
      });
    }
    const adminCancelPayload = {
      bookingId: existing.id,
      id: existing.id,
      status: 'cancelled',
      taken: true,
      partnerId: existing.partner_id || null,
      cancelledBy: 'admin',
    };
    emitToRole('partner', 'booking:cancelled', adminCancelPayload);
    emitToRole('partner', 'booking:updated', adminCancelPayload);
    emitToUser(existing.passenger_id, 'passenger', 'booking:updated', {
      bookingId: existing.id,
      id: existing.id,
      status: 'cancelled',
    });
    emitToRole('admin', 'booking:updated', { bookingId: existing.id, id: existing.id, status: 'cancelled' });
    logAdminAudit(req, 'ADMIN_CANCEL_BOOKING', 'success', `Admin cancelled booking ${existing.id}${refundedAdvancePkr > 0 ? ` (100% advance Rs. ${refundedAdvancePkr} refunded)` : ''}`);
    res.json({ cancelled: true, status: 'cancelled', refundedAdvancePkr });
  });

  app.delete('/api/admin/bookings/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const existing = db.prepare('SELECT id, passenger_id, partner_id FROM bookings WHERE id = ?').get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    db.transaction(() => {
      db.prepare(`UPDATE wallet_transactions SET booking_id = NULL WHERE booking_id = ?`).run(req.params.id);
      db.prepare(`DELETE FROM notifications WHERE booking_id = ?`).run(req.params.id);
      db.prepare(`DELETE FROM bookings WHERE id = ?`).run(req.params.id);
    })();
    if (existing.partner_id) {
      refreshPartnerBusyState(existing.partner_id);
      emitToUser(existing.partner_id, 'partner', 'booking:updated', { bookingId: existing.id, deleted: true });
    }
    emitToUser(existing.passenger_id, 'passenger', 'booking:updated', { bookingId: existing.id, deleted: true });
    logAdminAudit(req, 'DELETE_BOOKING', 'success', `Deleted booking ${req.params.id}`);
    res.json({ deleted: true });
  });

  app.get('/api/admin/settings', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM platform_settings').all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    res.json({ settings });
  });

  app.put('/api/admin/settings', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const updates = req.body || {};
    const upsert = db.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)');
    const themeKeys = new Set(['app_theme', 'home_layout', 'auth_layout', 'theme_force_global']);
    const touchesTheme = Object.keys(updates).some((k) => themeKeys.has(k));
    db.transaction(() => {
      for (const [k, v] of Object.entries(updates)) {
        upsert.run(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
      if (touchesTheme) {
        upsert.run('theme_updated_at', String(Date.now()));
      }
    })();
    invalidatePublicConfigCache();
    logAdminAudit(req, 'UPDATE_PLATFORM_SETTINGS', 'success', `Updated ${Object.keys(updates).length} platform settings`);
    emitToAll('config:updated', { updatedAt: Date.now() });
    res.json({ updated: true });
  });

  app.put('/api/admin/theme', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const { themeId, homeLayout, authLayout, forceGlobal, uiControls } = req.body || {};
    const validThemes = new Set(['classic-ivory', 'obsidian-gold', 'royal-navy', 'pearl-marble', 'sovereign-noir']);
    const validHomeLayouts = new Set(['onboarding', 'classic', 'sovereign', 'editorial', 'executive']);
    const validAuthLayouts = new Set(['onboarding-carousel', 'hero-sheet', 'classic-card', 'split-showcase']);

    const nextTheme = validThemes.has(themeId) ? String(themeId) : 'classic-ivory';
    const nextHome = validHomeLayouts.has(homeLayout) ? String(homeLayout) : 'onboarding';
    const nextAuth = validAuthLayouts.has(authLayout) ? String(authLayout) : 'onboarding-carousel';
    const nextForce = forceGlobal ? '1' : '0';
    const updatedAt = Date.now();

    let sanitizedUiControls: Record<string, unknown> | null = null;
    if (uiControls && typeof uiControls === 'object') {
      let existingControls: Record<string, any> = {};
      try {
        const existingRow = db
          .prepare('SELECT value FROM platform_settings WHERE key = ?')
          .get('ui_controls_json') as { value?: string } | undefined;
        if (existingRow?.value) {
          existingControls = JSON.parse(existingRow.value) || {};
        }
      } catch {
        existingControls = {};
      }
      const raw = { ...existingControls, ...(uiControls as Record<string, any>) };
      const hexOr = (val: unknown, fallback: string) =>
        typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;
      const pickEnum = <T extends string>(val: unknown, allowed: readonly T[], fallback: T): T =>
        typeof val === 'string' && (allowed as readonly string[]).includes(val) ? (val as T) : fallback;

      sanitizedUiControls = {
        aiAssistantEnabled: raw.aiAssistantEnabled !== false,
        aiPassengerEnabled: raw.aiPassengerEnabled !== false,
        aiPartnerEnabled: raw.aiPartnerEnabled !== false,
        welcomeHeroStyle: raw.welcomeHeroStyle === 'poster' ? 'poster' : 'simple',
        heroWelcomePortalEnabled: Boolean(raw.heroWelcomePortalEnabled),
        welcomeHeroImageUrl: typeof raw.welcomeHeroImageUrl === 'string' ? raw.welcomeHeroImageUrl.trim().slice(0, 2_000_000) : '',
        heroShowOverlayText: Boolean(raw.heroShowOverlayText),
        heroShowServiceTiles: Boolean(raw.heroShowServiceTiles),
        heroShowWebsiteButton: raw.heroShowWebsiteButton !== false,
        authShowGoogle: raw.authShowGoogle !== false,
        authShowEmail: raw.authShowEmail !== false,
        authShowPhoneOtp: raw.authShowPhoneOtp !== false,
        authShowFacebookComingSoon: Boolean(raw.authShowFacebookComingSoon),
        authShowComingSoonFooter: Boolean(raw.authShowComingSoonFooter),
        authShowHeroBannerText: Boolean(raw.authShowHeroBannerText),
        screenBgColor: hexOr(raw.screenBgColor, '#FFFFFF'),
        cardBgColor: hexOr(raw.cardBgColor, '#FFFFFF'),
        primaryBtnBgColor: hexOr(raw.primaryBtnBgColor, '#0D0D10'),
        primaryBtnTextColor: hexOr(raw.primaryBtnTextColor, '#FFFFFF'),
        secondaryBtnBgColor: hexOr(raw.secondaryBtnBgColor, '#FFFFFF'),
        secondaryBtnTextColor: hexOr(raw.secondaryBtnTextColor, '#0D0D10'),
        maleAcceptColor: hexOr(raw.maleAcceptColor, '#2563EB'),
        femaleAcceptColor: hexOr(raw.femaleAcceptColor, '#EC4899'),
        layoutOverridesEnabled: raw.layoutOverridesEnabled !== false,
        masterLayoutPack: pickEnum(
          raw.masterLayoutPack,
          ['classic_current', 'gold_studio_pro', 'obsidian_digital', 'compact_grid'] as const,
          'classic_current'
        ),
        passengerHomeModeLayout: pickEnum(
          raw.passengerHomeModeLayout,
          ['classic', 'center_hero_steps', 'curved_podium'] as const,
          'classic'
        ),
        ...(() => {
          const validStyles = ['classic', 'map_express', 'lite'] as const;
          const rawEnabled = Array.isArray(raw.enabledPassengerHomeStyles)
            ? raw.enabledPassengerHomeStyles.filter(
                (s: unknown): s is (typeof validStyles)[number] =>
                  typeof s === 'string' && (validStyles as readonly string[]).includes(s)
              )
            : [];
          const enabledPassengerHomeStyles = Array.from(
            new Set(rawEnabled.length > 0 ? rawEnabled : [...validStyles])
          );
          const pickedStyle = pickEnum(raw.passengerHomeStyle, validStyles, 'lite');
          const passengerHomeStyle = enabledPassengerHomeStyles.includes(pickedStyle)
            ? pickedStyle
            : enabledPassengerHomeStyles[0];
          return {
            passengerHomeStyle,
            enabledPassengerHomeStyles,
          };
        })(),
        driverHomeStyle: pickEnum(
          raw.driverHomeStyle,
          ['general', 'lite', 'pro_express'] as const,
          'general'
        ),
        fleetStepLayout: pickEnum(
          raw.fleetStepLayout,
          ['classic', 'carousel_arc', 'studio_lineup', 'hero_grid_4'] as const,
          'classic'
        ),
        timePickerLayout: pickEnum(
          raw.timePickerLayout,
          ['dual_scroll', 'auto_voice', 'classic'] as const,
          'auto_voice'
        ),
        calendarLayout: pickEnum(
          raw.calendarLayout,
          ['dark_gold_grid', 'classic'] as const,
          'dark_gold_grid'
        ),
        tripTypeLayout: pickEnum(
          raw.tripTypeLayout,
          ['dark_gold_glow', 'classic'] as const,
          'dark_gold_glow'
        ),
        driverSurfaceStyle: pickEnum(
          raw.driverSurfaceStyle,
          ['default', 'obsidian_gold', 'studio_clean'] as const,
          'default'
        ),
        profileHeaderStyle: pickEnum(
          raw.profileHeaderStyle,
          ['midnight_banner', 'classic'] as const,
          'midnight_banner'
        ),
        driverCallAlertEnabled: raw.driverCallAlertEnabled !== false,
        driverRingDurationSec: [5, 10, 15, 20].includes(Number(raw.driverRingDurationSec))
          ? Number(raw.driverRingDurationSec)
          : 10,
        broadcastAllRidesToAllDrivers: raw.broadcastAllRidesToAllDrivers !== false,
        autoVerifyCompletePartnerDocs: raw.autoVerifyCompletePartnerDocs === true,
        strictDriverVerificationEnabled: raw.strictDriverVerificationEnabled !== false,
        characterCertificateRequired: raw.characterCertificateRequired === true,
        sponsoredAdsEnabled: raw.sponsoredAdsEnabled !== false,
        sponsoredAdsDisplayMode: pickEnum(
          raw.sponsoredAdsDisplayMode,
          ['slider', 'landing', 'both'] as const,
          'slider'
        ),
        disabledFleetIdsCsv:
          typeof raw.disabledFleetIdsCsv === 'string'
            ? raw.disabledFleetIdsCsv.trim().slice(0, 600)
            : typeof existingControls.disabledFleetIdsCsv === 'string'
            ? existingControls.disabledFleetIdsCsv
            : '',
        instantCommissionEnabled: Boolean(raw.instantCommissionEnabled),
        instantCommissionPct: Number.isFinite(Number(raw.instantCommissionPct))
          ? Math.max(0, Math.min(50, Number(raw.instantCommissionPct)))
          : 0,
        instantCommissionFleetMap:
          raw.instantCommissionFleetMap && typeof raw.instantCommissionFleetMap === 'object'
            ? Object.fromEntries(
                Object.entries(raw.instantCommissionFleetMap as Record<string, unknown>)
                  .slice(0, 30)
                  .map(([k, v]) => [String(k).slice(0, 40), Math.max(0, Math.min(50, Number(v) || 0))])
              )
            : {},
        easypaisaNumber:
          typeof raw.easypaisaNumber === 'string'
            ? raw.easypaisaNumber.trim().slice(0, 32)
            : typeof existingControls.easypaisaNumber === 'string'
            ? existingControls.easypaisaNumber
            : '03125007782',
        jazzcashNumber:
          typeof raw.jazzcashNumber === 'string'
            ? raw.jazzcashNumber.trim().slice(0, 32)
            : typeof existingControls.jazzcashNumber === 'string'
            ? existingControls.jazzcashNumber
            : '03145654722',
        bankName:
          typeof raw.bankName === 'string'
            ? raw.bankName.trim().slice(0, 80)
            : typeof existingControls.bankName === 'string'
            ? existingControls.bankName
            : '',
        bankAccountTitle:
          typeof raw.bankAccountTitle === 'string'
            ? raw.bankAccountTitle.trim().slice(0, 80)
            : typeof existingControls.bankAccountTitle === 'string'
            ? existingControls.bankAccountTitle
            : 'PRO RIDER AI',
        bankAccountNumber:
          typeof raw.bankAccountNumber === 'string'
            ? raw.bankAccountNumber.trim().slice(0, 64)
            : typeof existingControls.bankAccountNumber === 'string'
            ? existingControls.bankAccountNumber
            : '',
      };
    }

    const upsert = db.prepare('INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)');
    db.transaction(() => {
      upsert.run('app_theme', nextTheme);
      upsert.run('home_layout', nextHome);
      upsert.run('auth_layout', nextAuth);
      upsert.run('theme_force_global', nextForce);
      upsert.run('theme_updated_at', String(updatedAt));
      if (sanitizedUiControls) {
        upsert.run('ui_controls_json', JSON.stringify(sanitizedUiControls));
        upsert.run(
          'auto_verify_complete_partner_docs',
          sanitizedUiControls.autoVerifyCompletePartnerDocs === true ? '1' : '0'
        );
        upsert.run(
          'strict_driver_verification_enabled',
          sanitizedUiControls.strictDriverVerificationEnabled !== false ? '1' : '0'
        );
        upsert.run(
          'character_certificate_required',
          sanitizedUiControls.characterCertificateRequired ? '1' : '0'
        );
        if (sanitizedUiControls.easypaisaNumber) upsert.run('easypaisa_account', sanitizedUiControls.easypaisaNumber);
        if (sanitizedUiControls.jazzcashNumber) upsert.run('jazzcash_account', sanitizedUiControls.jazzcashNumber);
        upsert.run('bank_name', sanitizedUiControls.bankName || '');
        upsert.run('bank_account_title', sanitizedUiControls.bankAccountTitle || 'PRO RIDER AI');
        upsert.run('bank_account_number', sanitizedUiControls.bankAccountNumber || '');
      }
    })();

    invalidatePublicConfigCache();
    const themeConfig = {
      themeId: nextTheme,
      homeLayout: nextHome,
      authLayout: nextAuth,
      forceGlobal: nextForce === '1',
      updatedAt,
    };

    logAdminAudit(req, 'UPDATE_APP_THEME', 'success', `Theme=${nextTheme}, Home=${nextHome}, Auth=${nextAuth}, Force=${nextForce}`);
    emitToAll('config:updated', { themeConfig, ...(sanitizedUiControls ? { uiControls: sanitizedUiControls } : {}), updatedAt });
    res.json({ updated: true, themeConfig, ...(sanitizedUiControls ? { uiControls: sanitizedUiControls } : {}) });
  });

  app.get('/api/admin/finance', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const transactions = db
      .prepare(`
        SELECT wt.*, u.full_name, u.phone, u.email
        FROM wallet_transactions wt
        JOIN users u ON u.id = wt.user_id
        ORDER BY wt.created_at DESC LIMIT 100
      `)
      .all();
    res.json({ transactions });
  });

  app.get('/api/admin/wallet-topups', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const topups = db
      .prepare(`
        SELECT wt.*, u.full_name, u.phone, u.email
        FROM wallet_transactions wt
        JOIN users u ON u.id = wt.user_id
        WHERE wt.type = 'credit' AND wt.role IN ('passenger', 'partner')
        ORDER BY CASE WHEN wt.status = 'pending' THEN 0 ELSE 1 END, wt.created_at DESC
        LIMIT 120
      `)
      .all();
    res.json({ topups });
  });

  app.post('/api/admin/wallet-topups/:id/review', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const { action, adminNote } = req.body || {};
    if (!['approved', 'rejected'].includes(action)) {
      res.status(400).json({ error: 'Review action must be approved or rejected.' });
      return;
    }
    const tx = db
      .prepare(`SELECT * FROM wallet_transactions WHERE id = ? AND type = 'credit'`)
      .get(req.params.id) as any;
    if (!tx) {
      res.status(404).json({ error: 'Top-up request not found.' });
      return;
    }
    if (tx.status !== 'pending') {
      res.status(409).json({ error: `Top-up request already marked as ${tx.status}.` });
      return;
    }

    const nextStatus = action === 'approved' ? 'confirmed' : 'rejected';
    const cleanNote = String(adminNote || '').trim().slice(0, 500);
    const reviewer = String(req.auth?.email || 'Super Admin');

    let appliedBookingId: string | null = null;
    let appliedEscrowPkr = 0;

    db.transaction(() => {
      db.prepare(`
        UPDATE wallet_transactions
        SET status = ?,
            admin_note = ?,
            reviewed_by = ?,
            reviewed_at = datetime('now')
        WHERE id = ? AND status = 'pending'
      `).run(nextStatus, cleanNote, reviewer, tx.id);

      if (action === 'approved' && tx.role === 'passenger') {
        const linkedBooking = (db
          .prepare(`SELECT * FROM bookings WHERE advance_topup_tx_id = ?`)
          .get(tx.id) ||
          (tx.booking_id
            ? db.prepare(`SELECT * FROM bookings WHERE id = ? AND passenger_id = ?`).get(tx.booking_id, tx.user_id)
            : null)) as any;

        if (linkedBooking && linkedBooking.booking_mode === 'schedule' && !['cancelled', 'completed'].includes(linkedBooking.status)) {
          const fin = computeMonthlyAgreementFinancials(linkedBooking);
          const needed = Math.max(0, fin.advanceCommissionPkr - fin.advancePaidPkr);
          const holdAmt = Math.min(Number(tx.amount_pkr || 0), needed);
          if (holdAmt > 0) {
            const debitId = genId('WTX');
            const debitRef = `ADV-ESC-${crypto.randomInt(100000, 999999)}`;
            db.prepare(`
              INSERT INTO wallet_transactions (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description)
              VALUES (?, ?, ?, 'passenger', ?, 'debit', ?, 'wallet', 'confirmed', ?)
            `).run(
              debitId,
              debitRef,
              tx.user_id,
              linkedBooking.id,
              holdAmt,
              `Auto-held Monthly Advance Commission Escrow (${fin.commPct}% — 100% Refundable before route starts) from approved ${tx.tx_ref}`
            );
            db.prepare(`
              UPDATE bookings
              SET advance_commission_pkr = ?,
                  advance_commission_paid_pkr = COALESCE(advance_commission_paid_pkr, 0) + ?,
                  escrow_balance_pkr = COALESCE(escrow_balance_pkr, 0) + ?,
                  escrow_commission_pkr = COALESCE(escrow_commission_pkr, 0) + ?,
                  amount_paid_pkr = COALESCE(amount_paid_pkr, 0) + ?,
                  payment_status = CASE WHEN COALESCE(amount_paid_pkr, 0) + ? >= COALESCE(total_bill_pkr, 0) THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
                  updated_at = datetime('now')
              WHERE id = ?
            `).run(fin.advanceCommissionPkr, holdAmt, holdAmt, holdAmt, holdAmt, holdAmt, linkedBooking.id);
            appliedBookingId = linkedBooking.id;
            appliedEscrowPkr = holdAmt;
          }
        }
      }
    })();

    const unlockRes = appliedBookingId ? syncMonthlyContactUnlock(appliedBookingId) : { unlocked: false, justUnlocked: false };

    const ntfTitle =
      action === 'approved'
        ? appliedBookingId
          ? `Advance Escrow Approved (+Rs. ${Number(tx.amount_pkr).toLocaleString()})`
          : `Top-Up Approved (+Rs. ${Number(tx.amount_pkr).toLocaleString()})`
        : `Top-Up Rejected (Rs. ${Number(tx.amount_pkr).toLocaleString()})`;
    const ntfBody =
      action === 'approved'
        ? appliedBookingId
          ? `Super Admin verified your ${tx.tx_ref} (TID: ${tx.tid_ref || 'N/A'}) and locked Rs. ${appliedEscrowPkr.toLocaleString()} Advance Commission for ${appliedBookingId}.${unlockRes.unlocked ? ' Direct Driver Phone & WhatsApp unlocked!' : ''}`
          : `Super Admin verified your ${tx.tx_ref} (TID: ${tx.tid_ref || 'N/A'}) and credited Rs. ${Number(tx.amount_pkr).toLocaleString()}.${cleanNote ? ` Note: ${cleanNote}` : ''}`
        : `Your top-up request ${tx.tx_ref} was declined.${cleanNote ? ` Reason: ${cleanNote}` : ' Please contact support.'}`;

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, ?, 'Payment Updates', ?, ?, ?)
    `).run(genId('NTF'), tx.user_id, tx.role, ntfTitle, ntfBody, appliedBookingId);

    emitToUser(tx.user_id, tx.role, 'notification:new', { title: ntfTitle, bookingId: appliedBookingId });
    if (appliedBookingId) {
      const bUpdated = db.prepare(`SELECT passenger_id, partner_id FROM bookings WHERE id = ?`).get(appliedBookingId) as any;
      if (bUpdated?.partner_id) {
        emitToUser(String(bUpdated.partner_id), 'partner', 'booking:updated', {
          bookingId: appliedBookingId,
          contactUnlocked: unlockRes.unlocked,
        });
      }
      emitToUser(tx.user_id, 'passenger', 'booking:updated', {
        bookingId: appliedBookingId,
        contactUnlocked: unlockRes.unlocked,
      });
      emitToRole('admin', 'booking:updated', { bookingId: appliedBookingId, contactUnlocked: unlockRes.unlocked });
    }
    logAdminAudit(req, 'REVIEW_WALLET_TOPUP', 'success', `${action.toUpperCase()} ${tx.tx_ref} (${tx.role} ${tx.user_id}) Rs. ${tx.amount_pkr}${appliedBookingId ? ` -> Escrow ${appliedBookingId}` : ''}`);
    res.json({ ok: true, status: nextStatus, appliedBookingId, appliedEscrowPkr, contactUnlocked: unlockRes.unlocked });
  });

  app.post('/api/admin/wallet-topups/:id/send-receipt', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const { receiptNote, receiptRef } = req.body || {};
    const tx = db
      .prepare(`SELECT * FROM wallet_transactions WHERE id = ?`)
      .get(req.params.id) as any;
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const cleanRef = String(receiptRef || `RCT-${String(Date.now()).slice(-6)}`).trim().slice(0, 48);
    const cleanNote = String(receiptNote || '').trim().slice(0, 380);
    const mergedAdminNote = cleanNote
      ? `Official Receipt ${cleanRef}: ${cleanNote}`
      : `Official Receipt ${cleanRef} issued by Super Admin`;

    db.prepare(`
      UPDATE wallet_transactions
      SET admin_note = ?,
          reviewed_by = COALESCE(reviewed_by, ?),
          reviewed_at = COALESCE(reviewed_at, datetime('now'))
      WHERE id = ?
    `).run(mergedAdminNote, String(req.auth?.email || 'Super Admin'), tx.id);

    const ntfTitle = `Official Receipt Issued (${cleanRef}) · Rs. ${Number(tx.amount_pkr || 0).toLocaleString()}`;
    const ntfBody = `Super Admin sent an official payment receipt (${cleanRef}) for ${tx.tx_ref}${tx.tid_ref ? ` (TID: ${tx.tid_ref})` : ''}.${cleanNote ? ` Note: ${cleanNote}` : ''} Open your Wallet History to view/download the receipt PDF.`;

    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, ?, 'Payment Updates', ?, ?, ?)
    `).run(genId('NTF'), tx.user_id, tx.role, ntfTitle, ntfBody, tx.booking_id || null);

    emitToUser(tx.user_id, tx.role, 'notification:new', { title: ntfTitle, receiptRef: cleanRef, txId: tx.id });
    logAdminAudit(req, 'SEND_OFFICIAL_RECEIPT', 'success', `Sent ${cleanRef} to ${tx.role} ${tx.user_id} for ${tx.tx_ref}`);
    res.json({ ok: true, receiptRef: cleanRef, adminNote: mergedAdminNote });
  });

  app.post('/api/admin/settlements/:id/pay', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const tx = db.prepare(`SELECT * FROM wallet_transactions WHERE id = ? AND type = 'withdrawal' AND status = 'pending'`).get(
      req.params.id
    ) as any;
    if (!tx) {
      res.status(404).json({ error: 'Pending withdrawal not found.' });
      return;
    }
    db.prepare(`UPDATE wallet_transactions SET status = 'confirmed' WHERE id = ?`).run(tx.id);
    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body)
      VALUES (?, ?, 'partner', 'Payment Updates', 'Withdrawal Paid', ?)
    `).run(genId('NTF'), tx.user_id, `Your withdrawal of Rs. ${Number(tx.amount_pkr).toLocaleString()} (${tx.tx_ref}) has been settled.`);
    emitToUser(tx.user_id, 'partner', 'notification:new', { title: 'Withdrawal Paid' });
    res.json({ settled: true });
  });

  app.get('/api/admin/tickets', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const tickets = db
      .prepare(`
        SELECT st.*, u.full_name, u.phone
        FROM support_tickets st
        JOIN users u ON u.id = st.user_id
        ORDER BY st.created_at DESC
      `)
      .all();
    res.json({ tickets });
  });

  app.post('/api/admin/tickets/:id/reply', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const { reply, status } = req.body || {};
    const tkt = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id) as any;
    if (!tkt) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const nextStatus = ['open', 'in_progress', 'resolved'].includes(status) ? status : 'resolved';
    db.prepare(`UPDATE support_tickets SET admin_reply = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      String(reply || ''),
      nextStatus,
      tkt.id
    );
    db.prepare(`
      INSERT INTO notifications (id, user_id, role, category, title, body, booking_id)
      VALUES (?, ?, ?, 'Support Replies', ?, ?, ?)
    `).run(genId('NTF'), tkt.user_id, tkt.role, `Support Reply: ${tkt.subject}`, String(reply || 'Updated'), tkt.booking_id);
    emitToUser(tkt.user_id, tkt.role, 'notification:new', { title: `Support Reply: ${tkt.subject}` });
    res.json({ updated: true });
  });

  app.get('/api/admin/security-logs', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const logs = db
      .prepare('SELECT id, user_id, email, action, status, ip, details, created_at FROM admin_security_logs ORDER BY created_at DESC LIMIT 60')
      .all();
    res.json({ logs });
  });

  app.get('/api/admin/account-deletions', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const requests = db
      .prepare('SELECT * FROM account_deletion_requests ORDER BY created_at DESC LIMIT 100')
      .all();
    res.json({ requests });
  });

  app.post('/api/admin/account-deletions/:id/status', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const row = db.prepare('SELECT * FROM account_deletion_requests WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: 'Deletion request not found' });
      return;
    }
    const statusRaw = String(req.body?.status || '').trim();
    const nextStatus = ['pending', 'in_review', 'completed', 'rejected'].includes(statusRaw)
      ? statusRaw
      : 'completed';
    const adminNote = String(req.body?.adminNote || '').trim().slice(0, 500);
    const purgeAccount = Boolean(req.body?.purgeAccount);

    if (nextStatus === 'completed' && purgeAccount) {
      const targetRoles = row.role === 'both' ? ['passenger', 'partner'] : [row.role];
      const placeholders = targetRoles.map(() => '?').join(',');
      if (row.user_id) {
        db.prepare(`DELETE FROM users WHERE id = ? AND role != 'admin'`).run(row.user_id);
      }
      if (row.email) {
        db.prepare(`DELETE FROM users WHERE LOWER(email) = ? AND role IN (${placeholders}) AND role != 'admin'`).run(
          String(row.email).toLowerCase(),
          ...targetRoles
        );
      }
      if (row.phone) {
        db.prepare(`DELETE FROM users WHERE phone = ? AND role IN (${placeholders}) AND role != 'admin'`).run(
          String(row.phone),
          ...targetRoles
        );
      }
    }

    db.prepare(
      `UPDATE account_deletion_requests SET status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextStatus, adminNote, row.id);

    res.json({ updated: true, status: nextStatus });
  });

  // ===========================================================================
  // ADMIN AI ASSISTANT & GRANULAR ON/OFF DATA VAULT
  // ===========================================================================
  const DEFAULT_ADMIN_AI_TOGGLES = {
    masterEnabled: true,
    collectRides: true,
    collectFinance: true,
    collectPartners: true,
    collectPassengers: true,
    collectFleetZones: true,
    collectSupportSafety: true,
    verbalMemoryEnabled: true,
    autoSpeakResponses: true,
  };

  function readAdminAiToggles() {
    try {
      const row = db
        .prepare(`SELECT value FROM platform_settings WHERE key = 'admin_ai_toggles_json'`)
        .get() as { value?: string } | undefined;
      if (!row?.value) return { ...DEFAULT_ADMIN_AI_TOGGLES };
      const parsed = JSON.parse(row.value) || {};
      return {
        masterEnabled: parsed.masterEnabled !== false,
        collectRides: parsed.collectRides !== false,
        collectFinance: parsed.collectFinance !== false,
        collectPartners: parsed.collectPartners !== false,
        collectPassengers: parsed.collectPassengers !== false,
        collectFleetZones: parsed.collectFleetZones !== false,
        collectSupportSafety: parsed.collectSupportSafety !== false,
        verbalMemoryEnabled: parsed.verbalMemoryEnabled !== false,
        autoSpeakResponses: parsed.autoSpeakResponses !== false,
      };
    } catch {
      return { ...DEFAULT_ADMIN_AI_TOGGLES };
    }
  }

  function sanitizeAdminAiToggles(raw: any) {
    const prev = readAdminAiToggles();
    return {
      masterEnabled: raw?.masterEnabled !== undefined ? Boolean(raw.masterEnabled) : prev.masterEnabled,
      collectRides: raw?.collectRides !== undefined ? Boolean(raw.collectRides) : prev.collectRides,
      collectFinance: raw?.collectFinance !== undefined ? Boolean(raw.collectFinance) : prev.collectFinance,
      collectPartners: raw?.collectPartners !== undefined ? Boolean(raw.collectPartners) : prev.collectPartners,
      collectPassengers: raw?.collectPassengers !== undefined ? Boolean(raw.collectPassengers) : prev.collectPassengers,
      collectFleetZones: raw?.collectFleetZones !== undefined ? Boolean(raw.collectFleetZones) : prev.collectFleetZones,
      collectSupportSafety:
        raw?.collectSupportSafety !== undefined ? Boolean(raw.collectSupportSafety) : prev.collectSupportSafety,
      verbalMemoryEnabled:
        raw?.verbalMemoryEnabled !== undefined ? Boolean(raw.verbalMemoryEnabled) : prev.verbalMemoryEnabled,
      autoSpeakResponses:
        raw?.autoSpeakResponses !== undefined ? Boolean(raw.autoSpeakResponses) : prev.autoSpeakResponses,
    };
  }

  function gatherEnabledAdminSnapshot(toggles: typeof DEFAULT_ADMIN_AI_TOGGLES) {
    const snapshot: Record<string, any> = {
      collectedAt: new Date().toISOString(),
      masterEnabled: toggles.masterEnabled,
      enabledCategories: [] as string[],
      disabledCategories: [] as string[],
    };

    const categories: Array<[keyof typeof toggles, string, () => any]> = [
      [
        'collectRides',
        'Rides & Routes',
        () => {
          const stats = db
            .prepare(
              `SELECT COUNT(*) AS total,
                      SUM(CASE WHEN status IN ('searching','negotiating','confirmed','on_the_way','arrived','started') THEN 1 ELSE 0 END) AS active,
                      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
                      SUM(CASE WHEN booking_mode = 'schedule' THEN 1 ELSE 0 END) AS monthly
               FROM bookings`
            )
            .get() as any;
          const activeRoutes = (
            db.prepare(`SELECT COUNT(*) AS c FROM driver_routes WHERE is_active = 1`).get() as any
          ).c;
          const recentRides = db
            .prepare(
              `SELECT id, invoice_number, booking_mode, service_type, status, pickup_address, dropoff_address, agreed_fare_pkr, proposed_fare_pkr, created_at
               FROM bookings ORDER BY created_at DESC LIMIT 8`
            )
            .all();
          return { stats, activeDriverRoutes: activeRoutes, recentRides, adminTab: 'bookings' };
        },
      ],
      [
        'collectFinance',
        'Revenue, Wallets & Top-Ups',
        () => {
          const rev = db
            .prepare(
              `SELECT COALESCE(SUM(CASE WHEN status = 'completed' THEN total_bill_pkr ELSE 0 END), 0) AS completedGmvPkr,
                      COALESCE(SUM(CASE WHEN status = 'completed' THEN commission_pkr ELSE 0 END), 0) AS commissionEarnedPkr
               FROM bookings`
            )
            .get() as any;
          const pendingTopups = db
            .prepare(
              `SELECT COUNT(*) AS c, COALESCE(SUM(amount_pkr), 0) AS totalPkr
               FROM wallet_transactions WHERE type = 'credit' AND status = 'pending'`
            )
            .get() as any;
          const pendingWithdrawals = db
            .prepare(
              `SELECT COUNT(*) AS c, COALESCE(SUM(amount_pkr), 0) AS totalPkr
               FROM wallet_transactions WHERE type = 'withdrawal' AND status = 'pending'`
            )
            .get() as any;
          return { ...rev, pendingTopups, pendingWithdrawals, adminTab: 'finance' };
        },
      ],
      [
        'collectPartners',
        'Pro Partners & Verification Docs',
        () => {
          const counts = db
            .prepare(
              `SELECT COUNT(*) AS total,
                      SUM(CASE WHEN verification_status = 'approved' THEN 1 ELSE 0 END) AS approved,
                      SUM(CASE WHEN verification_status IN ('under_review','documents_pending') THEN 1 ELSE 0 END) AS pendingReview,
                      SUM(CASE WHEN is_online = 1 THEN 1 ELSE 0 END) AS onlineNow
               FROM partner_profiles`
            )
            .get() as any;
          const recentPending = db
            .prepare(
              `SELECT u.id, u.full_name, u.phone, pp.vehicle_name, pp.vehicle_number, pp.verification_status
               FROM partner_profiles pp
               JOIN users u ON u.id = pp.user_id
               ORDER BY CASE WHEN pp.verification_status IN ('under_review','documents_pending') THEN 0 ELSE 1 END, u.created_at DESC
               LIMIT 6`
            )
            .all();
          return { counts, recentPending, adminTab: 'partners' };
        },
      ],
      [
        'collectPassengers',
        'Passengers & Accounts',
        () => {
          const total = (db.prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'passenger'`).get() as any).c;
          const recent = db
            .prepare(
              `SELECT id, full_name, phone, email, city, created_at
               FROM users WHERE role = 'passenger' ORDER BY created_at DESC LIMIT 6`
            )
            .all();
          return { totalPassengers: total, recentPassengers: recent, adminTab: 'passengers' };
        },
      ],
      [
        'collectFleetZones',
        'Fleet, Fares & Demand Zones',
        () => {
          const fleet = db
            .prepare(
              `SELECT id, name, base_fare_pkr, per_km_min_pkr, is_active FROM fleet_categories ORDER BY sort_order ASC`
            )
            .all();
          const activeZones = (
            db.prepare(`SELECT COUNT(*) AS c FROM service_zones WHERE is_active = 1`).get() as any
          ).c;
          const homeStyle = (() => {
            try {
              const row = db
                .prepare(`SELECT value FROM platform_settings WHERE key = 'ui_controls_json'`)
                .get() as { value?: string } | undefined;
              const ui = row?.value ? JSON.parse(row.value) : {};
              return {
                passengerHomeStyle: ui.passengerHomeStyle || 'lite',
                enabledPassengerHomeStyles: ui.enabledPassengerHomeStyles || ['classic', 'map_express', 'lite'],
              };
            } catch {
              return { passengerHomeStyle: 'lite', enabledPassengerHomeStyles: ['classic', 'map_express', 'lite'] };
            }
          })();
          return { fleetCount: fleet.length, fleet, activeZonesCount: activeZones, homeLayouts: homeStyle, adminTab: 'fleet' };
        },
      ],
      [
        'collectSupportSafety',
        'Support Tickets & Safety Alerts',
        () => {
          const openTickets = (
            db.prepare(`SELECT COUNT(*) AS c FROM support_tickets WHERE status != 'resolved'`).get() as any
          ).c;
          const openSafety = (
            db.prepare(`SELECT COUNT(*) AS c FROM ride_safety_events WHERE status = 'open'`).get() as any
          ).c;
          const latestTickets = db
            .prepare(
              `SELECT id, subject, status, role, created_at FROM support_tickets ORDER BY created_at DESC LIMIT 5`
            )
            .all();
          return { openTicketsCount: openTickets, openSafetyAlertsCount: openSafety, latestTickets, adminTab: 'tickets' };
        },
      ],
    ];

    for (const [key, label, loader] of categories) {
      if (toggles.masterEnabled && toggles[key]) {
        snapshot.enabledCategories.push(label);
        snapshot[key] = loader();
      } else {
        snapshot.disabledCategories.push(label);
      }
    }

    return snapshot;
  }

  function formatTogglesSummary(toggles: typeof DEFAULT_ADMIN_AI_TOGGLES) {
    return [
      `Master Collection: ${toggles.masterEnabled ? 'ON' : 'OFF'}`,
      `Rides & Bookings: ${toggles.masterEnabled && toggles.collectRides ? 'ON' : 'OFF'}`,
      `Revenue & Wallets: ${toggles.masterEnabled && toggles.collectFinance ? 'ON' : 'OFF'}`,
      `Partners & Docs: ${toggles.masterEnabled && toggles.collectPartners ? 'ON' : 'OFF'}`,
      `Passengers: ${toggles.masterEnabled && toggles.collectPassengers ? 'ON' : 'OFF'}`,
      `Fleet, Fares & Zones: ${toggles.masterEnabled && toggles.collectFleetZones ? 'ON' : 'OFF'}`,
      `Support & Safety: ${toggles.masterEnabled && toggles.collectSupportSafety ? 'ON' : 'OFF'}`,
      `Verbal Memory System: ${toggles.verbalMemoryEnabled ? 'ON' : 'OFF'}`,
      `Auto-Speak Replies: ${toggles.autoSpeakResponses ? 'ON' : 'OFF'}`,
    ].join('\n');
  }

  const STORAGE_LOCATIONS_MAP = [
    {
      category: 'Rides & Bookings',
      tab: 'bookings' as const,
      labelEn: 'Rides & Routes',
      labelUr: 'رائیڈز اور روٹس',
      whereEn: 'Admin Sidebar → Rides & Routes',
      whereUr: 'ایڈمن سائیڈ بار → رائیڈز اور روٹس',
    },
    {
      category: 'Revenue, Wallets & Top-Ups',
      tab: 'finance' as const,
      labelEn: 'Wallet & Settlements',
      labelUr: 'والیٹ اور ادائیگیاں',
      whereEn: 'Admin Sidebar → Wallet & Settlements',
      whereUr: 'ایڈمن سائیڈ بار → والیٹ اور ادائیگیاں',
    },
    {
      category: 'Pro Partners & Verification Docs',
      tab: 'partners' as const,
      labelEn: 'Pro Partners & Docs',
      labelUr: 'پرو پارٹنرز اور دستاویزات',
      whereEn: 'Admin Sidebar → Pro Partners & Docs',
      whereUr: 'ایڈمن سائیڈ بار → پرو پارٹنرز اور دستاویزات',
    },
    {
      category: 'Passengers & Accounts',
      tab: 'passengers' as const,
      labelEn: 'Passengers & Accounts',
      labelUr: 'مسافر اور اکاؤنٹس',
      whereEn: 'Admin Sidebar → Passengers & Accounts',
      whereUr: 'ایڈمن سائیڈ بار → مسافر اور اکاؤنٹس',
    },
    {
      category: 'Fleet, Fares & Zones',
      tab: 'fleet' as const,
      labelEn: 'Fleet & Vehicle Photos',
      labelUr: 'گاڑیاں اور فوٹوز',
      whereEn: 'Admin Sidebar → Fleet & Vehicle Photos / Heat Map & Rickshaw',
      whereUr: 'ایڈمن سائیڈ بار → گاڑیاں اور فوٹوز / ہیٹ میپ اور رکشہ',
    },
    {
      category: 'Support & Safety',
      tab: 'tickets' as const,
      labelEn: 'Support Tickets',
      labelUr: 'سپورٹ ٹکٹس',
      whereEn: 'Admin Sidebar → Support Tickets',
      whereUr: 'ایڈمن سائیڈ بار → سپورٹ ٹکٹس',
    },
    {
      category: '3 Home Layouts (ON/OFF)',
      tab: 'home_layouts' as const,
      labelEn: 'Home Layouts (ON/OFF)',
      labelUr: 'ہوم لے آؤٹس (آن/آف)',
      whereEn: 'Admin Sidebar → Home Layouts (ON/OFF)',
      whereUr: 'ایڈمن سائیڈ بار → ہوم لے آؤٹس (آن/آف)',
    },
  ];

  app.get('/api/admin/ai-assistant/state', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const toggles = readAdminAiToggles();
    const records = db
      .prepare(`SELECT * FROM admin_ai_records ORDER BY created_at DESC LIMIT 80`)
      .all()
      .map((r: any) => ({
        id: r.id,
        kind: r.kind,
        category: r.category,
        title: r.title,
        summary: r.summary,
        spokenSummary: r.spoken_summary || r.summary,
        payloadJson: r.payload_json || '{}',
        storageLocation: r.storage_location || 'Admin AI & Vault → Saved Archive',
        targetTab: r.target_tab || 'ai_assistant',
        createdBy: r.created_by || 'Super Admin',
        createdAt: r.created_at,
      }));
    res.json({
      toggles,
      records,
      storageLocations: STORAGE_LOCATIONS_MAP,
    });
  });

  app.put('/api/admin/ai-assistant/toggles', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const next = sanitizeAdminAiToggles(req.body || {});
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES ('admin_ai_toggles_json', ?)`).run(
      JSON.stringify(next)
    );
    logAdminAudit(req, 'UPDATE_ADMIN_AI_TOGGLES', 'success', JSON.stringify(next));
    res.json({ ok: true, toggles: next });
  });

  app.post('/api/admin/ai-assistant/collect', requireRole('admin'), async (req: AuthedRequest, res: Response) => {
    const lang = req.body?.lang === 'ur' ? 'ur' : 'en';
    const toggles = readAdminAiToggles();
    if (!toggles.masterEnabled) {
      res.status(400).json({
        error:
          lang === 'ur'
            ? 'ماسٹر ڈیٹا کلیکشن سوئچ آف ہے — پہلے ماسٹر سوئچ آن کریں۔'
            : 'Master Data Collection switch is OFF. Turn Master Collection ON to gather data.',
      });
      return;
    }

    const snapshot = gatherEnabledAdminSnapshot(toggles);
    if (!Array.isArray(snapshot.enabledCategories) || snapshot.enabledCategories.length === 0) {
      res.status(400).json({
        error:
          lang === 'ur'
            ? 'کوئی بھی ڈیٹا کیٹیگری آن نہیں ہے — کم از کم ایک کیٹیگری آن کریں۔'
            : 'All data collection category switches are OFF. Turn ON at least one category.',
      });
      return;
    }

    const existingMemories = db
      .prepare(`SELECT title, summary, created_at FROM admin_ai_records WHERE kind = 'memory' ORDER BY created_at DESC LIMIT 12`)
      .all();

    try {
      const { data, modelUsed } = await runAdminAiAssistantInteraction({
        lang,
        prompt:
          lang === 'ur'
            ? 'جن کیٹیگریز کے سوئچ آن ہیں صرف ان کا تازہ ڈیٹا جمع کر کے مختصر ایگزیکٹو خلاصہ اور زبانی رپورٹ بنائیں، اور بتائیں کہ محفوظ شدہ ریکارڈ کہاں سے ملے گا۔'
            : 'Summarize the freshly collected enabled live platform data into a crisp executive report with a short spoken summary, and tell me the exact Admin location where it is archived.',
        togglesSummary: formatTogglesSummary(toggles),
        enabledDataContext: JSON.stringify(snapshot).slice(0, 14000),
        savedMemoriesContext: existingMemories.length ? JSON.stringify(existingMemories) : 'None yet.',
      });

      const id = genId('AIR');
      const title =
        lang === 'ur'
          ? `ڈیٹا سنیپ شاٹ (${snapshot.enabledCategories.length} کیٹیگریز)`
          : `Collected Snapshot (${snapshot.enabledCategories.length} Categories)`;
      const storageLocation = 'Admin AI & Vault → Saved Archive';
      const targetTab = data.recommendedTab || 'ai_assistant';

      db.prepare(
        `INSERT INTO admin_ai_records (id, kind, category, title, summary, spoken_summary, payload_json, storage_location, target_tab, created_by)
         VALUES (?, 'snapshot', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        snapshot.enabledCategories.join(', ').slice(0, 180),
        title,
        data.answer,
        data.spokenSummary,
        JSON.stringify(snapshot),
        storageLocation,
        targetTab,
        String(req.auth?.email || 'Super Admin')
      );

      const savedRow = {
        id,
        kind: 'snapshot' as const,
        category: snapshot.enabledCategories.join(', ').slice(0, 180),
        title,
        summary: data.answer,
        spokenSummary: data.spokenSummary,
        payloadJson: JSON.stringify(snapshot),
        storageLocation,
        targetTab,
        createdBy: String(req.auth?.email || 'Super Admin'),
        createdAt: new Date().toISOString(),
      };

      logAdminAudit(req, 'ADMIN_AI_COLLECT_SNAPSHOT', 'success', `Categories=${snapshot.enabledCategories.join(',')}`);
      res.json({
        ok: true,
        modelUsed,
        record: savedRow,
        answer: data.answer,
        spokenSummary: data.spokenSummary,
        storageLocation,
        targetTab,
      });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Failed to run Gemini Admin AI collection.',
      });
    }
  });

  app.post('/api/admin/ai-assistant/memory', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const summary = String(req.body?.summary || '').trim().slice(0, 2000);
    const category = String(req.body?.category || 'owner_instruction').trim().slice(0, 80);
    const targetTab = String(req.body?.targetTab || 'ai_assistant').trim().slice(0, 40);
    if (!title || !summary) {
      res.status(400).json({ error: 'Title and memory note text are required.' });
      return;
    }

    const toggles = readAdminAiToggles();
    if (!toggles.verbalMemoryEnabled) {
      res.status(400).json({
        error: 'Verbal & Persistent Memory switch is currently OFF. Turn it ON to store memories.',
      });
      return;
    }

    const id = genId('AIM');
    const storageLocation = 'Admin AI & Vault → Verbal Memories';
    db.prepare(
      `INSERT INTO admin_ai_records (id, kind, category, title, summary, spoken_summary, payload_json, storage_location, target_tab, created_by)
       VALUES (?, 'memory', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      category,
      title,
      summary,
      summary,
      JSON.stringify({ source: 'direct_save', savedAt: new Date().toISOString() }),
      storageLocation,
      targetTab,
      String(req.auth?.email || 'Super Admin')
    );

    const record = {
      id,
      kind: 'memory' as const,
      category,
      title,
      summary,
      spokenSummary: summary,
      payloadJson: JSON.stringify({ source: 'direct_save', savedAt: new Date().toISOString() }),
      storageLocation,
      targetTab,
      createdBy: String(req.auth?.email || 'Super Admin'),
      createdAt: new Date().toISOString(),
    };
    res.json({ ok: true, record });
  });

  app.post('/api/admin/ai-assistant/ask', requireRole('admin'), async (req: AuthedRequest, res: Response) => {
    const prompt = String(req.body?.prompt || '').trim().slice(0, 4000);
    const lang = req.body?.lang === 'ur' ? 'ur' : 'en';
    const forceSaveMemory = Boolean(req.body?.saveAsMemory);
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const toggles = readAdminAiToggles();
    const liveData = gatherEnabledAdminSnapshot(toggles);
    const recentRecords = toggles.verbalMemoryEnabled
      ? db
          .prepare(
            `SELECT id, kind, category, title, summary, storage_location, target_tab, created_at
             FROM admin_ai_records ORDER BY created_at DESC LIMIT 20`
          )
          .all()
      : [];

    try {
      const { data, modelUsed } = await runAdminAiAssistantInteraction({
        lang,
        prompt,
        togglesSummary: formatTogglesSummary(toggles),
        enabledDataContext: JSON.stringify(liveData).slice(0, 14000),
        savedMemoriesContext: recentRecords.length ? JSON.stringify(recentRecords).slice(0, 8000) : 'None yet.',
      });

      let savedRecord: any = null;
      if (toggles.verbalMemoryEnabled && (forceSaveMemory || data.shouldSaveMemory)) {
        const memId = genId('AIM');
        const memTitle =
          (data.memoryTitle || '').trim().slice(0, 160) ||
          prompt.slice(0, 70) ||
          (lang === 'ur' ? 'ایڈمن یادداشت' : 'Admin Memory Note');
        const memSummary = (data.memorySummary || data.answer || prompt).trim().slice(0, 2000);
        const memStorage = data.storageLocationLabel || 'Admin AI & Vault → Verbal Memories';
        const memTab = data.recommendedTab || 'ai_assistant';
        db.prepare(
          `INSERT INTO admin_ai_records (id, kind, category, title, summary, spoken_summary, payload_json, storage_location, target_tab, created_by)
           VALUES (?, 'memory', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          memId,
          String(data.memoryCategory || 'owner_instruction').slice(0, 80),
          memTitle,
          memSummary,
          data.spokenSummary || memSummary,
          JSON.stringify({ prompt, savedVia: 'ai_copilot', modelUsed }),
          memStorage,
          memTab,
          String(req.auth?.email || 'Super Admin')
        );
        savedRecord = {
          id: memId,
          kind: 'memory',
          category: String(data.memoryCategory || 'owner_instruction').slice(0, 80),
          title: memTitle,
          summary: memSummary,
          spokenSummary: data.spokenSummary || memSummary,
          payloadJson: JSON.stringify({ prompt, savedVia: 'ai_copilot', modelUsed }),
          storageLocation: memStorage,
          targetTab: memTab,
          createdBy: String(req.auth?.email || 'Super Admin'),
          createdAt: new Date().toISOString(),
        };
      }

      res.json({
        ok: true,
        modelUsed,
        answer: data.answer,
        spokenSummary: data.spokenSummary,
        recommendedTab: data.recommendedTab,
        storageLocationLabel: data.storageLocationLabel,
        savedRecord,
      });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Admin AI Assistant failed to respond.',
      });
    }
  });

  app.delete('/api/admin/ai-assistant/records/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Record ID required.' });
      return;
    }
    const info = db.prepare(`DELETE FROM admin_ai_records WHERE id = ?`).run(id);
    if (!info.changes) {
      res.status(404).json({ error: 'Record not found.' });
      return;
    }
    res.json({ deleted: true, id });
  });

  app.get('/api/admin/verification-logs', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));
    const statusFilter = String(req.query.status || '').trim();
    const rows =
      statusFilter === 'AUTO_APPROVED' || statusFilter === 'PENDING_MANUAL_REVIEW'
        ? (db
            .prepare(`
              SELECT l.*, u.full_name, u.phone, u.email, u.city
              FROM partner_ai_verification_logs l
              LEFT JOIN users u ON u.id = l.partner_id
              WHERE l.status = ?
              ORDER BY l.created_at DESC
              LIMIT ?
            `)
            .all(statusFilter, limit) as any[])
        : (db
            .prepare(`
              SELECT l.*, u.full_name, u.phone, u.email, u.city
              FROM partner_ai_verification_logs l
              LEFT JOIN users u ON u.id = l.partner_id
              ORDER BY l.created_at DESC
              LIMIT ?
            `)
            .all(limit) as any[]);

    const docsStmt = db.prepare('SELECT doc_type, file_data_url, status FROM partner_documents WHERE partner_id = ?');
    const logs = rows.map((r) => ({
      ...r,
      plate_match: Boolean(r.plate_match),
      visual_model_match: Boolean(r.visual_model_match),
      name_match: Boolean(r.name_match),
      license_valid: Boolean(r.license_valid),
      category_locked: Boolean(r.category_locked),
      flags: (() => {
        try {
          return JSON.parse(r.flags_json || '[]');
        } catch {
          return [];
        }
      })(),
      images_checked: (() => {
        try {
          return JSON.parse(r.images_checked_json || '[]');
        } catch {
          return [];
        }
      })(),
      documents: docsStmt.all(r.partner_id),
    }));

    res.json({ logs });
  });

  app.get('/api/admin/backups', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    try {
      const backups = listDatabaseBackups();
      res.json({ backups, maxRetained: 7 });
    } catch {
      res.status(500).json({ error: 'Could not read backups list.' });
    }
  });

  app.post('/api/admin/backups/create', requireRole('admin'), async (_req: AuthedRequest, res: Response) => {
    try {
      const created = await createDatabaseBackup();
      res.json({ ok: true, backup: created, backups: listDatabaseBackups() });
    } catch {
      res.status(500).json({ error: 'Could not create database backup.' });
    }
  });

  app.get('/api/admin/backups/download/:filename', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const fileName = String(req.params.filename || '').trim();
    const safePath = getSafeBackupFilePath(fileName);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid backup filename.' });
      return;
    }
    res.download(safePath, fileName, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ error: 'Backup file not found.' });
      }
    });
  });

  // =========================================================================
  // ADMIN-ONLY SPONSORED ADS MANAGEMENT (STRICT REQUIREMENT VALIDATION GATE)
  // =========================================================================
  const validateSponsoredAdInput = (body: any) => {
    const companyName = String(body?.company_name ?? body?.companyName ?? '').trim().slice(0, 80);
    const headline = String(body?.headline ?? '').trim().slice(0, 100);
    const description = String(body?.description ?? '').trim().slice(0, 240);
    const imageUrl = String(body?.image_url ?? body?.imageUrl ?? '').trim();
    const ctaLabel = String(body?.cta_label ?? body?.ctaLabel ?? '').trim().slice(0, 36);
    const ctaTypeRaw = String(body?.cta_type ?? body?.ctaType ?? '').trim().toLowerCase();
    const ctaValue = String(body?.cta_value ?? body?.ctaValue ?? '').trim().slice(0, 240);
    const targetCity = String(body?.target_city ?? body?.targetCity ?? 'All Pakistan').trim().slice(0, 60) || 'All Pakistan';
    const placementRaw = String(body?.display_placement ?? body?.displayPlacement ?? 'both').trim().toLowerCase();
    const toneRaw = String(body?.accent_tone ?? body?.accentTone ?? 'gold').trim().toLowerCase();
    const audienceRaw = String(body?.target_audience ?? body?.targetAudience ?? 'passenger').trim().toLowerCase();
    const shapeRaw = String(body?.card_shape ?? body?.cardShape ?? 'standard').trim().toLowerCase();
    const durationDays = Math.max(1, Math.min(365, Math.round(Number(body?.duration_days ?? body?.durationDays ?? 30) || 30)));
    const sortOrder = Math.max(0, Math.min(10000, Math.round(Number(body?.sort_order ?? body?.sortOrder ?? 100) || 100)));
    const isActive = body?.is_active === 0 || body?.isActive === false ? 0 : 1;

    const errors: string[] = [];
    if (companyName.length < 2) errors.push('Company / Brand Name must be at least 2 characters.');
    if (headline.length < 4) errors.push('Ad Headline must be at least 4 characters.');
    if (description.length < 8) errors.push('Offer Description must be at least 8 characters.');
    if (
      !imageUrl ||
      imageUrl.length < 5 ||
      imageUrl.length > 220000 ||
      (!imageUrl.startsWith('data:image/') && !imageUrl.startsWith('https://') && !imageUrl.startsWith('/'))
    ) {
      errors.push('A valid Ad Banner Photo or HTTPS image URL (under 220 KB) is required.');
    }
    if (ctaLabel.length < 2) errors.push('Action button label (e.g. Order Now / WhatsApp) is required.');
    if (!['whatsapp', 'phone', 'url'].includes(ctaTypeRaw)) {
      errors.push('Action type must be whatsapp, phone, or url.');
    }
    if (ctaTypeRaw === 'url') {
      if (!/^https:\/\/.+/i.test(ctaValue)) {
        errors.push('Website link must start with https://');
      }
    } else if (ctaValue.replace(/\D+/g, '').length < 7) {
      errors.push('Valid WhatsApp or Phone number (at least 7 digits) is required.');
    }

    const displayPlacement = (['slider', 'landing', 'both'].includes(placementRaw) ? placementRaw : 'both') as
      | 'slider'
      | 'landing'
      | 'both';
    const accentTone = (['gold', 'emerald', 'blue', 'obsidian'].includes(toneRaw) ? toneRaw : 'gold') as
      | 'gold'
      | 'emerald'
      | 'blue'
      | 'obsidian';
    const targetAudience = (['passenger', 'partner', 'both'].includes(audienceRaw) ? audienceRaw : 'passenger') as
      | 'passenger'
      | 'partner'
      | 'both';
    const cardShape = (['standard', 'box', 'tall'].includes(shapeRaw) ? shapeRaw : 'standard') as
      | 'standard'
      | 'box'
      | 'tall';

    return {
      errors,
      clean: {
        company_name: companyName,
        headline,
        description,
        image_url: imageUrl,
        cta_label: ctaLabel,
        cta_type: (['whatsapp', 'phone', 'url'].includes(ctaTypeRaw) ? ctaTypeRaw : 'whatsapp') as 'whatsapp' | 'phone' | 'url',
        cta_value: ctaValue,
        target_city: targetCity,
        display_placement: displayPlacement,
        accent_tone: accentTone,
        target_audience: targetAudience,
        card_shape: cardShape,
        duration_days: durationDays,
        sort_order: sortOrder,
        is_active: isActive,
      },
    };
  };

  app.get('/api/admin/ads', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    const ads = db
      .prepare('SELECT * FROM sponsored_ads ORDER BY sort_order ASC, created_at DESC')
      .all();
    res.json({ ads });
  });

  app.post('/api/admin/ads', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const { errors, clean } = validateSponsoredAdInput(req.body);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], validationErrors: errors });
      return;
    }

    const rawId = String(req.body?.id || '').trim();
    const id =
      rawId && /^[a-zA-Z0-9_-]{4,64}$/.test(rawId)
        ? rawId
        : `AD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + clean.duration_days * 24 * 60 * 60 * 1000).toISOString();
    const createdBy = String(req.auth?.email || 'Super Admin').slice(0, 180);

    db.prepare(
      `INSERT INTO sponsored_ads (
        id, company_name, headline, description, image_url, cta_label, cta_type, cta_value,
        target_city, display_placement, accent_tone, target_audience, card_shape,
        duration_days, expires_at, is_active, sort_order, views_count, clicks_count, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, datetime('now'), datetime('now'))`
    ).run(
      id,
      clean.company_name,
      clean.headline,
      clean.description,
      clean.image_url,
      clean.cta_label,
      clean.cta_type,
      clean.cta_value,
      clean.target_city,
      clean.display_placement,
      clean.accent_tone,
      clean.target_audience,
      clean.card_shape,
      clean.duration_days,
      expiresAt,
      clean.is_active,
      clean.sort_order,
      createdBy
    );

    invalidatePublicConfigCache();
    const created = db.prepare('SELECT * FROM sponsored_ads WHERE id = ?').get(id);
    logAdminAudit(req, 'CREATE_SPONSORED_AD', 'success', `Ad=${id}, Brand=${clean.company_name}`);
    emitToAll('config:updated', { sponsoredAdUpdated: id });
    res.status(201).json({ ad: created });
  });

  app.patch('/api/admin/ads/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const adId = String(req.params.id || '').trim();
    const existing = db.prepare('SELECT * FROM sponsored_ads WHERE id = ?').get(adId) as any;
    if (!existing) {
      res.status(404).json({ error: 'Sponsored ad not found.' });
      return;
    }

    const mergedBody = {
      company_name: req.body?.company_name ?? req.body?.companyName ?? existing.company_name,
      headline: req.body?.headline ?? existing.headline,
      description: req.body?.description ?? existing.description,
      image_url: req.body?.image_url ?? req.body?.imageUrl ?? existing.image_url,
      cta_label: req.body?.cta_label ?? req.body?.ctaLabel ?? existing.cta_label,
      cta_type: req.body?.cta_type ?? req.body?.ctaType ?? existing.cta_type,
      cta_value: req.body?.cta_value ?? req.body?.ctaValue ?? existing.cta_value,
      target_city: req.body?.target_city ?? req.body?.targetCity ?? existing.target_city,
      display_placement: req.body?.display_placement ?? req.body?.displayPlacement ?? existing.display_placement,
      accent_tone: req.body?.accent_tone ?? req.body?.accentTone ?? existing.accent_tone,
      target_audience: req.body?.target_audience ?? req.body?.targetAudience ?? existing.target_audience ?? 'passenger',
      card_shape: req.body?.card_shape ?? req.body?.cardShape ?? existing.card_shape ?? 'standard',
      duration_days: req.body?.duration_days ?? req.body?.durationDays ?? existing.duration_days,
      sort_order: req.body?.sort_order ?? req.body?.sortOrder ?? existing.sort_order,
      is_active: req.body?.is_active ?? req.body?.isActive ?? existing.is_active,
    };

    const { errors, clean } = validateSponsoredAdInput(mergedBody);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], validationErrors: errors });
      return;
    }

    const nextExpiresAt =
      req.body?.duration_days !== undefined || req.body?.durationDays !== undefined
        ? new Date(Date.now() + clean.duration_days * 24 * 60 * 60 * 1000).toISOString()
        : String(existing.expires_at || new Date(Date.now() + clean.duration_days * 86400000).toISOString());

    db.prepare(
      `UPDATE sponsored_ads SET
        company_name = ?, headline = ?, description = ?, image_url = ?,
        cta_label = ?, cta_type = ?, cta_value = ?, target_city = ?,
        display_placement = ?, accent_tone = ?, target_audience = ?, card_shape = ?,
        duration_days = ?, expires_at = ?, is_active = ?, sort_order = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      clean.company_name,
      clean.headline,
      clean.description,
      clean.image_url,
      clean.cta_label,
      clean.cta_type,
      clean.cta_value,
      clean.target_city,
      clean.display_placement,
      clean.accent_tone,
      clean.target_audience,
      clean.card_shape,
      clean.duration_days,
      nextExpiresAt,
      clean.is_active,
      clean.sort_order,
      adId
    );

    invalidatePublicConfigCache();
    const updated = db.prepare('SELECT * FROM sponsored_ads WHERE id = ?').get(adId);
    logAdminAudit(req, 'UPDATE_SPONSORED_AD', 'success', `Ad=${adId}, Active=${clean.is_active}`);
    emitToAll('config:updated', { sponsoredAdUpdated: adId });
    res.json({ ad: updated });
  });

  app.delete('/api/admin/ads/:id', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const adId = String(req.params.id || '').trim();
    const info = db.prepare('DELETE FROM sponsored_ads WHERE id = ?').run(adId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Sponsored ad not found.' });
      return;
    }
    invalidatePublicConfigCache();
    logAdminAudit(req, 'DELETE_SPONSORED_AD', 'success', `Ad=${adId}`);
    emitToAll('config:updated', { sponsoredAdDeleted: adId });
    res.json({ deleted: true, id: adId });
  });
}
