import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Brain,
  Car,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Flame,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Navigation,
  Package,
  Palette,
  PhoneCall,
  Power,
  QrCode,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Star,
  Timer,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandLogo, LanguageToggle, VehicleImage } from '../../components/BrandMark';
import { CaptainTierProgressBar } from '../../components/CaptainTierProgressBar';
import { DriverQrStickerModal, type DriverQrStickerTarget } from '../../components/DriverQrStickerModal';
import { GeminiAutonomousEcosystemModal } from '../../components/GeminiAutonomousEcosystemModal';
import { TableWindowRows, VirtualWindowList } from '../../components/VirtualList';
import { GoogleSheetsSyncPanel } from '../../components/GoogleSheetsSyncPanel';
import { StreetMap } from '../../components/StreetMap';
import { ThemePreferencesPanel, ThemeQuickToggle } from '../../components/ThemeSwitcher';
import { DEFAULT_PUBLIC_CONFIG } from '../../config/defaultConfig';
import {
  mapAvailableRideToBooking,
  useFirebase,
  type PartnerApplicationCloud,
  type WalletBalanceCloud,
  type WalletTopupRequestCloud,
} from '../../contexts/FirebaseContext';
import { useTheme } from '../../contexts/ThemeContext';
import { inferToastType, type ToastType, useToast } from '../../contexts/ToastContext';
import { tr, trBookingStatus, trVerificationStatus } from '../../i18n/translations';
import {
  ApiRequestError,
  apiRequest,
  getRoleToken,
  getStoredRoleUser,
  isBackendOfflineError,
  isNotFoundOrOfflineError,
  purgeNonMatchingRoleStorage,
  setRoleToken,
  setStoredRoleUser,
  useRoleWebSocket,
} from '../../utils/api';
import { isRidePurged, isScheduledPendingExpired, purgeAllLocalRidesCache } from '../../utils/bookingExpiry';
import { formatPkAccountNumber, resolvePaymentAccounts } from '../../utils/paymentAccounts';
import { downloadBookingPdf, downloadWalletReceiptPdf } from '../../utils/pdfGenerator';
import { extractRealPhone } from '../../utils/phonePrivacy';
import { playNotificationBell } from '../../utils/rideBell';
import type {
  AppThemeId,
  AuthLayoutId,
  Booking,
  FleetCategory,
  HomeLayoutId,
  Language,
  MonthlyPackage,
  PassengerAccount,
  ServiceZone,
  SupportTicket,
  User,
  WalletTransaction,
} from '../../types';
import { FleetManagementTab } from './FleetManagementTab';
import { FareManagementTab } from './FareManagementTab';
import { PassengerManagementTab } from './PassengerManagementTab';
import { ZonesManagementTab } from './ZonesManagementTab';
import { BookingsManagementTab } from './BookingsManagementTab';
import { LayoutManagementTab } from './LayoutManagementTab';
import { HomeLayoutsToggleTab } from './HomeLayoutsToggleTab';
import { AdminAiAssistantTab } from './AdminAiAssistantTab';
import { AdminAdsTab } from './AdminAdsTab';
import { AdminSlidingToggle } from '../../components/AdminSlidingToggle';

type AdminTab =
  | 'dashboard'
  | 'ai_assistant'
  | 'ads'
  | 'home_layouts'
  | 'layout'
  | 'theme'
  | 'fleet'
  | 'fares'
  | 'passengers'
  | 'partners'
  | 'bookings'
  | 'zones'
  | 'schedule'
  | 'packages'
  | 'finance'
  | 'sheets'
  | 'tickets'
  | 'security';

type AdminAuthMode = 'login' | 'setup' | 'recovery';

interface AdminPortalProps {
  currentPath?: string;
  lang?: Language;
  onChangeLang?: (l: Language) => void;
  onNavigate?: (path: string) => void;
  onRefreshConfig?: () => Promise<void> | void;
}

const SHARED_PARTNER_SUBMISSIONS_KEY = 'pr_shared_partner_submissions';

function readSharedLocalPartners(): any[] {
  try {
    const raw = localStorage.getItem(SHARED_PARTNER_SUBMISSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSharedLocalPartnerUpdate(
  partnerId: string,
  patch: {
    verification_status?: string;
    admin_notes?: string;
    wallet_delta_pkr?: number;
  },
  extraIds: string[] = []
) {
  try {
    const idSet = new Set(
      [partnerId, ...extraIds].map((v) => String(v || '').trim()).filter(Boolean)
    );
    const emailSet = new Set(
      [partnerId, ...extraIds]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => v.includes('@'))
    );
    const matchesItem = (item: any) => {
      if (!item) return false;
      const candidates = [item.user_id, item.id, item.cloud_uid]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      if (candidates.some((c) => idSet.has(c))) return true;
      const itemEmail = String(item.email || '').trim().toLowerCase();
      return Boolean(itemEmail && emailSet.has(itemEmail));
    };

    const list = readSharedLocalPartners();
    const updated = list.map((item) => {
      if (!matchesItem(item)) {
        return item;
      }
      return {
        ...item,
        ...(patch.verification_status ? { verification_status: patch.verification_status } : {}),
        ...(typeof patch.admin_notes === 'string' ? { admin_notes: patch.admin_notes } : {}),
        ...(typeof patch.wallet_delta_pkr === 'number'
          ? { wallet_balance_pkr: Number(item.wallet_balance_pkr || 0) + patch.wallet_delta_pkr }
          : {}),
        updated_at: new Date().toISOString(),
      };
    });
    localStorage.setItem(SHARED_PARTNER_SUBMISSIONS_KEY, JSON.stringify(updated));

    // Also update active per-ID cached partner profile if present in same browser
    for (const id of idSet) {
      if (id.includes('@')) continue;
      const key = `pr_profile_partner_${id}`;
      const rawProf = localStorage.getItem(key);
      if (!rawProf) continue;
      const prof = JSON.parse(rawProf);
      if (prof && (idSet.has(String(prof.user_id || '').trim()) || key === `pr_profile_partner_${id}`)) {
        const nextProf = {
          ...prof,
          ...(patch.verification_status ? { verification_status: patch.verification_status } : {}),
          ...(typeof patch.admin_notes === 'string' ? { admin_notes: patch.admin_notes } : {}),
          ...(typeof patch.wallet_delta_pkr === 'number'
            ? { wallet_balance_pkr: Number(prof.wallet_balance_pkr || 0) + patch.wallet_delta_pkr }
            : {}),
        };
        localStorage.setItem(key, JSON.stringify(nextProf));
      }
    }
  } catch {
    // ignore storage errors
  }
}

function mapCloudAppToAdminPartner(app: PartnerApplicationCloud): any {
  const docs = Array.isArray(app.documents)
    ? app.documents.map((d) => ({
        id: `${app.uid}_${d.docType}`,
        partner_id: app.uid,
        doc_type: d.docType,
        file_name: d.fileName,
        file_data_url: d.fileDataUrl,
        status: d.status || 'pending',
        expiry_date: d.expiryDate || '',
        is_public: d.isPublic ? 1 : 0,
        review_notes: d.reviewNotes || '',
      }))
    : [];

  return {
    user_id: app.uid,
    cloud_uid: app.uid,
    full_name: app.fullName || 'Pro Partner',
    email: app.email || '',
    phone: app.phone || '',
    reference_phone: app.referencePhone || '',
    operating_city: app.operatingCity || 'Islamabad',
    cnic_number: app.cnicNumber || '',
    cnic_expiry: app.cnicExpiry || '',
    licence_number: app.licenceNumber || '',
    licence_expiry: app.licenceExpiry || '',
    vehicle_category_id: app.vehicleCategoryId || 'fleet-sedan',
    vehicle_name: app.vehicleName || '',
    vehicle_number: app.vehicleNumber || '',
    seating_capacity: app.seatingCapacity || 4,
    fuel_type: app.fuelType || 'Petrol',
    service_eligibility: Array.isArray(app.serviceEligibility) ? app.serviceEligibility : ['pick_and_drop'],
    verification_status: app.verificationStatus || 'under_review',
    admin_notes: app.adminNotes || '',
    wallet_balance_pkr: 0,
    pending_vehicle_review: 0,
    documents: docs,
    docs_count: Math.max(Number(app.docsCount || 0), docs.length),
    source: 'cloud',
  };
}

function toEpochMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val?.toDate === 'function') {
    const t = val.toDate().getTime();
    return Number.isFinite(t) ? t : 0;
  }
  const s = String(val).trim();
  if (!s) return 0;
  // SQLite datetime('now') produces 'YYYY-MM-DD HH:MM:SS' in UTC without 'T'/'Z'
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)
    ? `${s.replace(' ', 'T')}Z`
    : s;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeDocs(baseDocs: any[], incomingDocs: any[]): any[] {
  const byType = new Map<string, any>();
  for (const d of baseDocs || []) {
    if (d?.doc_type) byType.set(d.doc_type, d);
  }
  for (const d of incomingDocs || []) {
    if (d?.doc_type && (!byType.has(d.doc_type) || (!byType.get(d.doc_type)?.file_data_url && d.file_data_url))) {
      byType.set(d.doc_type, d);
    }
  }
  return Array.from(byType.values());
}

function normalizeAdminPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (digits.startsWith('0092') && digits.length >= 13) normalized = `0${digits.slice(4)}`;
  else if (digits.startsWith('92') && digits.length === 12) normalized = `0${digits.slice(2)}`;
  else if (digits.startsWith('3') && digits.length === 10) normalized = `0${digits}`;
  if (normalized.length < 10) return '';
  if (/^0+$/.test(normalized) || /^030{8,9}$/.test(normalized)) return '';
  return normalized;
}

function isSyntheticAdminEmail(email?: string | null): boolean {
  const em = String(email || '').trim().toLowerCase();
  return !em || em.endsWith('@prorider.pk') || em.endsWith('@phone.prorider.pk');
}

function mergePartnerLists(expressList: any[], cloudApps: PartnerApplicationCloud[], localList: any[]): any[] {
  const resultMap = new Map<string, any>();
  const emailToKey = new Map<string, string>();
  const phoneToKey = new Map<string, string>();
  const uidToKey = new Map<string, string>();

  const PRE_REVIEW = new Set(['incomplete', 'documents_pending', 'under_review']);
  const DECISIVE = new Set(['approved', 'rejected', 'suspended']);
  const preReviewRank = (s: string) => (s === 'under_review' ? 2 : s === 'documents_pending' ? 1 : 0);

  const resolveMergedStatus = (existingStatus: string, incomingStatus: string, sourceLabel: string) => {
    const cur = String(existingStatus || '').trim();
    const inc = String(incomingStatus || '').trim();
    if (!inc) return cur || 'incomplete';
    if (!cur) return inc;

    // Never allow stale browser-local cache to downgrade an already decisive server/cloud status
    if (sourceLabel === 'local' && DECISIVE.has(cur) && PRE_REVIEW.has(inc)) {
      return cur;
    }

    // If cloud holds a decisive review decision (approved/rejected/suspended), prefer it over pre-review server/local states
    if (sourceLabel === 'cloud' && DECISIVE.has(inc) && PRE_REVIEW.has(cur)) {
      return inc;
    }

    // If server/local is already approved and neither decisive status overrides it, stay approved
    if (cur === 'approved' && PRE_REVIEW.has(inc)) {
      return 'approved';
    }
    if (inc === 'approved' && PRE_REVIEW.has(cur)) {
      return 'approved';
    }

    // Between two pre-review statuses, keep the most progressed submission state
    if (PRE_REVIEW.has(cur) && PRE_REVIEW.has(inc)) {
      return preReviewRank(inc) > preReviewRank(cur) ? inc : cur;
    }

    // Cloud authoritative decision overrides server if both are decisive and differ
    if (sourceLabel === 'cloud' && DECISIVE.has(inc)) {
      return inc;
    }

    return cur;
  };

  const upsert = (raw: any, sourceLabel: string) => {
    if (!raw) return;
    const uid = String(raw.user_id || raw.id || '').trim();
    const cloudUid = String(raw.cloud_uid || '').trim();
    const emailKey = String(raw.email || '').trim().toLowerCase();
    const realEmailKey = !isSyntheticAdminEmail(emailKey) ? emailKey : '';
    const normPhone = normalizeAdminPhone(raw.phone);
    const cleanRawPhone = normPhone && !String(raw.phone || '').startsWith('P-') && !String(raw.phone || '').startsWith('G-') ? normPhone : '';

    const existingKeyByUid =
      (uid && resultMap.has(uid) ? uid : '') ||
      (uid && uidToKey.get(uid)) ||
      (cloudUid && resultMap.has(cloudUid) ? cloudUid : '') ||
      (cloudUid && uidToKey.get(cloudUid)) ||
      '';
    const existingKeyByEmail = realEmailKey ? emailToKey.get(realEmailKey) || '' : '';
    const candidateByPhone = cleanRawPhone ? phoneToKey.get(cleanRawPhone) || '' : '';
    const existingByPhone = candidateByPhone ? resultMap.get(candidateByPhone) : null;
    const existingPhoneRealEmail =
      existingByPhone && !isSyntheticAdminEmail(existingByPhone.email)
        ? String(existingByPhone.email).trim().toLowerCase()
        : '';
    const phoneMatchSafe =
      Boolean(candidateByPhone) &&
      (!realEmailKey || !existingPhoneRealEmail || existingPhoneRealEmail === realEmailKey);

    const existingKey =
      existingKeyByUid ||
      existingKeyByEmail ||
      (phoneMatchSafe ? candidateByPhone : '') ||
      uid ||
      realEmailKey ||
      cleanRawPhone;
    if (!existingKey) return;

    const existing = resultMap.get(existingKey);
    const normalizedDocs = Array.isArray(raw.documents) ? raw.documents : [];
    const normalizedServices = Array.isArray(raw.service_eligibility)
      ? raw.service_eligibility
      : ['pick_and_drop'];

    const pickRealPhone = (cur?: string, inc?: string) => {
      const c = String(cur || '').trim();
      const i = String(inc || '').trim();
      const cSynthetic = !c || c.startsWith('P-') || c.startsWith('G-') || c.startsWith('R-');
      const iSynthetic = !i || i.startsWith('P-') || i.startsWith('G-') || i.startsWith('R-');
      if (!cSynthetic) return c;
      if (!iSynthetic) return i;
      return c || i;
    };

    if (!existing) {
      resultMap.set(existingKey, {
        ...raw,
        user_id: uid || existingKey,
        cloud_uid: raw.cloud_uid || (sourceLabel === 'cloud' ? uid : undefined),
        cloud_verification_status:
          sourceLabel === 'cloud' ? raw.verification_status || 'under_review' : raw.cloud_verification_status,
        service_eligibility: normalizedServices,
        documents: normalizedDocs,
        source: raw.source || sourceLabel,
      });
    } else {
      resultMap.set(existingKey, {
        ...existing,
        full_name: existing.full_name || raw.full_name,
        email: existing.email || raw.email,
        phone: pickRealPhone(existing.phone, raw.phone),
        reference_phone: pickRealPhone(existing.reference_phone, raw.reference_phone),
        operating_city: existing.operating_city || raw.operating_city,
        cnic_number: existing.cnic_number || raw.cnic_number,
        cnic_issue_date: existing.cnic_issue_date || raw.cnic_issue_date,
        cnic_expiry: existing.cnic_expiry || raw.cnic_expiry,
        father_name: existing.father_name || raw.father_name,
        licence_number: existing.licence_number || raw.licence_number,
        licence_expiry: existing.licence_expiry || raw.licence_expiry,
        vehicle_name: existing.vehicle_name || raw.vehicle_name,
        vehicle_number: existing.vehicle_number || raw.vehicle_number,
        owner_name: existing.owner_name || raw.owner_name,
        tax_paid_status: existing.tax_paid_status || raw.tax_paid_status,
        tax_due_date: existing.tax_due_date || raw.tax_due_date,
        accept_lower_categories:
          existing.accept_lower_categories !== undefined ? existing.accept_lower_categories : raw.accept_lower_categories,
        completed_trips_count: Math.max(
          Number(existing.completed_trips_count || 0),
          Number(raw.completed_trips_count || 0)
        ),
        avg_rating: existing.avg_rating ?? raw.avg_rating ?? null,
        rating_count: Math.max(Number(existing.rating_count || 0), Number(raw.rating_count || 0)),
        seating_capacity: existing.seating_capacity || raw.seating_capacity,
        fuel_type: existing.fuel_type || raw.fuel_type,
        admin_notes: existing.admin_notes || raw.admin_notes,
        cloud_uid: existing.cloud_uid || raw.cloud_uid || (sourceLabel === 'cloud' ? uid : undefined),
        cloud_verification_status:
          sourceLabel === 'cloud'
            ? raw.verification_status || existing.cloud_verification_status
            : existing.cloud_verification_status,
        verification_status: resolveMergedStatus(
          existing.verification_status,
          raw.verification_status,
          sourceLabel
        ),
        service_eligibility:
          existing.service_eligibility?.length ? existing.service_eligibility : normalizedServices,
        documents: mergeDocs(existing.documents, normalizedDocs),
        docs_count: Math.max(
          Number(existing.docs_count || 0),
          Number(raw.docs_count || 0),
          mergeDocs(existing.documents, normalizedDocs).length
        ),
      });
    }
    if (uid) uidToKey.set(uid, existingKey);
    if (cloudUid) uidToKey.set(cloudUid, existingKey);
    if (realEmailKey && !emailToKey.has(realEmailKey)) emailToKey.set(realEmailKey, existingKey);
    if (cleanRawPhone && !phoneToKey.has(cleanRawPhone)) phoneToKey.set(cleanRawPhone, existingKey);
  };

  for (const p of expressList || []) upsert(p, 'server');
  for (const app of cloudApps || []) upsert(mapCloudAppToAdminPartner(app), 'cloud');
  for (const loc of localList || []) upsert(loc, 'local');

  const priority = (status: string) => {
    if (status === 'under_review') return 0;
    if (status === 'documents_pending') return 1;
    if (status === 'approved') return 2;
    if (status === 'incomplete') return 3;
    return 4;
  };

  return Array.from(resultMap.values()).sort((a, b) => {
    const prioDiff = priority(a.verification_status) - priority(b.verification_status);
    if (prioDiff !== 0) return prioDiff;
    return toEpochMs(b.updated_at || b.created_at) - toEpochMs(a.updated_at || a.created_at);
  });
}

function mergeWalletTopups(expressTopups: any[], cloudTopups: WalletTopupRequestCloud[]): any[] {
  const byId = new Map<string, any>();

  const normalizeExpressStatus = (st: string) =>
    st === 'confirmed' ? 'approved' : st === 'failed' || st === 'rejected' ? 'rejected' : 'pending';

  for (const row of expressTopups || []) {
    if (!row?.id) continue;
    byId.set(row.id, {
      id: row.id,
      tx_ref: row.tx_ref || row.id,
      user_id: row.user_id,
      role: row.role || 'passenger',
      amount_pkr: Number(row.amount_pkr || 0),
      payment_method: row.payment_method || 'jazzcash',
      status: normalizeExpressStatus(row.status),
      tid_ref: row.tid_ref || '',
      description: row.description || '',
      proof_data_url: row.proof_data_url || '',
      admin_note: row.admin_note || '',
      reviewed_by: row.reviewed_by || '',
      full_name: row.full_name || 'PRO RIDER User',
      phone: row.phone || '',
      email: row.email || '',
      created_at: row.created_at || new Date().toISOString(),
      hasServer: true,
      hasCloud: false,
    });
  }

  for (const cr of cloudTopups || []) {
    if (!cr?.id) continue;
    const createdIso =
      typeof cr.createdAt?.toDate === 'function'
        ? cr.createdAt.toDate().toISOString()
        : typeof cr.createdAt === 'string'
        ? cr.createdAt
        : new Date().toISOString();
    const existing =
      byId.get(cr.id) ||
      Array.from(byId.values()).find(
        (x) =>
          x.tid_ref &&
          cr.tidRef &&
          x.tid_ref === cr.tidRef &&
          x.role === cr.role &&
          Number(x.amount_pkr) === Number(cr.amountPkr)
      );
    if (existing) {
      byId.set(existing.id, {
        ...existing,
        cloud_id: cr.id,
        cloud_uid: cr.uid,
        hasCloud: true,
        status: existing.status === 'pending' && cr.status !== 'pending' ? cr.status : existing.status,
        admin_note: existing.admin_note || cr.adminNote || '',
        proof_data_url: existing.proof_data_url || cr.proofDataUrl || '',
        email: existing.email || cr.userEmail || '',
        phone: existing.phone || cr.userPhone || '',
      });
    } else {
      byId.set(cr.id, {
        id: cr.id,
        cloud_id: cr.id,
        cloud_uid: cr.uid,
        tx_ref: cr.tidRef || cr.id,
        user_id: cr.uid,
        role: cr.role,
        amount_pkr: Number(cr.amountPkr || 0),
        payment_method: cr.method,
        status: cr.status,
        tid_ref: cr.tidRef || '',
        description: cr.note || '',
        proof_data_url: cr.proofDataUrl || '',
        admin_note: cr.adminNote || '',
        reviewed_by: cr.reviewedBy || '',
        full_name: cr.userName || 'PRO RIDER User',
        phone: cr.userPhone || '',
        email: cr.userEmail || '',
        created_at: createdIso,
        hasServer: false,
        hasCloud: true,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (b.status === 'pending' && a.status !== 'pending') return 1;
    return toEpochMs(b.created_at) - toEpochMs(a.created_at);
  });
}

function applyCloudWalletBalancesToPartners(partnerList: any[], cloudWallets: WalletBalanceCloud[]): any[] {
  if (!Array.isArray(cloudWallets) || cloudWallets.length === 0) return partnerList;
  const walletMap = new Map<string, WalletBalanceCloud>();
  for (const w of cloudWallets) {
    if (w?.uid) walletMap.set(w.uid, w);
  }
  return partnerList.map((p) => {
    const w = walletMap.get(p.cloud_uid || '') || walletMap.get(p.user_id || '');
    if (!w) return p;
    return {
      ...p,
      wallet_balance_pkr: Math.max(Number(p.wallet_balance_pkr || 0), Number(w.balancePkr || 0)),
    };
  });
}

function readAllLocalPassengerBookings(): Booking[] {
  const all: Booking[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('pr_local_bookings_passenger_')) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item?.id && !isRidePurged(item)) {
                all.push(item);
              }
            }
          }
        }
      }
    }
  } catch {
    // ignore storage quota errors
  }
  return all;
}

const BOOKING_STAGE_RANK: Record<string, number> = {
  searching: 1,
  negotiating: 2,
  confirmed: 3,
  on_the_way: 4,
  arrived: 5,
  started: 6,
  completed: 7,
  cancelled: 8,
};

function mergeAdminApplications(
  aList?: Booking['applications'],
  bList?: Booking['applications']
) {
  const byKey = new Map<string, NonNullable<Booking['applications']>[number]>();
  for (const app of [...(aList || []), ...(bList || [])]) {
    if (!app) continue;
    const key = app.partner_id || app.id;
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, app);
    } else {
      byKey.set(key, {
        ...existing,
        ...app,
        status:
          existing.status === 'approved' || app.status === 'approved'
            ? 'approved'
            : existing.status === 'rejected' || app.status === 'rejected'
            ? 'rejected'
            : app.status || existing.status,
      });
    }
  }
  return Array.from(byKey.values());
}

function mergeAdminBookingLists(
  expressList: Booking[],
  cloudList: Booking[],
  localList: Booking[]
): Booking[] {
  const byId = new Map<string, Booking>();

  const upsert = (incoming: Booking, preferIncomingFields: boolean) => {
    if (!incoming?.id) return;
    const existing = byId.get(incoming.id);
    if (!existing) {
      byId.set(incoming.id, incoming);
      return;
    }
    const existingRank = BOOKING_STAGE_RANK[String(existing.status || '').toLowerCase()] || 0;
    const incomingRank = BOOKING_STAGE_RANK[String(incoming.status || '').toLowerCase()] || 0;
    const useIncomingStatus =
      incomingRank > existingRank ||
      (preferIncomingFields && incomingRank >= existingRank);

    const mergedApps = mergeAdminApplications(existing.applications, incoming.applications);
    const pendingAppsCount = mergedApps.filter((a) => a.status === 'pending').length;

    byId.set(incoming.id, {
      ...(preferIncomingFields ? existing : incoming),
      ...(preferIncomingFields ? incoming : existing),
      status: useIncomingStatus ? incoming.status : existing.status,
      passenger_phone: incoming.passenger_phone || existing.passenger_phone,
      partner_id: incoming.partner_id || existing.partner_id || null,
      partner_name: incoming.partner_name || existing.partner_name || undefined,
      partner_phone: incoming.partner_phone || existing.partner_phone || undefined,
      partner_whatsapp: incoming.partner_whatsapp || existing.partner_whatsapp || undefined,
      partner_email: incoming.partner_email || existing.partner_email || undefined,
      partner_vehicle_name: incoming.partner_vehicle_name || existing.partner_vehicle_name || undefined,
      partner_vehicle_number: incoming.partner_vehicle_number || existing.partner_vehicle_number || undefined,
      partner_vehicle_category_id:
        incoming.partner_vehicle_category_id || existing.partner_vehicle_category_id || undefined,
      partner_operating_city: incoming.partner_operating_city || existing.partner_operating_city || undefined,
      partner_cnic: incoming.partner_cnic || existing.partner_cnic || undefined,
      partner_licence: incoming.partner_licence || existing.partner_licence || undefined,
      partner_seating_capacity: incoming.partner_seating_capacity ?? existing.partner_seating_capacity,
      partner_verification_status:
        incoming.partner_verification_status || existing.partner_verification_status || undefined,
      partner_completed_trips: incoming.partner_completed_trips ?? existing.partner_completed_trips,
      partner_avg_rating: incoming.partner_avg_rating ?? existing.partner_avg_rating ?? null,
      payment_status:
        existing.payment_status === 'PAID' || incoming.payment_status === 'PAID'
          ? 'PAID'
          : incoming.payment_status || existing.payment_status,
      my_rating:
        typeof incoming.my_rating === 'number'
          ? incoming.my_rating
          : typeof existing.my_rating === 'number'
          ? existing.my_rating
          : null,
      applications: mergedApps.length > 0 ? mergedApps : existing.applications || incoming.applications,
      total_applicants_count:
        mergedApps.length > 0
          ? pendingAppsCount
          : Math.max(Number(existing.total_applicants_count || 0), Number(incoming.total_applicants_count || 0)),
    });
  };

  for (const b of localList || []) upsert(b, false);
  for (const b of expressList || []) upsert(b, true);
  for (const b of cloudList || []) upsert(b, true);

  return Array.from(byId.values())
    .filter((b) => !isRidePurged(b))
    .sort((a, b) => toEpochMs(b.created_at) - toEpochMs(a.created_at));
}

function enrichBookingsWithPartnerDetails(bookingList: Booking[], partnerList: any[]): Booking[] {
  if (!Array.isArray(bookingList) || bookingList.length === 0 || !Array.isArray(partnerList) || partnerList.length === 0) {
    return bookingList;
  }
  const byId = new Map<string, any>();
  const byPhone = new Map<string, any>();
  for (const p of partnerList) {
    if (!p) continue;
    if (p.user_id) byId.set(String(p.user_id).trim(), p);
    if (p.cloud_uid) byId.set(String(p.cloud_uid).trim(), p);
    if (p.phone) {
      const digits = String(p.phone).replace(/\D/g, '').slice(-10);
      if (digits.length >= 7) byPhone.set(digits, p);
    }
  }
  return bookingList.map((b) => {
    const pid = b.partner_id ? String(b.partner_id).trim() : '';
    const pDigits = b.partner_phone ? String(b.partner_phone).replace(/\D/g, '').slice(-10) : '';
    const matched = (pid && byId.get(pid)) || (pDigits.length >= 7 && byPhone.get(pDigits)) || null;
    if (!matched) return b;
    return {
      ...b,
      partner_name: b.partner_name || matched.full_name,
      partner_phone: b.partner_phone || matched.phone,
      partner_whatsapp: b.partner_whatsapp || matched.whatsapp || matched.phone,
      partner_email: b.partner_email || matched.email,
      partner_vehicle_name: b.partner_vehicle_name || matched.vehicle_name,
      partner_vehicle_number: b.partner_vehicle_number || matched.vehicle_number,
      partner_vehicle_category_id: b.partner_vehicle_category_id || matched.vehicle_category_id,
      partner_operating_city: b.partner_operating_city || matched.operating_city || matched.city,
      partner_cnic: b.partner_cnic || matched.cnic_number,
      partner_licence: b.partner_licence || matched.licence_number,
      partner_seating_capacity: b.partner_seating_capacity ?? matched.seating_capacity,
      partner_verification_status: b.partner_verification_status || matched.verification_status,
    };
  });
}

function computeAdminBookingMetrics(bookingList: Booking[]) {
  const activeBookings = bookingList.filter(
    (b) =>
      ['searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status) &&
      !isRidePurged(b)
  ).length;
  const completedList = bookingList.filter((b) => b.status === 'completed' && !isRidePurged(b));
  const pendingMonthlyAppsCount = bookingList.filter(
    (b) =>
      b.booking_mode === 'schedule' &&
      !b.partner_id &&
      ['searching', 'negotiating'].includes(b.status) &&
      !isScheduledPendingExpired(b) &&
      ((b.total_applicants_count || 0) > 0 ||
        (b.applications || []).some((a) => a.status === 'pending'))
  ).length;
  const gmvPkr = completedList.reduce((acc, b) => acc + Number(b.total_bill_pkr || 0), 0);
  const commissionPkr = completedList.reduce((acc, b) => acc + Number(b.commission_pkr || 0), 0);
  return {
    activeBookings,
    completedBookings: completedList.length,
    pendingMonthlyAppsCount,
    gmvPkr,
    commissionPkr,
    mapBookings: bookingList.slice(0, 40),
  };
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  currentPath = '/admin',
  lang = 'en',
  onChangeLang,
  onNavigate,
  onRefreshConfig,
}) => {
  const {
    firebaseUser,
    authReady,
    redirectAuthUser,
    redirectError,
    clearRedirectState,
    signInAdminWithGooglePopup,
    signOutFirebase,
    adminAvailableRides,
    onlinePartners: cloudOnlinePartners,
    allPartnerLocationsCloud,
    fetchAllAvailableRidesForAdmin,
    fetchAllPartnerApplicationsForAdmin,
    fetchPartnerDocumentsForAdmin,
    reviewPartnerApplicationInFirestore,
    fetchAllWalletTopupsForAdmin,
    fetchAllWalletsForAdmin,
    reviewWalletTopupRequestInFirestore,
    creditUserWalletInFirestore,
    sendWalletReceiptNoteInFirestore,
    adminClearAllRidesInFirestore,
    savePublicLayoutConfigToFirestore,
  } = useFirebase();
  const { uiControls: currentUiControls, adminDefaultConfig } = useTheme();
  const [token, setToken] = useState<string | null>(() => getRoleToken('admin'));
  const [adminUser, setAdminUser] = useState<User | null>(() => getStoredRoleUser<User>('admin'));
  const [setupCompleted, setSetupCompleted] = useState<boolean | null>(null);
  const [authMode, setAuthMode] = useState<AdminAuthMode>('login');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  // Setup state
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupChallenge, setSetupChallenge] = useState<{ challengeId: string; challengeToken: string } | null>(null);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupPhrase, setSetupPhrase] = useState('');
  const [issuedBackupKey, setIssuedBackupKey] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<{ token: string; user: User } | null>(null);
  const [backupSavedAck, setBackupSavedAck] = useState(false);

  // Recovery state
  const [recEmail, setRecEmail] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recMethod, setRecMethod] = useState<'phrase' | 'backup_key'>('phrase');
  const [recSecret, setRecSecret] = useState('');
  const [recChallenge, setRecChallenge] = useState<{
    challengeId: string;
    challengeToken: string;
    recoveredViaBackupKey?: boolean;
  } | null>(null);
  const [recNewPass, setRecNewPass] = useState('');
  const [recConfirmPass, setRecConfirmPass] = useState('');
  const [recRotateKey, setRecRotateKey] = useState(true);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tab, setTab] = useState<AdminTab>(() => {
    try {
      const saved =
        sessionStorage.getItem('pr_admin_active_tab') ||
        localStorage.getItem('pr_admin_active_tab');
      const validTabs: AdminTab[] = [
        'dashboard',
        'ai_assistant',
        'ads',
        'home_layouts',
        'layout',
        'theme',
        'fleet',
        'fares',
        'passengers',
        'partners',
        'bookings',
        'zones',
        'schedule',
        'packages',
        'finance',
        'sheets',
        'tickets',
        'security',
      ];
      if (saved && validTabs.includes(saved as AdminTab)) {
        return saved as AdminTab;
      }
    } catch {
      // ignore
    }
    return 'dashboard';
  });
  useEffect(() => {
    try {
      sessionStorage.setItem('pr_admin_active_tab', tab);
      localStorage.setItem('pr_admin_active_tab', tab);
    } catch {
      // ignore
    }
  }, [tab]);
  const [overview, setOverview] = useState<any>(null);
  const [partners, setPartners] = useState<any[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [fleet, setFleet] = useState<FleetCategory[]>([]);
  const [zones, setZones] = useState<ServiceZone[]>([]);
  const [packages, setPackages] = useState<MonthlyPackage[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [deletionRequests, setDeletionRequests] = useState<any[]>([]);
  const [securityLogs, setSecurityLogs] = useState<any[]>([]);
  const [passengers, setPassengers] = useState<PassengerAccount[]>([]);
  const [selectedBookingIdForConsole, setSelectedBookingIdForConsole] = useState<string | null>(null);
  const [adminAlertsOpen, setAdminAlertsOpen] = useState(false);
  const [seenAlertKeys, setSeenAlertKeys] = useState<Record<string, boolean>>({});
  const notifiedAlertKeysRef = useRef<Set<string> | null>(null);

  const openBookingInspector = useCallback((bookingId: string) => {
    setSelectedBookingIdForConsole(bookingId);
    setTab('bookings');
    setMobileMenuOpen(false);
    setAdminAlertsOpen(false);
  }, []);

  const adminLiveAlerts = React.useMemo(() => {
    const items: Array<{
      key: string;
      bookingId: string;
      kind: 'match' | 'applied' | 'unmatched';
      title: string;
      subtitle: string;
      routeLabel: string;
      farePkr: number;
      createdMs: number;
    }> = [];
    const activeVisible = bookings.filter((b) => b?.id && !isRidePurged(b));
    let schedNum = 0;
    let instNum = 0;
    for (const b of activeVisible) {
      const isInstant = b.booking_mode === 'go_now';
      if (isInstant) instNum += 1;
      else schedNum += 1;
      const routeLabel = isInstant
        ? tr(lang, `Instant #${instNum}`, `انسٹنٹ #${instNum}`)
        : tr(lang, `Route #${schedNum}`, `روٹ #${schedNum}`);
      const createdMs = new Date((b as any).updated_at || b.created_at || Date.now()).getTime() || 0;
      const pendingApps =
        b.applications?.filter((a) => a.status === 'pending').length ?? b.total_applicants_count ?? 0;

      if (['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status) && (b.partner_name || b.partner_id)) {
        items.push({
          key: `match_${b.id}_${b.partner_id || b.partner_name}_${b.status}`,
          bookingId: b.id,
          kind: 'match',
          title: tr(lang, `Driver ↔ Passenger Matched (${routeLabel})`, `ڈرائیور اور مسافر میچ ہو گئے (${routeLabel})`),
          subtitle: `${b.passenger_name || 'Passenger'} ↔ ${b.partner_name || 'Captain'}`,
          routeLabel,
          farePkr: Number(b.agreed_fare_pkr || b.total_bill_pkr || 0),
          createdMs,
        });
      } else if (pendingApps > 0 && !['completed', 'cancelled'].includes(b.status)) {
        items.push({
          key: `applied_${b.id}_${pendingApps}`,
          bookingId: b.id,
          kind: 'applied',
          title: tr(
            lang,
            `${pendingApps} Captain(s) Applied (${routeLabel})`,
            `${pendingApps} ڈرائیورز کی درخواستیں (${routeLabel})`
          ),
          subtitle: `${b.passenger_name || 'Passenger'} · ${b.pickup_address || ''}`,
          routeLabel,
          farePkr: Number(b.total_bill_pkr || 0),
          createdMs,
        });
      } else if (
        ['searching', 'negotiating'].includes(b.status) &&
        !b.partner_id &&
        !b.partner_name &&
        !isScheduledPendingExpired(b)
      ) {
        items.push({
          key: `unmatched_${b.id}`,
          bookingId: b.id,
          kind: 'unmatched',
          title: tr(lang, `Needs Vehicle Match (${routeLabel})`, `گاڑی / ڈرائیور میچ درکار ہے (${routeLabel})`),
          subtitle: `${b.passenger_name || 'Passenger'} · ${b.pickup_address || ''}`,
          routeLabel,
          farePkr: Number(b.total_bill_pkr || 0),
          createdMs,
        });
      }
    }
    return items.sort((a, b) => b.createdMs - a.createdMs).slice(0, 25);
  }, [bookings, lang]);

  const unreadAlertsCount = React.useMemo(
    () => adminLiveAlerts.filter((a) => !seenAlertKeys[a.key]).length,
    [adminLiveAlerts, seenAlertKeys]
  );

  useEffect(() => {
    if (!token) return;
    if (notifiedAlertKeysRef.current === null) {
      if (adminLiveAlerts.length > 0) {
        notifiedAlertKeysRef.current = new Set(adminLiveAlerts.map((a) => a.key));
      }
      return;
    }
    const fresh = adminLiveAlerts.filter((a) => !notifiedAlertKeysRef.current!.has(a.key));
    if (fresh.length > 0) {
      fresh.forEach((a) => notifiedAlertKeysRef.current!.add(a.key));
      try {
        playNotificationBell(undefined, 3);
      } catch {
        // ignore autoplay restrictions
      }
      const first = fresh[0];
      toast.show(`${first.title}: ${first.subtitle}`, {
        type: first.kind === 'match' ? 'success' : 'warning',
      });
    }
  }, [adminLiveAlerts, token]);

  const [selectedFleetId, setSelectedFleetId] = useState<string>('');
  const [fareForm, setFareForm] = useState<Partial<FleetCategory>>({});
  const [newFleetName, setNewFleetName] = useState('');
  const [newFleetRate, setNewFleetRate] = useState('45');
  const [newPkgName, setNewPkgName] = useState('');
  const [newPkgPrice, setNewPkgPrice] = useState('24000');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [partnerNotes, setPartnerNotes] = useState<Record<string, string>>({});
  const [partnerFilter, setPartnerFilter] = useState<'all' | 'pending' | 'approved' | 'other'>('all');
  const [partnerSearchQuery, setPartnerSearchQuery] = useState('');
  const [adminMapFilter, setAdminMapFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [walletTopups, setWalletTopups] = useState<any[]>([]);
  const [topupAdminNotes, setTopupAdminNotes] = useState<Record<string, string>>({});
  const [topupFilter, setTopupFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [topupBusyId, setTopupBusyId] = useState<string | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [ringModalOpen, setRingModalOpen] = useState(false);
  const [ringDraftSec, setRingDraftSec] = useState<number>(10);
  const [callAlertDraftEnabled, setCallAlertDraftEnabled] = useState<boolean>(true);
  const [savingRingSec, setSavingRingSec] = useState(false);
  const [ecosystemOpen, setEcosystemOpen] = useState(false);
  const [ecosystemPillar, setEcosystemPillar] = useState<1 | 2 | 3 | 4>(1);
  const [openSafetyAlertsCount, setOpenSafetyAlertsCount] = useState(0);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    dataUrl: string;
    fileName?: string;
    partnerName?: string;
    status?: string;
    expiryDate?: string;
  } | null>(null);
  const [qrModalDriver, setQrModalDriver] = useState<DriverQrStickerTarget | null>(null);
  const [togglingLowerPartnerId, setTogglingLowerPartnerId] = useState<string | null>(null);
  const [partnerDocsLoadingId, setPartnerDocsLoadingId] = useState<string | null>(null);
  const [loadedPartnerDocsIds, setLoadedPartnerDocsIds] = useState<Record<string, boolean>>({});
  const [savingAutoVerifyDocs, setSavingAutoVerifyDocs] = useState(false);
  const [verifyingPartnerId, setVerifyingPartnerId] = useState<string | null>(null);
  const [savingStrictVerifyDocs, setSavingStrictVerifyDocs] = useState(false);
  const [savingCharCertToggle, setSavingCharCertToggle] = useState(false);
  const toast = useToast();

  const tokenRef = useRef(token);
  tokenRef.current = token;
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;
  const adminAvailableRidesRef = useRef(adminAvailableRides);
  adminAvailableRidesRef.current = adminAvailableRides;
  const partnersRef = useRef(partners);
  partnersRef.current = partners;
  const selectedFleetIdRef = useRef(selectedFleetId);
  selectedFleetIdRef.current = selectedFleetId;
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const lastCloudFetchAtRef = useRef<number>(0);
  const lastCloudAppsRef = useRef<PartnerApplicationCloud[]>([]);
  const lastCloudTopupsRef = useRef<WalletTopupRequestCloud[]>([]);
  const lastCloudWalletsRef = useRef<WalletBalanceCloud[]>([]);
  const authExchangingRef = useRef<boolean>(false);
  const overviewDebounceRef = useRef<number | null>(null);
  const wsRefreshDebounceRef = useRef<number | null>(null);
  const settingsDirtyRef = useRef<boolean>(false);
  const lastSettingsSaveAtRef = useRef<number>(0);
  const lastSettingsSigRef = useRef<string>('');

  const persistAdminSession = useCallback(
    (nextToken: string, nextUser: User, fbUid?: string | null): User => {
      try {
        sessionStorage.removeItem('pr_admin_manual_logout');
      } catch {
        // ignore storage errors
      }
      const enrichedUser: User =
        fbUid && !nextUser.firebase_uid ? { ...nextUser, firebase_uid: fbUid } : nextUser;
      setRoleToken('admin', nextToken, enrichedUser.id);
      setStoredRoleUser('admin', enrichedUser, enrichedUser.id);
      purgeNonMatchingRoleStorage('admin', enrichedUser.id, fbUid ? [fbUid] : []);
      setToken(nextToken);
      setAdminUser(enrichedUser);
      return enrichedUser;
    },
    []
  );

  const loadAdminStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ setupCompleted: boolean }>('/api/auth/admin/status');
      setSetupCompleted(res.setupCompleted);
      if (!res.setupCompleted) {
        setAuthMode('setup');
      }
    } catch {
      setSetupCompleted(true);
    }
  }, []);

  useEffect(() => {
    if (!token) {
      loadAdminStatus();
    }
  }, [token, loadAdminStatus]);

  const exchangeFirebaseAdminSession = useCallback(
    async (explicitFbUser?: typeof firebaseUser | null, explicitIdToken?: string): Promise<string | null> => {
      const targetUser = explicitFbUser || firebaseUserRef.current;
      if (
        !targetUser ||
        !targetUser.emailVerified ||
        targetUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
      ) {
        return null;
      }
      if (authExchangingRef.current) return null;
      authExchangingRef.current = true;
      try {
        const idToken = explicitIdToken || (await targetUser.getIdToken());
        const res = await apiRequest<{ token: string; user: User }>('/api/auth/google/firebase', {
          method: 'POST',
          body: { idToken, role: 'admin' },
        });
        if (res?.token && res?.user) {
          persistAdminSession(res.token, res.user, targetUser.uid);
          return res.token;
        }
      } catch {
        // Backend offline or unavailable; caller handles fallback gracefully
      } finally {
        authExchangingRef.current = false;
      }
      return null;
    },
    [persistAdminSession]
  );

  // Seamless session recovery on redirect sign-in or page reload when Google Super Admin is already signed in
  useEffect(() => {
    if (redirectError) {
      setLoginError(redirectError);
      clearRedirectState();
    }
  }, [redirectError, clearRedirectState]);

  useEffect(() => {
    if (!authReady) return;
    let manualLogout = false;
    try {
      manualLogout = sessionStorage.getItem('pr_admin_manual_logout') === '1';
    } catch {
      manualLogout = false;
    }

    const candidateUser = redirectAuthUser || firebaseUser;
    if (
      candidateUser &&
      candidateUser.emailVerified &&
      candidateUser.email?.toLowerCase() === 'prorider.pk786@gmail.com' &&
      (!token || token === 'pr_admin_local_token_786') &&
      (!manualLogout || Boolean(redirectAuthUser))
    ) {
      void (async () => {
        const exchanged = await exchangeFirebaseAdminSession(candidateUser);
        if (!exchanged && redirectAuthUser) {
          const fallbackAdmin: User = {
            id: 'admin-super-786',
            firebase_uid: candidateUser.uid,
            full_name: candidateUser.displayName || 'Super Admin',
            email: 'prorider.pk786@gmail.com',
            phone: '03125007782',
            whatsapp: '03125007782',
            city: 'Islamabad',
            role: 'admin',
            phone_verified: 1,
            created_at: new Date().toISOString(),
          };
          persistAdminSession('pr_admin_local_token_786', fallbackAdmin, candidateUser.uid);
        }
        if (redirectAuthUser) {
          clearRedirectState();
        }
      })();
    }
  }, [authReady, redirectAuthUser, firebaseUser, token, exchangeFirebaseAdminSession, persistAdminSession, clearRedirectState]);

  const runAdminApi = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      const currentToken = getRoleToken('admin');
      if (currentToken === 'pr_admin_local_token_786') {
        await exchangeFirebaseAdminSession();
      }
      try {
        return await fn();
      } catch (err: any) {
        const isAuthErr =
          (err instanceof ApiRequestError && err.status === 401) ||
          err?.status === 401 ||
          String(err?.message || '').toLowerCase().includes('invalid or expired session');
        if (isAuthErr) {
          const freshToken = await exchangeFirebaseAdminSession();
          if (freshToken) {
            return await fn();
          }
        }
        throw err;
      }
    },
    [exchangeFirebaseAdminSession]
  );

  const loadAll = useCallback(
    async (opts?: { includeCloud?: boolean; forceCloud?: boolean }) => {
      const activeToken = tokenRef.current;
      if (!activeToken) return;

      if (inFlightLoadRef.current && !opts?.forceCloud) {
        return inFlightLoadRef.current;
      }

      const executeLoad = async () => {
        setIsRefreshing(true);
        try {
          const currentFbUser = firebaseUserRef.current;
          const hasVerifiedCloudAdmin = Boolean(
            currentFbUser?.emailVerified &&
              currentFbUser.email?.toLowerCase() === 'prorider.pk786@gmail.com'
          );
          if (activeToken === 'pr_admin_local_token_786' && hasVerifiedCloudAdmin) {
            const minted = await exchangeFirebaseAdminSession(currentFbUser);
            if (minted) {
              tokenRef.current = minted;
            }
          }

          // Verify Admin session first via /api/auth/me before calling secondary endpoints
          const me = await runAdminApi(() => apiRequest<{ user: User }>('/api/auth/me', { role: 'admin' }));
          if (me?.user) {
            setAdminUser(me.user);
            setStoredRoleUser('admin', me.user, me.user.id);
          }

          // Fetch secondary admin data tolerantly so a slow/failing single tab endpoint never kicks Admin out
          const [ovR, prtR, bksR, fltR, znsR, pkgsR, stgR, finR, tktR, secR, psgR, topupApiR, delR] =
            await Promise.allSettled([
              apiRequest<any>('/api/admin/overview', { role: 'admin' }),
              apiRequest<{ partners: any[] }>('/api/admin/partners', { role: 'admin' }),
              apiRequest<{ bookings: Booking[] }>('/api/admin/bookings', { role: 'admin' }),
              apiRequest<{ fleet: FleetCategory[] }>('/api/admin/fleet', { role: 'admin' }),
              apiRequest<{ zones: ServiceZone[] }>('/api/admin/zones', { role: 'admin' }),
              apiRequest<{ packages: MonthlyPackage[] }>('/api/admin/packages', { role: 'admin' }),
              apiRequest<{ settings: Record<string, string> }>('/api/admin/settings', { role: 'admin' }),
              apiRequest<{ transactions: WalletTransaction[] }>('/api/admin/finance', { role: 'admin' }),
              apiRequest<{ tickets: SupportTicket[] }>('/api/admin/tickets', { role: 'admin' }),
              apiRequest<{ logs: any[] }>('/api/admin/security-logs', { role: 'admin' }),
              apiRequest<{ passengers: PassengerAccount[] }>('/api/admin/passengers', { role: 'admin' }),
              apiRequest<{ topups: any[] }>('/api/admin/wallet-topups', { role: 'admin' }),
              apiRequest<{ requests: any[] }>('/api/admin/account-deletions', { role: 'admin' }),
            ]);

          const ov = ovR.status === 'fulfilled' ? ovR.value : null;
          const prt = prtR.status === 'fulfilled' ? prtR.value : null;
          const bks = bksR.status === 'fulfilled' ? bksR.value : null;
          const flt = fltR.status === 'fulfilled' ? fltR.value : null;
          const zns = znsR.status === 'fulfilled' ? znsR.value : null;
          const pkgs = pkgsR.status === 'fulfilled' ? pkgsR.value : null;
          const stg = stgR.status === 'fulfilled' ? stgR.value : null;
          const fin = finR.status === 'fulfilled' ? finR.value : null;
          const tkt = tktR.status === 'fulfilled' ? tktR.value : null;
          const sec = secR.status === 'fulfilled' ? secR.value : null;
          const psg = psgR.status === 'fulfilled' ? psgR.value : null;
          const topupApiRes = topupApiR.status === 'fulfilled' ? topupApiR.value : { topups: [] };
          const delRes = delR.status === 'fulfilled' ? delR.value : { requests: [] };

          // Quota-safe Firestore sync: only consume cloud cooldown once Super Admin Firebase Auth is actually verified
          const now = Date.now();
          const shouldFetchCloud =
            hasVerifiedCloudAdmin &&
            (Boolean(opts?.forceCloud) ||
              (Boolean(opts?.includeCloud) && now - lastCloudFetchAtRef.current >= 60_000));

          let cloudApps = lastCloudAppsRef.current;
          let cloudTopups = lastCloudTopupsRef.current;
          let cloudWallets = lastCloudWalletsRef.current;
          let cloudRides = adminAvailableRidesRef.current || [];

          if (shouldFetchCloud) {
            lastCloudFetchAtRef.current = now;
            const needRidesFetch = Boolean(opts?.forceCloud) || cloudRides.length === 0;
            const [nextApps, nextRides, nextTopups, nextWallets] = await Promise.all([
              fetchAllPartnerApplicationsForAdmin().catch(() => lastCloudAppsRef.current),
              needRidesFetch
                ? fetchAllAvailableRidesForAdmin().catch(() => cloudRides)
                : Promise.resolve(cloudRides),
              fetchAllWalletTopupsForAdmin().catch(() => lastCloudTopupsRef.current),
              fetchAllWalletsForAdmin().catch(() => lastCloudWalletsRef.current),
            ]);
            if (nextApps.length > 0 || lastCloudAppsRef.current.length === 0) {
              cloudApps = nextApps;
              lastCloudAppsRef.current = nextApps;
            }
            if (nextRides.length > 0 || cloudRides.length === 0) {
              cloudRides = nextRides;
            }
            if (nextTopups.length > 0 || lastCloudTopupsRef.current.length === 0) {
              cloudTopups = nextTopups;
              lastCloudTopupsRef.current = nextTopups;
            }
            if (nextWallets.length > 0 || lastCloudWalletsRef.current.length === 0) {
              cloudWallets = nextWallets;
              lastCloudWalletsRef.current = nextWallets;
            }
          }

          const localShared = readSharedLocalPartners();
          const mergedPartners = applyCloudWalletBalancesToPartners(
            mergePartnerLists(
              Array.isArray(prt?.partners) ? prt.partners : [],
              cloudApps,
              [...localShared, ...(partnersRef.current || [])]
            ),
            cloudWallets
          );
          const pendingPartnersCount = mergedPartners.filter((p) =>
            ['under_review', 'documents_pending'].includes(p.verification_status)
          ).length;

          const cloudBookingsMap = new Map<string, Booking>();
          for (const r of adminAvailableRidesRef.current || []) {
            const mapped = mapAvailableRideToBooking(r);
            if (mapped?.id) cloudBookingsMap.set(mapped.id, mapped);
          }
          for (const r of cloudRides || []) {
            const mapped = mapAvailableRideToBooking(r);
            if (mapped?.id) cloudBookingsMap.set(mapped.id, mapped);
          }
          const cloudBookings = Array.from(cloudBookingsMap.values());
          const localBookings = readAllLocalPassengerBookings();
          const mergedBookings = enrichBookingsWithPartnerDetails(
            mergeAdminBookingLists(
              Array.isArray(bks?.bookings) ? bks.bookings : [],
              cloudBookings,
              localBookings
            ),
            mergedPartners
          );
          const bkMetrics = computeAdminBookingMetrics(mergedBookings);

          const safeOv: any = ov || {};
          setOverview((ovPrev: any) =>
            safeOv.kpis
              ? {
                  ...safeOv,
                  kpis: {
                    ...safeOv.kpis,
                    totalPartners: Math.max(Number(safeOv.kpis.totalPartners || 0), mergedPartners.length),
                    pendingPartners: Math.max(Number(safeOv.kpis.pendingPartners || 0), pendingPartnersCount),
                    activeBookings: Math.max(Number(safeOv.kpis.activeBookings || 0), bkMetrics.activeBookings),
                    completedBookings: Math.max(Number(safeOv.kpis.completedBookings || 0), bkMetrics.completedBookings),
                    pendingMonthlyAppsCount: Math.max(
                      Number(safeOv.kpis.pendingMonthlyAppsCount || 0),
                      bkMetrics.pendingMonthlyAppsCount
                    ),
                    gmvPkr: Math.max(Number(safeOv.kpis.gmvPkr || 0), bkMetrics.gmvPkr),
                    commissionPkr: Math.max(Number(safeOv.kpis.commissionPkr || 0), bkMetrics.commissionPkr),
                  },
                  mapBookings: bkMetrics.mapBookings.length > 0 ? bkMetrics.mapBookings : safeOv.mapBookings || [],
                }
              : ovPrev || {
                  kpis: {
                    totalPassengers: Array.isArray(psg?.passengers) ? psg.passengers.length : 0,
                    totalPartners: mergedPartners.length,
                    pendingPartners: pendingPartnersCount,
                    activeBookings: bkMetrics.activeBookings,
                    completedBookings: bkMetrics.completedBookings,
                    pendingMonthlyAppsCount: bkMetrics.pendingMonthlyAppsCount,
                    gmvPkr: bkMetrics.gmvPkr,
                    commissionPkr: bkMetrics.commissionPkr,
                  },
                  onlinePartners: Array.isArray(safeOv.onlinePartners) ? safeOv.onlinePartners : [],
                  mapBookings: bkMetrics.mapBookings,
                }
          );
          if (prt || cloudApps.length > 0 || localShared.length > 0) {
            setPartners(mergedPartners);
          }
          setWalletTopups(mergeWalletTopups(Array.isArray(topupApiRes?.topups) ? topupApiRes.topups : [], cloudTopups));
          setBookings((prev) =>
            enrichBookingsWithPartnerDetails(mergeAdminBookingLists(prev, mergedBookings, []), mergedPartners)
          );
          if (flt?.fleet) setFleet(Array.isArray(flt.fleet) ? flt.fleet : []);
          if (zns?.zones) setZones(Array.isArray(zns.zones) ? zns.zones : []);
          if (pkgs?.packages) setPackages(Array.isArray(pkgs.packages) ? pkgs.packages : []);
          if (stg?.settings) {
            const loadedSettings = stg.settings;
            let sig = '';
            try {
              sig = JSON.stringify(loadedSettings);
            } catch {
              sig = String(Date.now());
            }
            if (
              !settingsDirtyRef.current &&
              Date.now() - lastSettingsSaveAtRef.current > 18000 &&
              sig !== lastSettingsSigRef.current
            ) {
              lastSettingsSigRef.current = sig;
              setSettings(loadedSettings);
              const parsedEnabled = loadedSettings.driver_call_alert_enabled !== '0';
              setCallAlertDraftEnabled(parsedEnabled);
              const parsedRing = Number(loadedSettings.driver_ring_duration_sec || '10');
              if ([5, 10, 15, 20].includes(parsedRing)) {
                setRingDraftSec(parsedRing);
              }
            }
          }
          if (fin?.transactions) setTransactions(Array.isArray(fin.transactions) ? fin.transactions : []);
          if (tkt?.tickets) setTickets(Array.isArray(tkt.tickets) ? tkt.tickets : []);
          if (delRes?.requests) setDeletionRequests(Array.isArray(delRes.requests) ? delRes.requests : []);
          if (sec?.logs) setSecurityLogs(Array.isArray(sec.logs) ? sec.logs : []);
          if (psg?.passengers) setPassengers(Array.isArray(psg.passengers) ? psg.passengers : []);

          if (flt?.fleet?.length && !selectedFleetIdRef.current) {
            setSelectedFleetId(flt.fleet[0].id);
            setFareForm(flt.fleet[0]);
          }
        } catch (err) {
          const isTrueAuthFailure =
            err instanceof ApiRequestError && (err.status === 401 || err.status === 403);

          // Only log out when server explicitly rejects credentials (401/403), never on timeouts/5xx/offline
          if (isTrueAuthFailure && activeToken !== 'pr_admin_local_token_786') {
            setRoleToken('admin', null);
            setStoredRoleUser('admin', null);
            setToken(null);
            setAdminUser(null);
            return;
          }

          if (isBackendOfflineError(err) || activeToken === 'pr_admin_local_token_786') {
            const superAdminUser: User = {
              id: 'admin-super-786',
              full_name: 'Super Admin',
              email: 'prorider.pk786@gmail.com',
              phone: '03125007782',
              whatsapp: '03125007782',
              city: 'Islamabad',
              role: 'admin',
              phone_verified: 1,
              created_at: new Date().toISOString(),
            };
            setAdminUser((prev) => prev || superAdminUser);

            const offlineFbUser = firebaseUserRef.current;
            const offlineCloudReady = Boolean(
              offlineFbUser?.emailVerified &&
                offlineFbUser.email?.toLowerCase() === 'prorider.pk786@gmail.com'
            );
            const now = Date.now();
            const shouldFetchOfflineCloud =
              offlineCloudReady &&
              (Boolean(opts?.forceCloud) ||
                (Boolean(opts?.includeCloud) && now - lastCloudFetchAtRef.current >= 60_000));

            let cloudApps = lastCloudAppsRef.current;
            let cloudTopups = lastCloudTopupsRef.current;
            let cloudWallets = lastCloudWalletsRef.current;
            let cloudRides = adminAvailableRidesRef.current || [];

            if (shouldFetchOfflineCloud) {
              lastCloudFetchAtRef.current = now;
              const needRidesFetch = Boolean(opts?.forceCloud) || cloudRides.length === 0;
              const [nextApps, nextRides, nextTopups, nextWallets] = await Promise.all([
                fetchAllPartnerApplicationsForAdmin().catch(() => lastCloudAppsRef.current),
                needRidesFetch
                  ? fetchAllAvailableRidesForAdmin().catch(() => cloudRides)
                  : Promise.resolve(cloudRides),
                fetchAllWalletTopupsForAdmin().catch(() => lastCloudTopupsRef.current),
                fetchAllWalletsForAdmin().catch(() => lastCloudWalletsRef.current),
              ]);
              if (nextApps.length > 0 || lastCloudAppsRef.current.length === 0) {
                cloudApps = nextApps;
                lastCloudAppsRef.current = nextApps;
              }
              if (nextRides.length > 0 || cloudRides.length === 0) {
                cloudRides = nextRides;
              }
              if (nextTopups.length > 0 || lastCloudTopupsRef.current.length === 0) {
                cloudTopups = nextTopups;
                lastCloudTopupsRef.current = nextTopups;
              }
              if (nextWallets.length > 0 || lastCloudWalletsRef.current.length === 0) {
                cloudWallets = nextWallets;
                lastCloudWalletsRef.current = nextWallets;
              }
            }

            const localShared = readSharedLocalPartners();
            const mergedPartners = applyCloudWalletBalancesToPartners(
              mergePartnerLists([], cloudApps, [...localShared, ...(partnersRef.current || [])]),
              cloudWallets
            );
            setPartners(mergedPartners);
            setWalletTopups(mergeWalletTopups([], cloudTopups));
            const pendingPartnersCount = mergedPartners.filter((p) =>
              ['under_review', 'documents_pending'].includes(p.verification_status)
            ).length;

            const cloudBookings = [...(adminAvailableRidesRef.current || []), ...(cloudRides || [])].map(
              mapAvailableRideToBooking
            );
            const localBookings = readAllLocalPassengerBookings();
            setBookings((prev) => {
              const mergedBookings = enrichBookingsWithPartnerDetails(
                mergeAdminBookingLists(prev, cloudBookings, localBookings),
                mergedPartners
              );
              const bkMetrics = computeAdminBookingMetrics(mergedBookings);
              setOverview((ovPrev: any) => ({
                kpis: {
                  totalPassengers: ovPrev?.kpis?.totalPassengers ?? 1,
                  totalPartners: mergedPartners.length,
                  pendingPartners: pendingPartnersCount,
                  activeBookings: bkMetrics.activeBookings,
                  completedBookings: bkMetrics.completedBookings,
                  pendingMonthlyAppsCount: bkMetrics.pendingMonthlyAppsCount,
                  gmvPkr: bkMetrics.gmvPkr,
                  commissionPkr: bkMetrics.commissionPkr,
                },
                onlinePartners: ovPrev?.onlinePartners ?? [],
                mapBookings: bkMetrics.mapBookings,
              }));
              return mergedBookings;
            });
          }
        } finally {
          setIsRefreshing(false);
          inFlightLoadRef.current = null;
        }
      };

      const promise = executeLoad();
      inFlightLoadRef.current = promise;
      return promise;
    },
    [
      exchangeFirebaseAdminSession,
      runAdminApi,
      fetchAllAvailableRidesForAdmin,
      fetchAllPartnerApplicationsForAdmin,
      fetchAllWalletTopupsForAdmin,
      fetchAllWalletsForAdmin,
    ]
  );

  useEffect(() => {
    if (token) {
      void loadAll({ includeCloud: true });
    }
  }, [token, loadAll]);

  // Trigger an immediate cloud fetch as soon as verified Super Admin Firebase Auth finishes initializing
  useEffect(() => {
    if (
      authReady &&
      token &&
      firebaseUser?.emailVerified &&
      firebaseUser.email?.toLowerCase() === 'prorider.pk786@gmail.com'
    ) {
      void loadAll({ includeCloud: true, forceCloud: true });
    }
  }, [authReady, token, firebaseUser?.uid, firebaseUser?.emailVerified, firebaseUser?.email, loadAll]);

  // Trigger a calm cloud sync when opening Partners or Finance tab if cooldown (>60s) elapsed
  useEffect(() => {
    if (!token) return;
    if ((tab === 'partners' || tab === 'finance') && Date.now() - lastCloudFetchAtRef.current >= 60_000) {
      void loadAll({ includeCloud: true });
    }
  }, [token, tab, loadAll]);

  // Real-time Firestore listener sync for Admin Bookings, Monthly Driver Applications & Dashboard KPIs (zero getDocs)
  useEffect(() => {
    if (
      !token ||
      !firebaseUser?.emailVerified ||
      firebaseUser.email?.toLowerCase() !== 'prorider.pk786@gmail.com'
    ) {
      return;
    }
    const cloudMapped = (adminAvailableRides || []).map(mapAvailableRideToBooking);
    const localBookings = readAllLocalPassengerBookings();
    const currentPartners = partnersRef.current;
    setBookings((prev) => {
      const merged = enrichBookingsWithPartnerDetails(
        mergeAdminBookingLists(prev, cloudMapped, localBookings),
        currentPartners
      );
      const bkMetrics = computeAdminBookingMetrics(merged);
      setOverview((ovPrev: any) => ({
        kpis: {
          totalPassengers: ovPrev?.kpis?.totalPassengers ?? 1,
          totalPartners: Math.max(Number(ovPrev?.kpis?.totalPartners || 0), currentPartners.length),
          pendingPartners: ovPrev?.kpis?.pendingPartners ?? 0,
          activeBookings: bkMetrics.activeBookings,
          completedBookings: bkMetrics.completedBookings,
          pendingMonthlyAppsCount: bkMetrics.pendingMonthlyAppsCount,
          gmvPkr: Math.max(Number(ovPrev?.kpis?.gmvPkr || 0), bkMetrics.gmvPkr),
          commissionPkr: Math.max(Number(ovPrev?.kpis?.commissionPkr || 0), bkMetrics.commissionPkr),
        },
        onlinePartners: ovPrev?.onlinePartners ?? [],
        mapBookings: bkMetrics.mapBookings,
      }));
      return merged;
    });
  }, [token, firebaseUser?.uid, firebaseUser?.emailVerified, firebaseUser?.email, adminAvailableRides]);

  // Calm backend-only background polling (30s, visible tabs only, zero Firestore reads)
  useEffect(() => {
    if (!token || !['partners', 'finance', 'dashboard', 'bookings'].includes(tab)) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadAll({ includeCloud: false });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [token, tab, loadAll]);

  useEffect(() => {
    if (token && adminUser && currentPath === '/admin/login' && onNavigate) {
      onNavigate('/admin');
    }
  }, [token, adminUser, currentPath, onNavigate]);

  const loadSafetyBadgeCount = useCallback(async () => {
    if (!token) return;
    try {
      const res = await runAdminApi(() =>
        apiRequest<{ safetyEvents?: Array<{ status: string }> }>('/api/admin/ecosystem-overview', {
          role: 'admin',
        })
      );
      const count = Array.isArray(res?.safetyEvents)
        ? res.safetyEvents.filter((ev) => ev.status === 'open').length
        : 0;
      setOpenSafetyAlertsCount(count);
    } catch {
      // silent fallback
    }
  }, [token, runAdminApi]);

  useEffect(() => {
    if (token) {
      void loadSafetyBadgeCount();
    }
  }, [token, loadSafetyBadgeCount]);

  useEffect(() => {
    return () => {
      if (overviewDebounceRef.current) window.clearTimeout(overviewDebounceRef.current);
      if (wsRefreshDebounceRef.current) window.clearTimeout(wsRefreshDebounceRef.current);
    };
  }, []);

  useRoleWebSocket('admin', token, (event, data) => {
    if (event === 'config:updated') {
      window.dispatchEvent(new Event('pr:refresh-config'));
      return;
    }
    if (event === 'safety:alert') {
      void loadSafetyBadgeCount();
      toast.warning(
        (typeof data?.summary === 'string' && data.summary) ||
          tr(lang, 'Live Safety Shield Alert received!', 'لائیو سیفٹی شیلڈ الرٹ موصول ہوا ہے!')
      );
      return;
    }
    if (event === 'safety:resolved') {
      void loadSafetyBadgeCount();
      return;
    }
    if (event === 'partner:location') {
      if (overviewDebounceRef.current) return;
      overviewDebounceRef.current = window.setTimeout(() => {
        overviewDebounceRef.current = null;
        void apiRequest<any>('/api/admin/overview', { role: 'admin' })
          .then((ov) => {
            if (ov?.onlinePartners) {
              setOverview((prev: any) =>
                prev ? { ...prev, onlinePartners: ov.onlinePartners } : ov
              );
            }
          })
          .catch(() => {});
      }, 5000);
      return;
    }
    if (
      [
        'booking:created',
        'booking:updated',
        'booking:application',
        'partner:document_uploaded',
        'wallet:topup_requested',
        'support:new',
        'deletion:new',
      ].includes(event)
    ) {
      if (wsRefreshDebounceRef.current) window.clearTimeout(wsRefreshDebounceRef.current);
      wsRefreshDebounceRef.current = window.setTimeout(() => {
        wsRefreshDebounceRef.current = null;
        void loadAll({ includeCloud: false });
      }, 800);
    }
  });

  const completeAdminRedirect = (nextToken: string, nextUser: User) => {
    persistAdminSession(nextToken, nextUser, nextUser.firebase_uid || firebaseUserRef.current?.uid || null);
    if (onNavigate) {
      onNavigate('/admin');
    } else if (window.location.pathname !== '/admin') {
      window.history.replaceState({}, '', '/admin');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/admin/login', {
        method: 'POST',
        body: { email, password },
      });
      completeAdminRedirect(res.token, res.user);
    } catch (err: any) {
      if (isBackendOfflineError(err) && email.toLowerCase().trim() === 'prorider.pk786@gmail.com') {
        const localAdmin: User = {
          id: 'admin-super-786',
          full_name: 'Super Admin',
          email: 'prorider.pk786@gmail.com',
          phone: '03125007782',
          whatsapp: '03125007782',
          city: 'Islamabad',
          role: 'admin',
          phone_verified: 1,
          created_at: new Date().toISOString(),
        };
        completeAdminRedirect('pr_admin_local_token_786', localAdmin);
        return;
      }
      setLoginError(err.message || 'Admin authorization denied');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSetupVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ challengeId: string; challengeToken: string }>(
        '/api/auth/admin/setup/verify-identity',
        {
          method: 'POST',
          body: { email: setupEmail, officialPhone: setupPhone },
        }
      );
      setSetupChallenge(res);
    } catch (err: any) {
      setLoginError(err.message || 'Identity verification failed');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSetupComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupChallenge) return;
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ token: string; user: User; backupRecoveryKey: string }>(
        '/api/auth/admin/setup/complete',
        {
          method: 'POST',
          body: {
            email: setupEmail,
            challengeId: setupChallenge.challengeId,
            challengeToken: setupChallenge.challengeToken,
            password: setupPassword,
            confirmPassword: setupConfirm,
            recoveryPhrase: setupPhrase,
          },
        }
      );
      setIssuedBackupKey(res.backupRecoveryKey);
      setPendingSession({ token: res.token, user: res.user });
      setBackupSavedAck(false);
    } catch (err: any) {
      setLoginError(err.message || 'Unable to complete Super Admin setup');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleRecoveryVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{
        challengeId: string;
        challengeToken: string;
        recoveredViaBackupKey?: boolean;
      }>('/api/auth/admin/recovery/verify', {
        method: 'POST',
        body: {
          email: recEmail,
          officialPhone: recPhone,
          method: recMethod,
          secret: recSecret,
        },
      });
      setRecChallenge(res);
      if (res.recoveredViaBackupKey) {
        setRecRotateKey(true);
      }
    } catch (err: any) {
      setLoginError(err.message || 'Recovery verification failed');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recChallenge) return;
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await apiRequest<{ token: string; user: User; newBackupRecoveryKey?: string | null }>(
        '/api/auth/admin/recovery/reset',
        {
          method: 'POST',
          body: {
            email: recEmail,
            challengeId: recChallenge.challengeId,
            challengeToken: recChallenge.challengeToken,
            newPassword: recNewPass,
            confirmPassword: recConfirmPass,
            rotateBackupKey: recRotateKey,
          },
        }
      );
      if (res.newBackupRecoveryKey) {
        setIssuedBackupKey(res.newBackupRecoveryKey);
        setPendingSession({ token: res.token, user: res.user });
        setBackupSavedAck(false);
      } else {
        completeAdminRedirect(res.token, res.user);
      }
    } catch (err: any) {
      setLoginError(err.message || 'Password recovery failed');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = () => {
    try {
      sessionStorage.setItem('pr_admin_manual_logout', '1');
    } catch {
      // ignore storage errors
    }
    setRoleToken('admin', null);
    setStoredRoleUser('admin', null);
    setToken(null);
    setAdminUser(null);
    setIssuedBackupKey(null);
    setPendingSession(null);
    void signOutFirebase().catch(() => {});
  };

  const passwordRules = (pw: string) => [
    { ok: pw.length >= 10, label: tr(lang, '10+ characters', 'کم از کم 10 حروف') },
    { ok: /[A-Z]/.test(pw), label: tr(lang, 'Uppercase (A-Z)', 'بڑا حرف (A-Z)') },
    { ok: /[a-z]/.test(pw), label: tr(lang, 'Lowercase (a-z)', 'چھوٹا حرف (a-z)') },
    { ok: /[0-9]/.test(pw), label: tr(lang, 'Number (0-9)', 'ہندسا (0-9)') },
    { ok: /[^A-Za-z0-9]/.test(pw), label: tr(lang, 'Special symbol (!@#$)', 'خصوصی علامت (!@#$)') },
  ];

  if (token && !adminUser) {
    return (
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="min-h-screen bg-ds-obsidian text-white flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-3xl bg-ds-obsidian-soft border border-zinc-800 p-7 text-center space-y-4 shadow-2xl">
          <div className="flex justify-center">
            <BrandLogo dark compact lang={lang} />
          </div>
          <RefreshCw className="w-7 h-7 text-ds-gold animate-spin mx-auto" />
          <p className="text-sm font-semibold text-zinc-200">
            {tr(lang, 'Restoring Admin Dashboard...', 'ایڈمن پینل بحال ہو رہا ہے...')}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="text-xs font-semibold text-zinc-400 hover:text-white underline"
          >
            {tr(lang, 'Switch Admin Account', 'دوسرے ایڈمن اکاؤنٹ سے سائن ان کریں')}
          </button>
        </div>
      </div>
    );
  }

  if (!token || !adminUser) {
    return (
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="min-h-screen bg-ds-obsidian text-white flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-3xl bg-ds-obsidian-soft border border-zinc-800 p-6 sm:p-8 space-y-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <BrandLogo dark compact lang={lang} />
            <div className="flex items-center gap-1.5">
              {onChangeLang && <LanguageToggle lang={lang} onChange={onChangeLang} dark />}
              <span className="inline-flex items-center gap-1.5 text-ds-micro font-bold uppercase tracking-widest text-ds-gold">
                <Lock className="w-3.5 h-3.5" />
                {tr(lang, 'Private Admin', 'پرائیویٹ ایڈمن')}
              </span>
            </div>
          </div>

          {/* One-time Emergency Backup Recovery Key Confirmation Screen */}
          {issuedBackupKey && pendingSession ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-emerald-950/50 border border-emerald-700/60 p-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  {tr(lang, 'Super Admin Credentials Secured', 'سپرایڈمن اسناد محفوظ ہو گئیں')}
                </p>
                <p className="text-xs text-zinc-200 leading-relaxed">
                  {tr(
                    lang,
                    'Save your one-time Emergency Backup Recovery Key offline right now. For your security, it will never be shown again.',
                    'اپنی ون ٹائم ایمرجنسی بیک اپ ریکوری کی ابھی آف لائن محفوظ کر لیں۔ سیکیورٹی کی خاطر یہ دوبارہ نہیں دکھائی جائے گی۔'
                  )}
                </p>
              </div>
              <div className="rounded-xl bg-zinc-900 border border-ds-gold/50 p-4 flex items-center justify-between gap-3">
                <code className="font-mono text-sm sm:text-base font-bold text-ds-gold-bright tracking-wider break-all">
                  {issuedBackupKey}
                </code>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(issuedBackupKey)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {tr(lang, 'Copy', 'کاپی')}
                </button>
              </div>
              <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupSavedAck}
                  onChange={(e) => setBackupSavedAck(e.target.checked)}
                  className="mt-0.5 accent-[#D4A017]"
                />
                <span>
                  {tr(
                    lang,
                    'I have copied and stored this Emergency Backup Recovery Key safely.',
                    'میں نے یہ ایمرجنسی بیک اپ ریکوری کی کاپی کر کے محفوظ جگہ رکھ لی ہے۔'
                  )}
                </span>
              </label>
              <button
                type="button"
                disabled={!backupSavedAck}
                onClick={() => {
                  const sess = pendingSession;
                  setIssuedBackupKey(null);
                  setPendingSession(null);
                  completeAdminRedirect(sess.token, sess.user);
                }}
                className="w-full py-3 rounded-xl bg-ds-gold disabled:opacity-40 text-ds-text text-sm font-bold hover:bg-ds-gold-soft"
              >
                {tr(lang, 'Continue to Admin Dashboard', 'ایڈمن ڈیش بورڈ پر جائیں')}
              </button>
            </div>
          ) : (
            <>
              {/* Mode Switcher */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-zinc-900 p-1 border border-zinc-800 text-ds-micro font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setLoginError(null);
                  }}
                  className={`py-2 rounded-lg transition-colors ${
                    authMode === 'login' ? 'bg-ds-gold text-ds-text font-bold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tr(lang, 'Sign In', 'سائن ان')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('setup');
                    setLoginError(null);
                  }}
                  className={`py-2 rounded-lg transition-colors ${
                    authMode === 'setup' ? 'bg-ds-gold text-ds-text font-bold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tr(lang, 'Account Setup', 'اکاؤنٹ سیٹ اپ')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('recovery');
                    setLoginError(null);
                  }}
                  className={`py-2 rounded-lg transition-colors ${
                    authMode === 'recovery' ? 'bg-ds-gold text-ds-text font-bold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tr(lang, 'Forgot Password', 'پاس ورڈ بھول گئے')}
                </button>
              </div>

              {loginError && (
                <div className="rounded-xl bg-red-950/60 border border-red-800 px-3.5 py-2.5 text-xs text-red-200">
                  {loginError}
                </div>
              )}

              {/* MODE 1: SUPER ADMIN SIGN IN */}
              {authMode === 'login' && (
                <div className="space-y-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold">{tr(lang, 'Super Admin Sign In', 'سپر ایڈمن سائن ان')}</h1>
                    <p className="text-xs text-zinc-400 mt-1">
                      {tr(
                        lang,
                        'Authorized Super Admin access is verified exclusively on the backend server.',
                        'مجاز سپر ایڈمن رسائی کی تصدیق صرف بیک اینڈ سرور پر کی جاتی ہے۔'
                      )}
                    </p>
                  </div>

                  {setupCompleted === false && (
                    <div className="rounded-xl bg-amber-950/50 border border-amber-700/70 p-3.5 text-xs text-amber-200 space-y-2">
                      <p className="font-semibold">
                        {tr(lang, 'Protected First-Time Password Setup Required', 'پہلی بار محفوظ پاس ورڈ سیٹ اپ ضروری ہے')}
                      </p>
                      <p className="text-amber-200/80">
                        {tr(
                          lang,
                          'No password is set by default. Complete the protected setup process to create your own Super Admin password.',
                          'پہلے سے کوئی پاس ورڈ سیٹ نہیں ہے۔ اپنا سپر ایڈمن پاس ورڈ بنانے کے لیے سیٹ اپ مکمل کریں۔'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('setup');
                          setLoginError(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-ds-gold text-ds-text font-bold text-xs"
                      >
                        {tr(lang, 'Start Account Setup', 'اکاؤنٹ سیٹ اپ شروع کریں')}
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-300 mb-1">
                        {tr(lang, 'Authorized Super Admin Email', 'مجاز سپر ایڈمن ای میل')}
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={tr(lang, 'Enter authorized Super Admin email', 'مجاز سپر ایڈمن ای میل درج کریں')}
                        className="w-full px-3.5 py-3 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-zinc-300">{tr(lang, 'Password', 'پاس ورڈ')}</label>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('recovery');
                            setLoginError(null);
                          }}
                          className="text-ds-micro font-semibold text-ds-gold hover:underline"
                        >
                          {tr(lang, 'Forgot Password?', 'پاس ورڈ بھول گئے؟')}
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={tr(lang, 'Enter your private Super Admin password', 'اپنا نجی سپر ایڈمن پاس ورڈ درج کریں')}
                          className="w-full px-3.5 py-3 pr-11 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                          aria-label={showPassword ? tr(lang, 'Hide password', 'پاس ورڈ چھپائیں') : tr(lang, 'Show password', 'پاس ورڈ دکھائیں')}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={loginBusy}
                      className="w-full py-3 rounded-xl bg-ds-gold text-ds-text text-sm font-bold hover:bg-ds-gold-soft min-h-ds-touch"
                    >
                      {loginBusy ? tr(lang, 'Authorizing...', 'تصدیق ہو رہی ہے...') : tr(lang, 'Authorize Super Admin', 'سپر ایڈمن سائن ان کریں')}
                    </button>
                  </form>

                  <div className="relative py-1">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-zinc-800" />
                    </div>
                    <div className="relative flex justify-center text-ds-2xs uppercase">
                      <span className="bg-ds-obsidian-soft px-2 text-zinc-500">
                        {tr(lang, 'Or Cloud Live Sign In', 'یا گوگل کلاؤڈ لاگ اِن')}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={loginBusy}
                    onClick={async () => {
                      setLoginBusy(true);
                      setLoginError(null);
                      try {
                        try {
                          sessionStorage.removeItem('pr_admin_manual_logout');
                        } catch {
                          // ignore
                        }
                        const res = await signInAdminWithGooglePopup();
                        const signedEmail = res.user.email?.toLowerCase() || '';
                        if (signedEmail !== 'prorider.pk786@gmail.com') {
                          setLoginError(
                            tr(
                              lang,
                              `Unauthorized email (${signedEmail}). Sign in with prorider.pk786@gmail.com.`,
                              `غیر مجاز ای میل (${signedEmail})۔ صرف prorider.pk786@gmail.com سے لاگ اِن کریں۔`
                            )
                          );
                          return;
                        }
                        const exchanged = await exchangeFirebaseAdminSession(res.user, res.idToken);
                        if (exchanged) {
                          if (onNavigate) {
                            onNavigate('/admin');
                          } else if (window.location.pathname !== '/admin') {
                            window.history.replaceState({}, '', '/admin');
                          }
                          return;
                        }
                        const cloudAdmin: User = {
                          id: 'admin-super-786',
                          firebase_uid: res.user.uid,
                          full_name: res.user.displayName || 'Super Admin',
                          email: 'prorider.pk786@gmail.com',
                          phone: '03125007782',
                          whatsapp: '03125007782',
                          city: 'Islamabad',
                          role: 'admin',
                          phone_verified: 1,
                          created_at: new Date().toISOString(),
                        };
                        completeAdminRedirect('pr_admin_local_token_786', cloudAdmin);
                      } catch (err: any) {
                        setLoginError(err?.message || tr(lang, 'Google sign-in failed.', 'گوگل سائن ان مکمل نہ ہو سکا۔'));
                      } finally {
                        setLoginBusy(false);
                      }
                    }}
                    className="w-full py-3 rounded-xl border border-ds-gold/50 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-2 min-h-ds-touch"
                  >
                    <ShieldCheck className="w-4 h-4 text-ds-gold-bright" />
                    {tr(lang, 'Sign In with Google (prorider.pk786@gmail.com)', 'Google سے سائن ان کریں (prorider.pk786@gmail.com)')}
                  </button>
                </div>
              )}

              {/* MODE 2: PROTECTED SUPER ADMIN ACCOUNT SETUP */}
              {authMode === 'setup' && (
                <div className="space-y-4">
                  <div>
                    <h1 className="font-display text-xl sm:text-2xl font-bold">
                      {tr(lang, 'Protected Super Admin Setup', 'محفوظ سپر ایڈمن سیٹ اپ')}
                    </h1>
                    <p className="text-xs text-zinc-400 mt-1">
                      {tr(
                        lang,
                        'Verify your authorized Super Admin identity with the backend to create your private password and recovery credentials.',
                        'اپنا نجی پاس ورڈ اور ریکوری اسناد بنانے کے لیے سرور پر اپنی مجاز سپر ایڈمن شناخت کی تصدیق کریں۔'
                      )}
                    </p>
                  </div>

                  {setupCompleted === true && (
                    <div className="rounded-xl bg-zinc-900 border border-zinc-700 p-4 text-xs text-zinc-300 space-y-2">
                      <p className="font-semibold text-white">
                        {tr(lang, 'Account Setup Already Completed', 'اکاؤنٹ سیٹ اپ پہلے ہی مکمل ہے')}
                      </p>
                      <p>
                        {tr(
                          lang,
                          'The Super Admin account already has a private password configured. Please sign in or use Forgot Password to securely reset it.',
                          'سپر ایڈمن اکاؤنٹ پر نجی پاس ورڈ پہلے سے سیٹ ہے۔ براہِ کرم سائن ان کریں یا پاس ورڈ تبدیل کرنے کے لیے ریکوری استعمال کریں۔'
                        )}
                      </p>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setAuthMode('login')}
                          className="px-3 py-1.5 rounded-lg bg-ds-gold text-ds-text font-bold"
                        >
                          {tr(lang, 'Go to Sign In', 'سائن ان پر جائیں')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAuthMode('recovery')}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 text-white font-semibold"
                        >
                          {tr(lang, 'Forgot Password', 'پاس ورڈ بھول گئے')}
                        </button>
                      </div>
                    </div>
                  )}

                  {setupCompleted !== true && !setupChallenge && (
                    <form onSubmit={handleSetupVerify} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Authorized Super Admin Email', 'مجاز سپر ایڈمن ای میل')}
                        </label>
                        <input
                          type="email"
                          required
                          value={setupEmail}
                          onChange={(e) => setSetupEmail(e.target.value)}
                          placeholder={tr(lang, 'Enter authorized Super Admin email', 'مجاز سپر ایڈمن ای میل درج کریں')}
                          className="w-full px-3.5 py-3 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Registered Official Support Mobile / WhatsApp', 'رجسٹرڈ آفیشل سپورٹ موبائل / واٹس ایپ')}
                        </label>
                        <input
                          type="tel"
                          required
                          value={setupPhone}
                          onChange={(e) => setSetupPhone(e.target.value)}
                          placeholder={tr(lang, 'Enter registered official mobile number', 'رجسٹرڈ آفیشل موبائل نمبر درج کریں')}
                          className="w-full px-3.5 py-3 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loginBusy}
                        className="w-full py-3 rounded-xl bg-ds-gold text-ds-text text-sm font-bold hover:bg-ds-gold-soft min-h-ds-touch"
                      >
                        {loginBusy ? tr(lang, 'Verifying with Server...', 'سرور سے تصدیق ہو رہی ہے...') : tr(lang, 'Verify Authorized Identity', 'مجاز شناخت کی تصدیق کریں')}
                      </button>
                    </form>
                  )}

                  {setupCompleted !== true && setupChallenge && (
                    <form onSubmit={handleSetupComplete} className="space-y-3.5">
                      <div className="rounded-xl bg-emerald-950/40 border border-emerald-800 px-3 py-2 text-ds-micro text-emerald-300">
                        {tr(
                          lang,
                          'Identity verified. Create your strong private password & personal recovery passphrase.',
                          'شناخت کی تصدیق ہو گئی۔ اب اپنا مضبوط نجی پاس ورڈ اور ذاتی ریکوری جملہ بنائیں۔'
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Create Strong Password', 'مضبوط پاس ورڈ بنائیں')}
                        </label>
                        <input
                          type="password"
                          required
                          value={setupPassword}
                          onChange={(e) => setSetupPassword(e.target.value)}
                          placeholder={tr(lang, 'Min 10 chars, upper, lower, number, symbol', 'کم از کم 10 حروف، بڑا/چھوٹا حرف، ہندسا اور علامت')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                        <div className="grid grid-cols-2 gap-1 mt-2 text-ds-2xs">
                          {passwordRules(setupPassword).map((r) => (
                            <span key={r.label} className={r.ok ? 'text-emerald-400' : 'text-zinc-500'}>
                              {r.ok ? '✓ ' : '○ '}
                              {r.label}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Confirm Password', 'پاس ورڈ کی تصدیق کریں')}
                        </label>
                        <input
                          type="password"
                          required
                          value={setupConfirm}
                          onChange={(e) => setSetupConfirm(e.target.value)}
                          placeholder={tr(lang, 'Re-enter your new password', 'اپنا نیا پاس ورڈ دوبارہ لکھیں')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(
                            lang,
                            'Personal Recovery Passphrase (8+ chars, for Forgot Password)',
                            'ذاتی ریکوری پاس فریز (کم از کم 8 حروف، پاس ورڈ ریکوری کے لیے)'
                          )}
                        </label>
                        <input
                          type="password"
                          required
                          value={setupPhrase}
                          onChange={(e) => setSetupPhrase(e.target.value)}
                          placeholder={tr(lang, 'Create a secret passphrase you remember', 'کوئی خفیہ جملہ لکھیں جو آپ کو یاد رہے')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSetupChallenge(null)}
                          className="px-4 py-3 rounded-xl border border-zinc-700 text-xs font-semibold text-zinc-300"
                        >
                          {tr(lang, 'Back', 'واپس')}
                        </button>
                        <button
                          type="submit"
                          disabled={loginBusy}
                          className="flex-1 py-3 rounded-xl bg-ds-gold text-ds-text text-sm font-bold hover:bg-ds-gold-soft"
                        >
                          {loginBusy
                            ? tr(lang, 'Securing Account...', 'اکاؤنٹ محفوظ ہو رہا ہے...')
                            : tr(lang, 'Create Password & Activate Admin', 'پاس ورڈ بنائیں اور ایڈمن فعال کریں')}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* MODE 3: FORGOT PASSWORD & SECURE RECOVERY */}
              {authMode === 'recovery' && (
                <div className="space-y-4">
                  <div>
                    <h1 className="font-display text-xl sm:text-2xl font-bold">
                      {tr(lang, 'Secure Password Recovery', 'محفوظ پاس ورڈ ریکوری')}
                    </h1>
                    <p className="text-xs text-zinc-400 mt-1">
                      {tr(
                        lang,
                        'Reset Super Admin password using backend verification and your personal Recovery Passphrase or Backup Recovery Key.',
                        'سرور کی تصدیق اور ذاتی ریکوری جملے یا بیک اپ ریکوری کی کے ذریعے سپر ایڈمن پاس ورڈ ری سیٹ کریں۔'
                      )}
                    </p>
                  </div>

                  {!recChallenge ? (
                    <form onSubmit={handleRecoveryVerify} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Authorized Super Admin Email', 'مجاز سپر ایڈمن ای میل')}
                        </label>
                        <input
                          type="email"
                          required
                          value={recEmail}
                          onChange={(e) => setRecEmail(e.target.value)}
                          placeholder={tr(lang, 'Enter authorized Super Admin email', 'مجاز سپر ایڈمن ای میل درج کریں')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Registered Official Mobile Number', 'رجسٹرڈ آفیشل موبائل نمبر')}
                        </label>
                        <input
                          type="tel"
                          required
                          value={recPhone}
                          onChange={(e) => setRecPhone(e.target.value)}
                          placeholder={tr(lang, 'Registered official phone', 'رجسٹرڈ آفیشل فون نمبر')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Recovery Method', 'ریکوری کا طریقہ')}
                        </label>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setRecMethod('phrase')}
                            className={`py-2 px-3 rounded-xl border font-semibold ${
                              recMethod === 'phrase'
                                ? 'border-ds-gold bg-ds-gold/15 text-ds-gold-bright'
                                : 'border-zinc-700 text-zinc-400'
                            }`}
                          >
                            {tr(lang, 'Recovery Passphrase', 'ریکوری جملہ')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecMethod('backup_key')}
                            className={`py-2 px-3 rounded-xl border font-semibold ${
                              recMethod === 'backup_key'
                                ? 'border-ds-gold bg-ds-gold/15 text-ds-gold-bright'
                                : 'border-zinc-700 text-zinc-400'
                            }`}
                          >
                            {tr(lang, 'Backup Key (PRK-)', 'بیک اپ کی (PRK-)')}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {recMethod === 'backup_key'
                            ? tr(lang, 'Emergency Backup Recovery Key', 'ایمرجنسی بیک اپ ریکوری کی')
                            : tr(lang, 'Personal Recovery Passphrase', 'ذاتی ریکوری پاس فریز')}
                        </label>
                        <input
                          type="password"
                          required
                          value={recSecret}
                          onChange={(e) => setRecSecret(e.target.value)}
                          placeholder={
                            recMethod === 'backup_key'
                              ? 'PRK-XXXX-XXXX-XXXX-XXXX'
                              : tr(lang, 'Enter recovery passphrase', 'ریکوری پاس فریز درج کریں')
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loginBusy}
                        className="w-full py-3 rounded-xl bg-ds-gold text-ds-text text-sm font-bold hover:bg-ds-gold-soft"
                      >
                        {loginBusy ? tr(lang, 'Verifying Recovery...', 'تصدیق ہو رہی ہے...') : tr(lang, 'Verify Recovery Credentials', 'ریکوری اسناد کی تصدیق کریں')}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleRecoveryReset} className="space-y-3.5">
                      <div className="rounded-xl bg-emerald-950/40 border border-emerald-800 px-3 py-2 text-ds-micro text-emerald-300">
                        {tr(
                          lang,
                          'Recovery verified. Setting a new password immediately invalidates all prior Admin sessions.',
                          'تصدیق مکمل ہو گئی۔ نیا پاس ورڈ سیٹ کرنے پر تمام پرانے ایڈمن سیشن فوری ختم ہو جائیں گے۔'
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'New Strong Password', 'نیا مضبوط پاس ورڈ')}
                        </label>
                        <input
                          type="password"
                          required
                          value={recNewPass}
                          onChange={(e) => setRecNewPass(e.target.value)}
                          placeholder={tr(lang, 'Min 10 chars, upper, lower, number, symbol', 'کم از کم 10 حروف، بڑا/چھوٹا حرف، ہندسا اور علامت')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                        <div className="grid grid-cols-2 gap-1 mt-2 text-ds-2xs">
                          {passwordRules(recNewPass).map((r) => (
                            <span key={r.label} className={r.ok ? 'text-emerald-400' : 'text-zinc-500'}>
                              {r.ok ? '✓ ' : '○ '}
                              {r.label}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-300 mb-1">
                          {tr(lang, 'Confirm New Password', 'نئے پاس ورڈ کی تصدیق کریں')}
                        </label>
                        <input
                          type="password"
                          required
                          value={recConfirmPass}
                          onChange={(e) => setRecConfirmPass(e.target.value)}
                          placeholder={tr(lang, 'Re-enter new password', 'نیا پاس ورڈ دوبارہ لکھیں')}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-white"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-zinc-300">
                        <input
                          type="checkbox"
                          checked={recRotateKey}
                          onChange={(e) => setRecRotateKey(e.target.checked)}
                          className="accent-[#D4A017]"
                        />
                        {tr(lang, 'Generate a fresh Emergency Backup Recovery Key', 'نئی ایمرجنسی بیک اپ ریکوری کی بنائیں')}
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setRecChallenge(null)}
                          className="px-4 py-3 rounded-xl border border-zinc-700 text-xs font-semibold text-zinc-300"
                        >
                          {tr(lang, 'Back', 'واپس')}
                        </button>
                        <button
                          type="submit"
                          disabled={loginBusy}
                          className="flex-1 py-3 rounded-xl bg-ds-gold text-ds-text text-sm font-bold hover:bg-ds-gold-soft"
                        >
                          {loginBusy ? tr(lang, 'Updating Password...', 'پاس ورڈ اپڈیٹ ہو رہا ہے...') : tr(lang, 'Reset Password & Sign In', 'پاس ورڈ ری سیٹ کر کے سائن ان کریں')}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}

          <div className="pt-3 border-t border-zinc-800/80 flex flex-col items-center gap-2 text-center">
            <p className="text-[11px] text-zinc-500">
              {tr(
                lang,
                'Browser-Only Admin Portal • Regular Passengers & Drivers never see this screen.',
                'صرف براؤزر کے لیے ایڈمن پورٹل • عام مسافر یا ڈرائیور ایپ میں یہ اسکرین نہیں آتی۔'
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('pr_last_portal_route');
                  sessionStorage.removeItem('pr_last_portal_route');
                  sessionStorage.setItem('pr_browse_welcome', '1');
                } catch {
                  // ignore storage errors
                }
                if (onNavigate) {
                  onNavigate('/');
                } else {
                  window.location.href = '/';
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-700 bg-zinc-900/90 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 cursor-pointer"
            >
              {tr(lang, '← Open Passenger / Driver App', '← مسافر / ڈرائیور ایپ کھولیں')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: any }> = [
    { id: 'dashboard', label: tr(lang, 'Operations & Live Map', 'آپریشنز اور لائیو نقشہ'), icon: Activity },
    { id: 'ai_assistant', label: tr(lang, 'Admin AI & Vault', 'ایڈمن اے آئی اسسٹنٹ'), icon: Bot },
    { id: 'ads', label: tr(lang, 'Create Ad & Sponsors', 'اشتہارات بنائیں (Create Ad)'), icon: Megaphone },
    { id: 'home_layouts', label: tr(lang, 'Home Layouts (ON/OFF)', 'ہوم لے آؤٹس (آن/آف)'), icon: Power },
    { id: 'layout', label: tr(lang, 'Layout & Screen Modes', 'لے آؤٹ اور اسکرین موڈز'), icon: LayoutGrid },
    { id: 'theme', label: tr(lang, 'Theme, Hero & AI Controls', 'تھیم، ہیرو اور اے آئی کنٹرولز'), icon: Palette },
    { id: 'fleet', label: tr(lang, 'Fleet & Vehicle Photos', 'گاڑیاں اور فوٹوز'), icon: Car },
    { id: 'fares', label: tr(lang, 'Fare Tariffs & Multipliers', 'کرایہ اور ریٹس سیٹنگز'), icon: Sliders },
    { id: 'passengers', label: tr(lang, 'Passengers & Accounts', 'مسافر اور اکاؤنٹس'), icon: UserCheck },
    { id: 'partners', label: tr(lang, 'Pro Partners & Docs', 'پرو پارٹنرز اور دستاویزات'), icon: Users },
    { id: 'bookings', label: tr(lang, 'Rides & Routes', 'رائیڈز اور روٹس'), icon: ClipboardList },
    { id: 'zones', label: tr(lang, 'Heat Map & Rickshaw', 'ہیٹ میپ اور رکشہ'), icon: Flame },
    { id: 'schedule', label: tr(lang, 'Schedule & App Settings', 'شیڈول اور ایپ سیٹنگز'), icon: Settings },
    { id: 'packages', label: tr(lang, 'Monthly Packages', 'ماہانہ پیکیجز'), icon: Package },
    { id: 'finance', label: tr(lang, 'Wallet & Settlements', 'والیٹ اور ادائیگیاں'), icon: Wallet },
    { id: 'sheets', label: tr(lang, 'Google Sheets Sync', 'گوگل شیٹس سنک'), icon: FileSpreadsheet },
    { id: 'tickets', label: tr(lang, 'Support Tickets', 'سپورٹ ٹکٹس'), icon: HelpCircle },
    { id: 'security', label: tr(lang, 'Security & Audit Logs', 'سیکیورٹی اور آڈٹ لاگز'), icon: KeyRound },
  ];

  const reviewPartner = async (
    partnerId: string,
    status: PartnerApplicationCloud['verificationStatus'],
    approvePendingVehicle = false,
    cloudUid?: string,
    partnerEmail?: string
  ) => {
    const defaultNote =
      status === 'approved'
        ? 'Verified by Super Admin'
        : status === 'under_review'
        ? 'Unverified by Super Admin'
        : '';
    const notes = (partnerNotes[partnerId] ?? '').trim() || defaultNote;
    setVerifyingPartnerId(partnerId);
    try {
      await runAdminApi(() =>
        apiRequest(`/api/admin/partners/${partnerId}/review`, {
          method: 'POST',
          role: 'admin',
          body: {
            verificationStatus: status,
            adminNotes: notes,
            approvePendingVehicle,
          },
        })
      );
    } catch (err) {
      if (!isNotFoundOrOfflineError(err)) {
        setVerifyingPartnerId(null);
        toast.error(err instanceof Error ? err.message : tr(lang, 'Review failed.', 'تصدیق محفوظ نہ ہو سکی۔'));
        return;
      }
    }

    const syncedCloud = await reviewPartnerApplicationInFirestore(
      cloudUid || partnerId,
      status,
      notes,
      partnerEmail
    ).catch(() => false);

    writeSharedLocalPartnerUpdate(
      partnerId,
      {
        verification_status: status,
        admin_notes: notes,
      },
      [cloudUid || '', partnerEmail || '']
    );

    const normalizedEmail = String(partnerEmail || '').trim().toLowerCase();
    setPartners((prev) =>
      prev.map((p) => {
        const isMatch =
          p.user_id === partnerId ||
          (cloudUid && (p.cloud_uid === cloudUid || p.user_id === cloudUid)) ||
          (normalizedEmail && String(p.email || '').trim().toLowerCase() === normalizedEmail);
        return isMatch
          ? {
              ...p,
              verification_status: status,
              cloud_verification_status: syncedCloud ? status : p.cloud_verification_status,
              admin_notes: notes,
              documents: Array.isArray(p.documents)
                ? p.documents.map((d: any) =>
                    status === 'approved' && d.status !== 'approved'
                      ? { ...d, status: 'approved', review_notes: notes || d.review_notes || 'Verified by Super Admin' }
                      : status === 'rejected' && d.status === 'pending'
                      ? { ...d, status: 'rejected', review_notes: notes || d.review_notes || 'Declined by Super Admin' }
                      : d
                  )
                : p.documents,
            }
          : p;
      })
    );
    toast.success(
      syncedCloud
        ? tr(
            lang,
            `Partner status updated to ${status.toUpperCase()} & synced live to Cloud Driver App!`,
            `پارٹنر کا اسٹیٹس ${trVerificationStatus(lang, status)} کر کے ڈرائیور موبائل پر لائیو سنک کر دیا گیا!`
          )
        : tr(
            lang,
            `Partner status updated to ${status.toUpperCase()}.`,
            `پارٹنر کا اسٹیٹس ${trVerificationStatus(lang, status)} کر دیا گیا ہے۔`
          )
    );
    if (!syncedCloud && !isVerifiedSuperAdminCloud) {
      toast.warning(
        tr(
          lang,
          'Saved locally/server. Sign in with Google (prorider.pk786@gmail.com) via "Sync Cloud Docs" so approval syncs live to the driver phone.',
          'ایڈمن پر محفوظ ہو گیا۔ ڈرائیور کے موبائل پر لائیو اپروول بھیجنے کے لیے "کلاؤڈ دستاویزات سنک کریں" بٹن سے گوگل لاگ اِن کریں۔'
        )
      );
    } else if (!syncedCloud && isVerifiedSuperAdminCloud) {
      toast.info(
        tr(
          lang,
          'Saved locally/server. Driver cloud record is not synced yet — ask driver to open/refresh their app once with verified email, then tap Approve again.',
          'مقامی سرور پر محفوظ ہو گیا۔ ڈرائیور کی کلاؤڈ فائل ابھی سنک نہیں ہوئی — ڈرائیور ایک بار ایپ کھول کر ریفریش کریں، پھر دوبارہ منظور کریں۔'
        )
      );
    }
    setVerifyingPartnerId(null);
    await loadAll();
  };

  const handleReviewTopup = async (req: any, action: 'approved' | 'rejected') => {
    const note = (topupAdminNotes[req.id] || '').trim();
    setTopupBusyId(req.id);
    try {
      if (req.hasServer) {
        try {
          await runAdminApi(() =>
            apiRequest(`/api/admin/wallet-topups/${req.id}/review`, {
              method: 'POST',
              role: 'admin',
              body: { action, adminNote: note },
            })
          );
        } catch (err: any) {
          if (!isNotFoundOrOfflineError(err)) {
            throw err;
          }
        }
      }

      let syncedCloud = false;
      if (req.hasCloud && req.cloud_id) {
        syncedCloud = await reviewWalletTopupRequestInFirestore(req.cloud_id, action, note).catch(() => false);
      } else if (action === 'approved' && req.user_id) {
        syncedCloud = await creditUserWalletInFirestore({
          targetUid: req.cloud_uid || req.user_id,
          role: req.role === 'partner' ? 'partner' : 'passenger',
          amountPkr: Number(req.amount_pkr || 0),
          txRef: req.tid_ref || req.tx_ref,
          adminNote: note || `Top-up approved (${req.tid_ref || req.tx_ref})`,
          fallbackEmail: req.email,
        }).catch(() => false);
      }

      setWalletTopups((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: action,
                admin_note:
                  note ||
                  (action === 'approved' ? 'Verified & approved by Super Admin' : 'Declined by Super Admin'),
              }
            : item
        )
      );

      toast.success(
        action === 'approved'
          ? tr(
              lang,
              `Approved Rs. ${Number(req.amount_pkr).toLocaleString()} for ${req.full_name} and credited wallet.`,
              `${req.full_name} کا Rs. ${Number(req.amount_pkr).toLocaleString()} ٹاپ اپ منظور کر کے والیٹ میں جمع کر دیا گیا۔`
            )
          : tr(
              lang,
              `Top-up request ${req.tx_ref} rejected.`,
              `ٹاپ اپ درخواست ${req.tx_ref} مسترد کر دی گئی۔`
            )
      );

      if (action === 'approved' && !syncedCloud && !isVerifiedSuperAdminCloud) {
        toast.warning(
          tr(
            lang,
            'Approved on local server. Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) to push balance live to mobile.',
            'سرور پر منظور ہو گیا۔ موبائل ایپ پر لائیو بیلنس بھیجنے کے لیے پرو رائیڈر کلاؤڈ سنک (prorider.pk786@gmail.com) کنیکٹ کریں۔'
          )
        );
      }

      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not review top-up request.', 'ٹاپ اپ کی تصدیق مکمل نہ ہو سکی۔'));
    } finally {
      setTopupBusyId(null);
    }
  };

  const handleSendOfficialReceipt = async (req: any, downloadAfter = false) => {
    const customNote = (topupAdminNotes[req.id] || req.admin_note || '').trim();
    const receiptRef = `RCT-${String(req.tid_ref || req.tx_ref || req.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || Date.now().toString().slice(-6)}`;
    const finalNote = customNote || tr(lang, `Verified Official Receipt ${receiptRef} issued`, `آفیشل تصدیقی رسید ${receiptRef} جاری کر دی گئی`);
    setTopupBusyId(req.id);
    try {
      if (req.hasServer) {
        try {
          await runAdminApi(() =>
            apiRequest(`/api/admin/wallet-topups/${req.id}/send-receipt`, {
              method: 'POST',
              role: 'admin',
              body: { receiptRef, receiptNote: finalNote },
            })
          );
        } catch (err: any) {
          if (!isNotFoundOrOfflineError(err)) {
            throw err;
          }
        }
      }

      if (req.user_id || req.cloud_uid) {
        await sendWalletReceiptNoteInFirestore({
          targetUid: req.cloud_uid || req.user_id,
          role: req.role === 'partner' ? 'partner' : 'passenger',
          txRef: receiptRef,
          adminNote: `Official Receipt ${receiptRef}: ${finalNote}`,
          fallbackEmail: req.email,
        }).catch(() => false);
      }

      const nextNote = `Official Receipt ${receiptRef}: ${finalNote}`;
      setWalletTopups((prev) =>
        prev.map((item) => (item.id === req.id ? { ...item, admin_note: nextNote } : item))
      );

      if (downloadAfter) {
        downloadWalletReceiptPdf({
          receiptRef,
          txRef: req.tx_ref || req.id,
          tidRef: req.tid_ref,
          userName: req.full_name || 'Verified User',
          roleLabel: req.role || 'passenger',
          amountPkr: Number(req.amount_pkr || 0),
          method: req.payment_method || 'easypaisa',
          status: req.status || 'approved',
          description: req.description,
          adminNote: nextNote,
          dateIso: req.created_at,
        });
      }

      toast.success(
        tr(
          lang,
          `Official receipt ${receiptRef} sent to ${req.full_name || 'user'}.`,
          `آفیشل رسید ${receiptRef} صارف ${req.full_name || ''} کو بھیج دی گئی۔`
        )
      );
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Could not send official receipt.', 'رسید بھیجی نہیں جا سکی۔'));
    } finally {
      setTopupBusyId(null);
    }
  };

  const pendingTopupsBadge = walletTopups.filter((tItem) => tItem.status === 'pending').length;
  const pendingPartnersBadge =
    partners.filter((p) => ['under_review', 'documents_pending'].includes(p.verification_status)).length ||
    Number(overview?.kpis?.pendingPartners || 0);
  const isVerifiedSuperAdminCloud = Boolean(
    firebaseUser?.emailVerified && firebaseUser?.email?.toLowerCase() === 'prorider.pk786@gmail.com'
  );

  const handleSyncCloudPartners = async () => {
    setSyncingCloud(true);
    try {
      const res = await signInAdminWithGooglePopup();
      const signedEmail = res.user.email?.toLowerCase() || '';
      if (signedEmail !== 'prorider.pk786@gmail.com') {
        toast.warning(
          tr(
            lang,
            `Please sign in with Super Admin Google account (prorider.pk786@gmail.com). Signed in as ${signedEmail}.`,
            `براہِ کرم سپر ایڈمن گوگل اکاؤنٹ (prorider.pk786@gmail.com) سے لاگ اِن کریں۔`
          )
        );
      } else {
        await exchangeFirebaseAdminSession(res.user, res.idToken);
        await loadAll({ includeCloud: true, forceCloud: true });
        toast.success(
          tr(
            lang,
            'Live Cloud Sync connected! All rides, partners & balances are syncing cleanly.',
            'لائیو کلاؤڈ سنک کنیکٹ ہو گیا! تمام رائیڈز، پارٹنرز اور والیٹس لائیو سنک ہو رہے ہیں۔'
          )
        );
      }
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Cloud sync failed.', 'کلاؤڈ سنک مکمل نہ ہو سکا۔'));
    } finally {
      setSyncingCloud(false);
    }
  };

  const hydratePartnerDocuments = useCallback(
    async (partner: any): Promise<any[]> => {
      const targetId = String(partner?.user_id || '').trim();
      if (!targetId) return [];
      setPartnerDocsLoadingId(targetId);
      try {
        const collected: any[] = [];
        try {
          const serverRes = await runAdminApi(() =>
            apiRequest<{ documents?: any[] }>(`/api/admin/partners/${encodeURIComponent(targetId)}/documents`, {
              role: 'admin',
            })
          );
          if (Array.isArray(serverRes?.documents)) {
            collected.push(...serverRes.documents);
          }
        } catch {
          // non-fatal if backend unreachable
        }
        const cloudTargetUid = String(partner?.cloud_uid || targetId).trim();
        if (cloudTargetUid) {
          const cloudDocs = await fetchPartnerDocumentsForAdmin(cloudTargetUid).catch(() => []);
          for (const d of cloudDocs) {
            collected.push({
              id: `${cloudTargetUid}_${d.docType}`,
              partner_id: cloudTargetUid,
              doc_type: d.docType,
              file_name: d.fileName,
              file_data_url: d.fileDataUrl,
              status: d.status || 'pending',
              expiry_date: d.expiryDate || '',
              is_public: d.isPublic ? 1 : 0,
              review_notes: d.reviewNotes || '',
            });
          }
        }
        const mergedDocs = mergeDocs(partner?.documents || [], collected);
        setLoadedPartnerDocsIds((prev) => ({ ...prev, [targetId]: true }));
        setPartners((prev) =>
          prev.map((row) =>
            row.user_id === targetId
              ? { ...row, documents: mergedDocs, docs_count: Math.max(Number(row.docs_count || 0), mergedDocs.length) }
              : row
          )
        );
        return mergedDocs;
      } finally {
        setPartnerDocsLoadingId(null);
      }
    },
    [fetchPartnerDocumentsForAdmin, runAdminApi]
  );

  const handleToggleAutoVerifyCompleteDocs = async (nextVal: boolean) => {
    if (savingAutoVerifyDocs) return;
    setSavingAutoVerifyDocs(true);
    const nowTs = Date.now();
    const nextUiControls = {
      ...currentUiControls,
      autoVerifyCompletePartnerDocs: nextVal,
    };
    try {
      try {
        await runAdminApi(() =>
          apiRequest('/api/admin/settings', {
            method: 'PUT',
            role: 'admin',
            body: { auto_verify_complete_partner_docs: nextVal ? '1' : '0' },
          })
        );
        await runAdminApi(() =>
          apiRequest('/api/admin/theme', {
            method: 'PUT',
            role: 'admin',
            body: {
              themeId: adminDefaultConfig.themeId,
              homeLayout: adminDefaultConfig.homeLayout,
              authLayout: adminDefaultConfig.authLayout,
              forceGlobal: true,
              uiControls: nextUiControls,
            },
          })
        );
      } catch (backendErr: any) {
        if (!isNotFoundOrOfflineError(backendErr)) {
          toast.error(
            backendErr?.message ||
              tr(lang, 'Could not update auto-verification toggle.', 'خودکار تصدیق سوئچ اپڈیٹ نہ ہو سکا۔')
          );
          return;
        }
      }
      await savePublicLayoutConfigToFirestore({
        themeId: adminDefaultConfig.themeId,
        homeLayout: adminDefaultConfig.homeLayout,
        authLayout: adminDefaultConfig.authLayout,
        forceGlobal: true,
        clientUpdatedAtMs: nowTs,
        uiControls: nextUiControls,
      }).catch(() => false);
      setSettings((prev) => ({
        ...prev,
        auto_verify_complete_partner_docs: nextVal ? '1' : '0',
      }));
      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeId: adminDefaultConfig.themeId,
            homeLayout: adminDefaultConfig.homeLayout,
            authLayout: adminDefaultConfig.authLayout,
            forceGlobal: true,
            updatedAt: nowTs,
            uiControls: nextUiControls,
          },
        })
      );
      await onRefreshConfig?.();
      window.dispatchEvent(new Event('pr:refresh-config'));
      toast.success(
        nextVal
          ? tr(
              lang,
              'Auto-Verify ON — drivers with complete valid documents will be verified automatically.',
              'خودکار تصدیق آن ہو گئی — مکمل اور درست دستاویزات والے ڈرائیورز خود بخود ویریفائی ہو جائیں گے۔'
            )
          : tr(
              lang,
              'Auto-Verify OFF — all driver documents will wait for your manual Admin approval.',
              'خودکار تصدیق بند ہو گئی — اب ہر ڈرائیور کی دستاویزات آپ کے دستی چیک کے بعد ہی منظور ہوں گی۔'
            )
      );
    } finally {
      setSavingAutoVerifyDocs(false);
    }
  };

  const handleToggleStrictDriverVerification = async (nextVal: boolean) => {
    if (savingStrictVerifyDocs) return;
    setSavingStrictVerifyDocs(true);
    const nowTs = Date.now();
    const nextUiControls = {
      ...currentUiControls,
      strictDriverVerificationEnabled: nextVal,
    };
    try {
      try {
        await runAdminApi(() =>
          apiRequest('/api/admin/settings', {
            method: 'PUT',
            role: 'admin',
            body: { strict_driver_verification_enabled: nextVal ? '1' : '0' },
          })
        );
        await runAdminApi(() =>
          apiRequest('/api/admin/theme', {
            method: 'PUT',
            role: 'admin',
            body: {
              themeId: adminDefaultConfig.themeId,
              homeLayout: adminDefaultConfig.homeLayout,
              authLayout: adminDefaultConfig.authLayout,
              forceGlobal: true,
              uiControls: nextUiControls,
            },
          })
        );
      } catch (backendErr: any) {
        if (!isNotFoundOrOfflineError(backendErr)) {
          toast.error(
            backendErr?.message ||
              tr(lang, 'Could not update Strict Verification switch.', 'سخت ڈرائیور ویریفیکیشن سوئچ اپڈیٹ نہ ہو سکا۔')
          );
          return;
        }
      }
      await savePublicLayoutConfigToFirestore({
        themeId: adminDefaultConfig.themeId,
        homeLayout: adminDefaultConfig.homeLayout,
        authLayout: adminDefaultConfig.authLayout,
        forceGlobal: true,
        clientUpdatedAtMs: nowTs,
        uiControls: nextUiControls,
      }).catch(() => false);
      setSettings((prev) => ({
        ...prev,
        strict_driver_verification_enabled: nextVal ? '1' : '0',
      }));
      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeId: adminDefaultConfig.themeId,
            homeLayout: adminDefaultConfig.homeLayout,
            authLayout: adminDefaultConfig.authLayout,
            forceGlobal: true,
            updatedAt: nowTs,
            uiControls: nextUiControls,
          },
        })
      );
      await onRefreshConfig?.();
      window.dispatchEvent(new Event('pr:refresh-config'));
      toast.success(
        nextVal
          ? tr(
              lang,
              'Strict Driver KYC ON — drivers must pass Live Selfie + CNIC + Licence + Vehicle verification before going Online.',
              'سخت ویریفیکیشن آن ہو گئی — اب ڈرائیور واضح سیلفی، شناختی کارڈ، لائسنس اور گاڑی کی تصدیق کے بغیر آن لائن نہیں ہو سکیں گے۔'
            )
          : tr(
              lang,
              'Normal Mode (Strict OFF) — unverified drivers can go Online normally (only rejected/suspended stay blocked).',
              'نارمل موڈ (سخت پابندی بند) — اب نئے ڈرائیورز تصدیق مکمل ہونے سے پہلے بھی آن لائن ہو سکیں گے۔'
            )
      );
    } finally {
      setSavingStrictVerifyDocs(false);
    }
  };

  const handleToggleCharacterCertificateRequired = async (nextVal: boolean) => {
    if (savingCharCertToggle) return;
    setSavingCharCertToggle(true);
    const nowTs = Date.now();
    const nextUiControls = {
      ...currentUiControls,
      characterCertificateRequired: nextVal,
    };
    try {
      try {
        await runAdminApi(() =>
          apiRequest('/api/admin/settings', {
            method: 'PUT',
            role: 'admin',
            body: { character_certificate_required: nextVal ? '1' : '0' },
          })
        );
        await runAdminApi(() =>
          apiRequest('/api/admin/theme', {
            method: 'PUT',
            role: 'admin',
            body: {
              themeId: adminDefaultConfig.themeId,
              homeLayout: adminDefaultConfig.homeLayout,
              authLayout: adminDefaultConfig.authLayout,
              forceGlobal: true,
              uiControls: nextUiControls,
            },
          })
        );
      } catch (backendErr: any) {
        if (!isNotFoundOrOfflineError(backendErr)) {
          toast.error(
            backendErr?.message ||
              tr(lang, 'Could not update Character Certificate toggle.', 'کریکٹر سرٹیفیکیٹ سوئچ اپڈیٹ نہ ہو سکا۔')
          );
          return;
        }
      }
      await savePublicLayoutConfigToFirestore({
        themeId: adminDefaultConfig.themeId,
        homeLayout: adminDefaultConfig.homeLayout,
        authLayout: adminDefaultConfig.authLayout,
        forceGlobal: true,
        clientUpdatedAtMs: nowTs,
        uiControls: nextUiControls,
      }).catch(() => false);
      setSettings((prev) => ({
        ...prev,
        character_certificate_required: nextVal ? '1' : '0',
      }));
      window.dispatchEvent(
        new CustomEvent('pr:apply-local-config', {
          detail: {
            themeId: adminDefaultConfig.themeId,
            homeLayout: adminDefaultConfig.homeLayout,
            authLayout: adminDefaultConfig.authLayout,
            forceGlobal: true,
            updatedAt: nowTs,
            uiControls: nextUiControls,
          },
        })
      );
      await onRefreshConfig?.();
      window.dispatchEvent(new Event('pr:refresh-config'));
      toast.success(
        nextVal
          ? tr(
              lang,
              'Police Character Certificate is now MANDATORY for driver verification & going Online.',
              'پولیس کریکٹر سرٹیفیکیٹ آن ہو گیا — اب ڈرائیورز کے لیے یہ لازمی دستاویز بن گئی ہے۔'
            )
          : tr(
              lang,
              'Police Character Certificate set to OPTIONAL (OFF) — drivers can register & go Online without it.',
              'پولیس کریکٹر سرٹیفیکیٹ اختیاری (آف) کر دیا گیا — اب ڈرائیور اس کے بغیر بھی آن لائن ہو سکتے ہیں۔'
            )
      );
    } finally {
      setSavingCharCertToggle(false);
    }
  };

  const saveFareChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFleetId) return;
    try {
      await apiRequest(`/api/admin/fleet/${selectedFleetId}`, {
        method: 'PATCH',
        role: 'admin',
        body: {
          base_fare_pkr: fareForm.base_fare_pkr,
          per_km_min_pkr: fareForm.per_km_min_pkr,
          per_km_max_pkr: fareForm.per_km_max_pkr,
          waiting_charge_per_min: fareForm.waiting_charge_per_min,
          extra_stop_pkr: fareForm.extra_stop_pkr,
          commission_pct: fareForm.commission_pct,
        },
      });
      toast.success(tr(lang, 'Fare tariff saved and active for new bookings.', 'کرایہ ریٹ محفوظ ہو کر نئی بکنگز پر لاگو ہو گیا ہے۔'));
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || tr(lang, 'Failed to save fare tariff.', 'کرایہ ریٹ محفوظ نہیں ہو سکا۔'));
    }
  };

  return (
    <div dir={lang === 'ur' ? 'rtl' : 'ltr'} className="min-h-screen bg-ds-canvas-soft flex flex-col md:flex-row">
      {/* Mobile Top Header — Clean & Open (No brand logo crowding; Menu slider button always front-and-center) */}
      <header className="md:hidden sticky top-0 z-30 bg-ds-obsidian text-white px-2.5 h-14 flex items-center justify-between gap-2 border-b border-zinc-800">
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-ds-gold text-ds-text font-extrabold text-xs shadow-sm shrink-0 min-w-0 max-w-[46vw]"
          aria-label={tr(lang, 'Toggle Admin Menu', 'ایڈمن مینو کھولیں')}
        >
          {mobileMenuOpen ? <X className="w-4 h-4 shrink-0" /> : <Menu className="w-4 h-4 shrink-0" />}
          <span className="truncate">
            {navItems.find((i) => i.id === tab)?.label || tr(lang, 'Menu', 'مینو')}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const curEnabled =
                settings.driver_call_alert_enabled !== undefined
                  ? settings.driver_call_alert_enabled !== '0'
                  : currentUiControls.driverCallAlertEnabled !== false;
              const cur = Number(
                settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec || 10
              );
              setCallAlertDraftEnabled(curEnabled);
              setRingDraftSec([5, 10, 15, 20].includes(cur) ? cur : 10);
              setRingModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-ds-gold/20 border border-ds-gold/50 text-ds-micro font-bold text-ds-gold-bright shrink-0"
            title={tr(lang, 'Driver Call Timer', 'ڈرائیور کال ٹائمر')}
          >
            <Timer className="w-3.5 h-3.5" />
            <span className="font-mono">
              {settings.driver_call_alert_enabled === '0' ||
              (settings.driver_call_alert_enabled === undefined &&
                currentUiControls.driverCallAlertEnabled === false)
                ? 'OFF'
                : `${
                    [5, 10, 15, 20].includes(
                      Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                    )
                      ? Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                      : 10
                  }s`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEcosystemPillar(openSafetyAlertsCount > 0 ? 2 : 1);
              setEcosystemOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-ds-micro font-bold text-emerald-300 shrink-0"
            title={tr(lang, 'AI 4-Pillar Core', 'جیمنائی 4 ستون')}
          >
            <Brain className="w-3.5 h-3.5" />
            {openSafetyAlertsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-ds-3xs font-mono font-black">
                {openSafetyAlertsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setAdminAlertsOpen((v) => !v);
              const nextSeen: Record<string, boolean> = { ...seenAlertKeys };
              adminLiveAlerts.forEach((a) => {
                nextSeen[a.key] = true;
              });
              setSeenAlertKeys(nextSeen);
            }}
            className="relative inline-flex items-center justify-center w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-700 text-ds-gold-bright shrink-0"
            aria-label={tr(lang, 'Admin Ride Match Notifications', 'ایڈمن رائیڈ نوٹیفکیشنز')}
          >
            <Bell className="w-4 h-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[1rem] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-black flex items-center justify-center">
                {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
              </span>
            )}
          </button>
          {onChangeLang && <LanguageToggle lang={lang} onChange={onChangeLang} dark />}
        </div>
      </header>

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 top-14 bg-black/60 z-30"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Obsidian Black Admin Sidebar (Fixed Slide-Over Drawer on Mobile, Sticky Rail on Desktop) */}
      <aside
        className={`${
          mobileMenuOpen ? 'flex fixed inset-y-0 top-14 start-0 w-72 max-w-[85vw] shadow-2xl z-40' : 'hidden'
        } md:flex md:static md:w-64 bg-ds-obsidian text-white p-5 flex-col justify-between shrink-0 md:sticky md:top-0 md:h-screen md:z-20`}
      >
        <div className="space-y-4 overflow-y-auto">
          <div className="hidden md:flex items-center justify-between">
            <span className="font-display font-extrabold text-sm tracking-wide text-ds-gold-bright">
              {tr(lang, 'Admin Console', 'ایڈمن کنسول')}
            </span>
            <ShieldCheck className="w-4 h-4 text-ds-gold" />
          </div>
          <div className="hidden md:flex items-center justify-between gap-1.5 pb-1">
            <ThemeQuickToggle lang={lang} dark />
            {onChangeLang && <LanguageToggle lang={lang} onChange={onChangeLang} dark />}
          </div>
          <p className="text-ds-micro font-bold uppercase tracking-widest text-ds-gold">
            {tr(lang, 'Admin Panel', 'ایڈمن پینل')}
          </p>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    active ? 'bg-ds-gold text-ds-text' : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'partners' && pendingPartnersBadge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-mono font-bold shrink-0 ${
                        active ? 'bg-ds-obsidian text-ds-gold-bright' : 'bg-ds-gold text-ds-text'
                      }`}
                    >
                      {pendingPartnersBadge}
                    </span>
                  )}
                  {item.id === 'bookings' && Number(overview?.kpis?.pendingMonthlyAppsCount || 0) > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-mono font-bold shrink-0 ${
                        active ? 'bg-ds-obsidian text-ds-gold-bright' : 'bg-ds-gold text-ds-text'
                      }`}
                    >
                      {overview.kpis.pendingMonthlyAppsCount}
                    </span>
                  )}
                  {item.id === 'finance' && pendingTopupsBadge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-ds-2xs font-mono font-bold shrink-0 ${
                        active ? 'bg-ds-obsidian text-ds-gold-bright' : 'bg-red-600 text-white'
                      }`}
                    >
                      {pendingTopupsBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Quick Popup Button: Driver Incoming Call Alert ON/OFF & Duration (10s default) */}
          <button
            type="button"
            onClick={() => {
              const curEnabled =
                settings.driver_call_alert_enabled !== undefined
                  ? settings.driver_call_alert_enabled !== '0'
                  : currentUiControls.driverCallAlertEnabled !== false;
              const cur = Number(
                settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec || 10
              );
              setCallAlertDraftEnabled(curEnabled);
              setRingDraftSec([5, 10, 15, 20].includes(cur) ? cur : 10);
              setRingModalOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-[#1A160B] border border-ds-gold/60 text-ds-gold-bright hover:bg-[#251E0E] transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Timer className="w-4 h-4 shrink-0 text-ds-gold-bright" />
              <span className="truncate">{tr(lang, 'Driver Call Timer', 'ڈرائیور کال ٹائمر')}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full text-ds-2xs font-mono font-black bg-ds-gold text-ds-text shrink-0">
              {settings.driver_call_alert_enabled === '0' ||
              (settings.driver_call_alert_enabled === undefined &&
                currentUiControls.driverCallAlertEnabled === false)
                ? 'OFF'
                : `${
                    [5, 10, 15, 20].includes(
                      Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                    )
                      ? Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                      : 10
                  }s`}
            </span>
          </button>

          {/* Quick Launch: Gemini 4-Pillar Autonomous Ecosystem */}
          <button
            type="button"
            onClick={() => {
              setEcosystemPillar(openSafetyAlertsCount > 0 ? 2 : 1);
              setEcosystemOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 hover:bg-emerald-900/60 transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Brain className="w-4 h-4 shrink-0 text-emerald-400" />
              <span className="truncate">{tr(lang, 'AI 4-Pillar Core', 'جیمنائی 4 ستون')}</span>
            </span>
            {openSafetyAlertsCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full text-ds-2xs font-mono font-black bg-red-600 text-white shrink-0">
                {openSafetyAlertsCount}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-ds-2xs font-bold bg-emerald-500/20 text-emerald-300 shrink-0">
                {tr(lang, 'Live', 'لائیو')}
              </span>
            )}
          </button>
        </div>

        <div className="pt-4 border-t border-zinc-800 space-y-2 mt-4">
          <div className="text-ds-micro text-zinc-400 truncate font-mono">{adminUser.email}</div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white hover:bg-zinc-900"
          >
            <LogOut className="w-4 h-4" />
            {tr(lang, 'Sign Out Admin', 'ایڈمن لاگ آؤٹ')}
          </button>
        </div>
      </aside>

      {/* Admin Main Viewport */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl w-full mx-auto">
        {/* Global Admin Top Strip: Quick Rides Button + Live Match & Vehicle Alert Bell */}
        <div className="relative rounded-2xl bg-ds-obsidian text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm border border-zinc-800">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setTab('bookings');
                setAdminAlertsOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-colors ${
                tab === 'bookings'
                  ? 'bg-ds-gold text-ds-text'
                  : 'bg-zinc-900 border border-ds-gold/50 text-ds-gold-bright hover:bg-zinc-800'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Rides', 'رائیڈز')}</span>
              <span className="px-1.5 py-0.5 rounded-md bg-black/25 font-mono text-[10px]">
                {bookings.filter((b) => b?.id && !isRidePurged(b)).length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                tab === 'dashboard'
                  ? 'bg-white/15 text-white'
                  : 'text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>{tr(lang, 'Live Map', 'لائیو میپ')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ai_assistant')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                tab === 'ai_assistant'
                  ? 'bg-ds-gold text-ds-text'
                  : 'text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Bot className="w-3.5 h-3.5 text-ds-gold-bright" />
              <span>{tr(lang, 'Admin AI', 'ایڈمن AI')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('home_layouts')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                tab === 'home_layouts'
                  ? 'bg-ds-gold text-ds-text'
                  : 'text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Power className="w-3.5 h-3.5 text-emerald-400" />
              <span>{tr(lang, 'Layouts ON/OFF', 'لے آؤٹس آن/آف')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ads')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                tab === 'ads'
                  ? 'bg-ds-gold text-ds-text'
                  : 'text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Megaphone className="w-3.5 h-3.5 text-ds-gold-bright" />
              <span>{tr(lang, 'Create Ad', 'اشتہار بنائیں')}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAdminAlertsOpen((v) => !v);
                const nextSeen: Record<string, boolean> = { ...seenAlertKeys };
                adminLiveAlerts.forEach((a) => {
                  nextSeen[a.key] = true;
                });
                setSeenAlertKeys(nextSeen);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                unreadAlertsCount > 0
                  ? 'bg-amber-500/20 border-ds-gold text-ds-gold-bright animate-pulse'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-ds-gold/60'
              }`}
            >
              <Bell className="w-3.5 h-3.5 text-ds-gold-bright" />
              <span>
                {tr(
                  lang,
                  `Ride & Match Alerts (${adminLiveAlerts.length})`,
                  `رائیڈ اور میچ الرٹس (${adminLiveAlerts.length})`
                )}
              </span>
              {unreadAlertsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-mono font-black">
                  {unreadAlertsCount}
                </span>
              )}
            </button>
          </div>

          {/* Slide-Down Live Ride Match & Unmatched Alerts Inbox */}
          {adminAlertsOpen && (
            <div className="absolute right-0 left-0 sm:left-auto top-full mt-2 sm:w-[27rem] z-40 rounded-2xl bg-white text-ds-text border border-zinc-200 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="px-4 py-3 bg-ds-obsidian text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-ds-gold-bright" />
                  <span className="text-xs font-extrabold">
                    {tr(lang, 'Live Ride Matches & Vehicle Requests', 'لائیو رائیڈ میچز اور نئی درخواستیں')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAdminAlertsOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-zinc-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-zinc-100">
                {adminLiveAlerts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-zinc-500">
                    {tr(lang, 'No active ride match alerts right now.', 'اس وقت کوئی نیا رائیڈ میچ الرٹ نہیں ہے۔')}
                  </div>
                ) : (
                  adminLiveAlerts.map((alertItem) => (
                    <button
                      key={alertItem.key}
                      type="button"
                      onClick={() => openBookingInspector(alertItem.bookingId)}
                      className="w-full text-left px-4 py-3 hover:bg-amber-50/60 transition-colors flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              alertItem.kind === 'match'
                                ? 'bg-emerald-500'
                                : alertItem.kind === 'applied'
                                ? 'bg-ds-gold'
                                : 'bg-red-500 animate-pulse'
                            }`}
                          />
                          <span className="text-xs font-extrabold text-ds-text truncate">
                            {alertItem.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-600 truncate">{alertItem.subtitle}</p>
                        <p className="text-[10px] font-mono text-zinc-400">
                          {alertItem.bookingId} · Rs. {alertItem.farePkr.toLocaleString()}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-ds-obsidian text-ds-gold-bright text-[10px] font-extrabold shrink-0">
                        {tr(lang, 'Open', 'کھولیں')}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {!isVerifiedSuperAdminCloud && (
          <div className="rounded-2xl border-2 border-ds-gold bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="text-xs text-amber-950">
              <strong className="font-bold">
                {tr(lang, 'Live Cloud Sync Required for Bookings & Drivers:', 'بکنگز اور ڈرائیورز کے لیے لائیو کلاؤڈ سنک درکار ہے:')}
              </strong>{' '}
              {tr(
                lang,
                'Connect Google account (prorider.pk786@gmail.com) so all Instant & Monthly bookings across phones appear here in real time.',
                'گوگل اکاؤنٹ (prorider.pk786@gmail.com) کنیکٹ کریں تاکہ دوسرے موبائلز سے آنے والی تمام انسٹنٹ اور ماہانہ بکنگز فوری یہاں نظر آئیں۔'
              )}
            </div>
            <button
              type="button"
              disabled={syncingCloud}
              onClick={handleSyncCloudPartners}
              className="px-4 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-bold hover:bg-zinc-800 shrink-0 disabled:opacity-50"
            >
              {syncingCloud
                ? tr(lang, 'Connecting...', 'منسلک ہو رہا ہے...')
                : tr(lang, 'Connect PRO RIDER Cloud Sync', 'پرو رائیڈر کلاؤڈ سنک کنیکٹ کریں')}
            </button>
          </div>
        )}

        {/* 1. Dashboard & Full Operational Map */}
        {tab === 'dashboard' && overview && (() => {
          const liveOnTripRides = bookings.filter((b) =>
            ['confirmed', 'on_the_way', 'arrived', 'started'].includes(b.status)
          );
          const mergedAllMapMarkers = (() => {
            type EnrichedMarker = {
              id: string;
              name: string;
              lat: number;
              lng: number;
              vehicle: string;
              vehicleCategoryId?: string;
              phone?: string;
              whatsapp?: string;
              city?: string;
              plate?: string;
              isBusy?: boolean;
              isOffline?: boolean;
              rating?: number;
              statusLabel?: string;
            };
            const normPhone = (val?: string | null) => {
              const real = extractRealPhone(val);
              return real ? real.replace(/\D+/g, '').slice(-10) : '';
            };
            const normName = (val?: string | null) =>
              String(val || '')
                .trim()
                .toLowerCase()
                .replace(/\s+/g, ' ');
            const normPlate = (val?: string | null) =>
              String(val || '')
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '');

            // Build lookup from full partners list so every map marker gets complete phone/whatsapp/plate/city info
            const partnerLookup = new Map<string, any>();
            for (const pt of partners || []) {
              const keys = [
                pt.user_id,
                pt.cloud_uid,
                pt.id,
                normPhone(pt.phone),
                normPhone(pt.whatsapp),
                normName(pt.full_name),
              ].filter(Boolean);
              for (const k of keys) {
                if (!partnerLookup.has(String(k))) partnerLookup.set(String(k), pt);
              }
            }

            const results: EnrichedMarker[] = [];
            const seenId = new Set<string>();
            const seenPhone = new Set<string>();
            const seenPlate = new Set<string>();
            const seenNameKey = new Set<string>();

            const tryUpsert = (candidate: EnrichedMarker, extraIds: string[] = []) => {
              const phoneKey = normPhone(candidate.phone);
              const plateKey = normPlate(candidate.plate);
              const nameKey = normName(candidate.name);
              const allIds = [candidate.id, ...extraIds].filter(Boolean);

              const duplicate =
                allIds.some((id) => seenId.has(id)) ||
                (phoneKey.length >= 7 && seenPhone.has(phoneKey)) ||
                (plateKey.length >= 4 && seenPlate.has(plateKey)) ||
                (nameKey.length >= 3 && seenNameKey.has(nameKey));

              if (duplicate) return;

              allIds.forEach((id) => seenId.add(id));
              if (phoneKey.length >= 7) seenPhone.add(phoneKey);
              if (plateKey.length >= 4) seenPlate.add(plateKey);
              if (nameKey.length >= 3) seenNameKey.add(nameKey);
              results.push(candidate);
            };

            // 1. Live Express backend onlinePartners (richer fields: phone, whatsapp, plate, rating, is_busy)
            for (const p of overview.onlinePartners || []) {
              if (!p?.current_lat || !p?.current_lng) continue;
              const matchPt =
                partnerLookup.get(String(p.id || '')) ||
                partnerLookup.get(normPhone(p.phone)) ||
                partnerLookup.get(normName(p.full_name));
              const realPhone =
                extractRealPhone(p.phone) ||
                extractRealPhone(matchPt?.phone) ||
                extractRealPhone(matchPt?.reference_phone) ||
                undefined;
              const realWhatsapp =
                extractRealPhone(p.whatsapp) ||
                extractRealPhone(matchPt?.whatsapp) ||
                realPhone;
              tryUpsert(
                {
                  id: String(p.id),
                  name: p.full_name || matchPt?.full_name || 'Captain',
                  lat: Number(p.current_lat),
                  lng: Number(p.current_lng),
                  vehicle: p.vehicle_name || matchPt?.vehicle_name || 'Pro Partner',
                  vehicleCategoryId: p.vehicle_category_id || matchPt?.vehicle_category_id,
                  phone: realPhone,
                  whatsapp: realWhatsapp,
                  city: p.operating_city || matchPt?.operating_city || undefined,
                  plate: p.vehicle_number || matchPt?.vehicle_number || undefined,
                  isBusy: Boolean(p.is_busy),
                  isOffline: false,
                  rating: typeof p.avg_rating === 'number' ? p.avg_rating : undefined,
                  statusLabel: p.is_busy
                    ? tr(lang, 'On Active Trip', 'جاری ٹرپ پر')
                    : tr(lang, 'Online & Available', 'آن لائن اور دستیاب'),
                },
                [matchPt?.cloud_uid, matchPt?.user_id].filter(Boolean)
              );
            }

            // 2. Live & Offline/Inactive Firestore partner locations (fresh => Online, stale/offline => Offline)
            const cloudPool =
              allPartnerLocationsCloud && allPartnerLocationsCloud.length > 0
                ? allPartnerLocationsCloud
                : cloudOnlinePartners || [];
            const sortedCloudPool = [...cloudPool].sort((a, b) => Number(Boolean(b?.isOnline)) - Number(Boolean(a?.isOnline)));
            for (const cp of sortedCloudPool) {
              if (!cp?.lat || !cp?.lng) continue;
              const matchPt =
                partnerLookup.get(String(cp.uid || '')) ||
                partnerLookup.get(normName(cp.displayName));
              const isCloudOnline = Boolean(cp.isOnline);
              const realPhone =
                extractRealPhone(matchPt?.phone) ||
                extractRealPhone(matchPt?.reference_phone) ||
                undefined;
              const realWhatsapp =
                extractRealPhone(matchPt?.whatsapp) ||
                realPhone;
              tryUpsert(
                {
                  id: String(cp.uid),
                  name: cp.displayName || matchPt?.full_name || 'Captain',
                  lat: Number(cp.lat),
                  lng: Number(cp.lng),
                  vehicle: cp.vehicleName || matchPt?.vehicle_name || 'Pro Partner',
                  vehicleCategoryId: cp.vehicleCategoryId || matchPt?.vehicle_category_id,
                  phone: realPhone,
                  whatsapp: realWhatsapp,
                  city: cp.city || matchPt?.operating_city || undefined,
                  plate: matchPt?.vehicle_number || undefined,
                  isBusy: isCloudOnline ? Boolean(cp.isBusy) : false,
                  isOffline: !isCloudOnline,
                  statusLabel: !isCloudOnline
                    ? tr(lang, 'Offline', 'آف لائن')
                    : cp.isBusy
                    ? tr(lang, 'On Active Trip', 'جاری ٹرپ پر')
                    : tr(lang, 'Online & Available', 'آن لائن اور دستیاب'),
                },
                [matchPt?.user_id, matchPt?.id].filter(Boolean)
              );
            }

            // 3. Include ALL partners (both Online & Offline) from loaded directory if coordinates exist
            for (const pt of partners || []) {
              const pLat = Number(pt?.current_lat);
              const pLng = Number(pt?.current_lng);
              if (!Number.isFinite(pLat) || !Number.isFinite(pLng) || (Math.abs(pLat) < 0.01 && Math.abs(pLng) < 0.01)) {
                continue;
              }
              const isOnlinePt = Boolean(pt?.is_online);
              const realPhone =
                extractRealPhone(pt.phone) ||
                extractRealPhone(pt.reference_phone) ||
                undefined;
              const realWhatsapp =
                extractRealPhone(pt.whatsapp) ||
                realPhone;
              tryUpsert(
                {
                  id: String(pt.cloud_uid || pt.user_id || pt.id),
                  name: pt.full_name || 'Captain',
                  lat: pLat,
                  lng: pLng,
                  vehicle: pt.vehicle_name || 'Pro Partner',
                  vehicleCategoryId: pt.vehicle_category_id,
                  phone: realPhone,
                  whatsapp: realWhatsapp,
                  city: pt.operating_city || undefined,
                  plate: pt.vehicle_number || undefined,
                  isBusy: isOnlinePt ? Boolean(pt.is_busy) : false,
                  isOffline: !isOnlinePt,
                  rating: typeof pt.avg_rating === 'number' ? pt.avg_rating : undefined,
                  statusLabel: !isOnlinePt
                    ? tr(lang, 'Offline', 'آف لائن')
                    : pt.is_busy
                    ? tr(lang, 'On Active Trip', 'جاری ٹرپ پر')
                    : tr(lang, 'Online & Available', 'آن لائن اور دستیاب'),
                },
                [pt.cloud_uid, pt.user_id, pt.id].filter(Boolean)
              );
            }

            return results;
          })();
          const onlineMapCount = mergedAllMapMarkers.filter((m) => !m.isOffline).length;
          const offlineMapCount = mergedAllMapMarkers.filter((m) => m.isOffline).length;
          const visibleAdminMapMarkers =
            adminMapFilter === 'online'
              ? mergedAllMapMarkers.filter((m) => !m.isOffline)
              : adminMapFilter === 'offline'
              ? mergedAllMapMarkers.filter((m) => m.isOffline)
              : mergedAllMapMarkers;

          return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-display text-2xl font-bold text-ds-text">
                {tr(lang, 'Operations Control Center', 'آپریشنز کنٹرول سینٹر')}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEcosystemPillar(openSafetyAlertsCount > 0 ? 2 : 1);
                    setEcosystemOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ds-obsidian text-emerald-300 border border-emerald-500/40 text-xs font-bold hover:bg-zinc-900 shadow-xs"
                >
                  <Brain className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{tr(lang, 'AI 4-Pillar Core', 'جیمنائی 4 ستون')}</span>
                  {openSafetyAlertsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-ds-2xs font-mono font-black">
                      {openSafetyAlertsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => {
                    void loadAll({ includeCloud: true, forceCloud: true });
                    void loadSafetyBadgeCount();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-800 text-xs font-bold hover:bg-zinc-50 shadow-xs disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-ds-gold' : ''}`} />
                  {isRefreshing
                    ? tr(lang, 'Refreshing...', 'ریفریش ہو رہا ہے...')
                    : tr(lang, 'Refresh Live Data', 'ڈیٹا تازہ کریں')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-ds-obsidian text-white p-5">
                <span className="text-xs text-zinc-400">{tr(lang, 'Active Bookings', 'فعال بکنگز')}</span>
                <div className="font-mono text-2xl font-bold text-ds-gold mt-1">
                  {overview?.kpis?.activeBookings ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5">
                <span className="text-xs text-zinc-500">{tr(lang, 'Pending Partner Reviews', 'زیرِ غور پارٹنرز')}</span>
                <div className="font-mono text-2xl font-bold text-amber-700 mt-1">
                  {overview?.kpis?.pendingPartners ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5">
                <span className="text-xs text-zinc-500">{tr(lang, 'Passengers / Partners', 'مسافر / پارٹنرز')}</span>
                <div className="font-mono text-2xl font-bold text-ds-text mt-1">
                  {overview?.kpis?.totalPassengers ?? 0} / {overview?.kpis?.totalPartners ?? 0}
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5">
                <span className="text-xs text-zinc-500">{tr(lang, 'Platform Commission', 'پلیٹ فارم کمیشن')}</span>
                <div className="font-mono text-2xl font-bold text-emerald-700 mt-1">
                  Rs. {Number(overview?.kpis?.commissionPkr || 0).toLocaleString()}
                </div>
              </div>
            </div>

            {(() => {
              const broadcastAllActive = currentUiControls.broadcastAllRidesToAllDrivers !== false;
              const toggleBroadcastAll = async (nextVal: boolean) => {
                const nowTs = Date.now();
                const nextUiControls = {
                  ...currentUiControls,
                  broadcastAllRidesToAllDrivers: nextVal,
                };
                try {
                  await runAdminApi(() =>
                    apiRequest('/api/admin/theme', {
                      method: 'PUT',
                      role: 'admin',
                      body: {
                        themeId: adminDefaultConfig.themeId,
                        homeLayout: adminDefaultConfig.homeLayout,
                        authLayout: adminDefaultConfig.authLayout,
                        forceGlobal: true,
                        uiControls: nextUiControls,
                      },
                    })
                  );
                } catch (backendErr: any) {
                  if (!isNotFoundOrOfflineError(backendErr)) {
                    toast.error(backendErr?.message || tr(lang, 'Could not update dispatch switch.', 'ڈسپیچ سوئچ اپڈیٹ نہ ہو سکا۔'));
                    return;
                  }
                }
                await savePublicLayoutConfigToFirestore({
                  themeId: adminDefaultConfig.themeId,
                  homeLayout: adminDefaultConfig.homeLayout,
                  authLayout: adminDefaultConfig.authLayout,
                  forceGlobal: true,
                  clientUpdatedAtMs: nowTs,
                  uiControls: nextUiControls,
                }).catch(() => false);
                window.dispatchEvent(
                  new CustomEvent('pr:apply-local-config', {
                    detail: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      updatedAt: nowTs,
                      uiControls: nextUiControls,
                    },
                  })
                );
                await onRefreshConfig?.();
                window.dispatchEvent(new Event('pr:refresh-config'));
                toast.success(
                  nextVal
                    ? tr(lang, 'Open Dispatch ON — every ride is now sent to ALL drivers!', 'اوپن ڈسپیچ آن ہے — اب ہر رائیڈ تمام ڈرائیورز کو جا رہی ہے!')
                    : tr(lang, 'Strict Category Filter ON — rides now go only to matching vehicle categories.', 'مخصوص گاڑی فلٹر آن ہے — رائیڈز صرف متعلقہ کیٹیگری کے ڈرائیورز کو جائیں گی۔')
                );
              };
              return (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs ${
                    broadcastAllActive
                      ? 'border-emerald-300 bg-emerald-50/70'
                      : 'border-zinc-200 bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block w-2.5 h-2.5 rounded-full ${
                          broadcastAllActive ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'
                        }`}
                      />
                      <span className="text-sm font-extrabold text-ds-text">
                        {tr(
                          lang,
                          'Broadcast All Rides to All Drivers',
                          'تمام رائیڈز تمام ڈرائیورز کو بھیجیں'
                        )}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-black uppercase ${
                          broadcastAllActive
                            ? 'bg-emerald-600 text-white'
                            : 'bg-zinc-200 text-zinc-700'
                        }`}
                      >
                        {broadcastAllActive ? tr(lang, 'ON · Open', 'آن · سب کو') : tr(lang, 'OFF · Category', 'آف · کیٹیگری')}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600">
                      {broadcastAllActive
                        ? tr(
                            lang,
                            'Every passenger ride (Instant & Monthly Pick & Drop) broadcasts live to all active drivers so no booking is missed.',
                            'مسافر کی ہر رائیڈ تمام آن لائن و رجسٹرڈ ڈرائیورز کو جا رہی ہے تاکہ کوئی رائیڈ ضائع نہ ہو۔ کارڈ پر گاڑی کی قسم واضح لکھی نظر آتی ہے۔'
                          )
                        : tr(
                            lang,
                            'Strict vehicle-category matching is active. Drivers only receive rides matching their registered vehicle tier.',
                            'صرف متعلقہ گاڑی کی کیٹیگری والے ڈرائیورز کو ہی رائیڈ کی کال اور فہرست نظر آئے گی۔'
                          )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleBroadcastAll(true)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                        broadcastAllActive
                          ? 'bg-emerald-600 border-emerald-700 text-white shadow-sm'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {tr(lang, 'ON (All Drivers)', 'آن (سب ڈرائیور)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleBroadcastAll(false)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                        !broadcastAllActive
                          ? 'bg-ds-obsidian border-zinc-900 text-ds-gold shadow-sm'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {tr(lang, 'OFF (Category Only)', 'آف (صرف کیٹیگری)')}
                    </button>
                  </div>
                </div>
              );
            })()}

            {(() => {
              const requirePhoneActive = Boolean(currentUiControls.authRequirePhoneAndWhatsapp);
              const toggleRequirePhoneWhatsapp = async (nextVal: boolean) => {
                const nowTs = Date.now();
                const nextUiControls = {
                  ...currentUiControls,
                  authRequirePhoneAndWhatsapp: nextVal,
                };
                try {
                  await runAdminApi(() =>
                    apiRequest('/api/admin/theme', {
                      method: 'PUT',
                      role: 'admin',
                      body: {
                        themeId: adminDefaultConfig.themeId,
                        homeLayout: adminDefaultConfig.homeLayout,
                        authLayout: adminDefaultConfig.authLayout,
                        forceGlobal: true,
                        uiControls: nextUiControls,
                      },
                    })
                  );
                } catch (backendErr: any) {
                  if (!isNotFoundOrOfflineError(backendErr)) {
                    toast.error(backendErr?.message || tr(lang, 'Could not update Phone & WhatsApp requirement.', 'فون اور واٹس ایپ سوئچ اپڈیٹ نہ ہو سکا۔'));
                    return;
                  }
                }
                await savePublicLayoutConfigToFirestore({
                  themeId: adminDefaultConfig.themeId,
                  homeLayout: adminDefaultConfig.homeLayout,
                  authLayout: adminDefaultConfig.authLayout,
                  forceGlobal: true,
                  clientUpdatedAtMs: nowTs,
                  uiControls: nextUiControls,
                }).catch(() => false);
                window.dispatchEvent(
                  new CustomEvent('pr:apply-local-config', {
                    detail: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      updatedAt: nowTs,
                      uiControls: nextUiControls,
                    },
                  })
                );
                await onRefreshConfig?.();
                window.dispatchEvent(new Event('pr:refresh-config'));
                toast.success(
                  nextVal
                    ? tr(lang, 'Mandatory Phone & WhatsApp ON — every Passenger & Driver must enter both numbers!', 'فون اور واٹس ایپ نمبر لازمی آن ہو گیا — اب ہر صارف اور ڈرائیور کو دونوں نمبر دینے ہوں گے!')
                    : tr(lang, 'Mandatory Phone & WhatsApp turned OFF.', 'فون اور واٹس ایپ نمبر کی پابندی آف کر دی گئی ہے۔')
                );
              };
              return (
                <div
                  className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs ${
                    requirePhoneActive
                      ? 'border-ds-gold bg-amber-50/75'
                      : 'border-zinc-200 bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <PhoneCall className={`w-4 h-4 ${requirePhoneActive ? 'text-ds-gold-dark' : 'text-zinc-400'}`} />
                      <span className="text-sm font-extrabold text-ds-text">
                        {tr(
                          lang,
                          'Require Mobile Phone & WhatsApp on Login',
                          'لاگ ان پر موبائل فون اور واٹس ایپ نمبر لازمی کریں'
                        )}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-black uppercase ${
                          requirePhoneActive
                            ? 'bg-ds-gold text-ds-text'
                            : 'bg-zinc-200 text-zinc-700'
                        }`}
                      >
                        {requirePhoneActive ? tr(lang, 'ON · Mandatory', 'آن · لازمی') : tr(lang, 'OFF · Optional', 'آف · اختیاری')}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600">
                      {requirePhoneActive
                        ? tr(
                            lang,
                            'Passengers & Drivers cannot enter without providing BOTH a real Mobile number and a WhatsApp number (applies to Phone, Email & Google login).',
                            'کوئی بھی مسافر یا ڈرائیور اصلی موبائل نمبر اور واٹس ایپ نمبر دیے بغیر ایپ میں داخل نہیں ہو سکتا (گوگل، ای میل اور فون لاگ ان سب پر لاگو ہے)۔'
                          )
                        : tr(
                            lang,
                            'Turn ON to force every Passenger & Pro Partner to submit both Mobile and WhatsApp numbers before using the app.',
                            'اسے آن کرنے پر ہر مسافر اور ڈرائیور کے لیے لاگ ان کے وقت موبائل نمبر اور واٹس ایپ نمبر دینا لازمی ہو جائے گا۔'
                          )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleRequirePhoneWhatsapp(true)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                        requirePhoneActive
                          ? 'bg-ds-gold border-ds-gold-dark text-ds-text shadow-sm'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {tr(lang, 'ON (Required)', 'آن (لازمی)')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleRequirePhoneWhatsapp(false)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                        !requirePhoneActive
                          ? 'bg-ds-obsidian border-zinc-900 text-ds-gold shadow-sm'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {tr(lang, 'OFF (Optional)', 'آف (اختیاری)')}
                    </button>
                  </div>
                </div>
              );
            })()}

            {Number(overview?.kpis?.pendingMonthlyAppsCount || 0) > 0 && (
              <div className="rounded-2xl border-2 border-ds-gold bg-amber-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-ds-2xs uppercase font-bold tracking-wider text-ds-gold-dark">
                    {tr(lang, 'Monthly Booking Partner Approvals Pending', 'ماہانہ بکنگ پر پارٹنر منظوری درکار')}
                  </span>
                  <p className="text-sm font-bold text-ds-text mt-0.5">
                    {tr(
                      lang,
                      `${overview?.kpis?.pendingMonthlyAppsCount ?? 0} Pro Partner application(s) awaiting Super Admin assignment.`,
                      `${overview?.kpis?.pendingMonthlyAppsCount ?? 0} پرو پارٹنر درخواستیں سپر ایڈمن کی منظوری کی منتظر ہیں۔`
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('bookings')}
                  className="px-4 py-2 rounded-xl bg-ds-obsidian text-white text-xs font-bold hover:bg-zinc-800"
                >
                  {tr(lang, 'Review Driver Applications', 'ڈرائیور درخواستیں دیکھیں')}
                </button>
              </div>
            )}

            {/* Dedicated Live & Active Rides Section (Accepted / On The Way / Arrived / Started) */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                  </span>
                  <h2 className="font-display text-base font-bold text-ds-text">
                    {tr(
                      lang,
                      `Live Accepted & Ongoing Rides (${liveOnTripRides.length})`,
                      `لائیو قبول شدہ اور جاری رائیڈز (${liveOnTripRides.length})`
                    )}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('bookings')}
                  className="text-xs font-bold text-ds-gold-deep hover:underline"
                >
                  {tr(lang, 'Open Full Bookings Console →', 'مکمل بکنگز کھولیں ←')}
                </button>
              </div>

              {liveOnTripRides.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-4 py-6 text-center text-xs text-zinc-500">
                  {tr(
                    lang,
                    'No driver-accepted active trips in progress right now.',
                    'اس وقت کوئی فعال جاری رائیڈ نہیں ہے۔'
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {liveOnTripRides.slice(0, 8).map((ride) => (
                    <div
                      key={ride.id}
                      onClick={() => openBookingInspector(ride.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openBookingInspector(ride.id);
                        }
                      }}
                      className="cursor-pointer rounded-2xl border border-emerald-200 hover:border-ds-gold bg-emerald-50/35 p-4 space-y-3 transition-all hover:shadow-md"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-xs text-ds-text">{ride.id}</span>
                          <span className="px-2 py-0.5 rounded-full text-ds-2xs font-bold uppercase bg-emerald-100 text-emerald-800">
                            {trBookingStatus(lang, ride.status)}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-sm text-ds-text">
                          Rs. {Number(ride.agreed_fare_pkr || ride.total_bill_pkr || 0).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-xl bg-white border border-zinc-200 p-2.5 space-y-0.5">
                          <span className="text-ds-2xs uppercase font-bold text-zinc-400 block">
                            {tr(lang, 'Passenger', 'مسافر')}
                          </span>
                          <div className="font-bold text-ds-text truncate">{ride.passenger_name || 'Passenger'}</div>
                          <div className="font-mono text-ds-micro text-zinc-600">{ride.passenger_phone || '—'}</div>
                        </div>
                        <div className="rounded-xl bg-ds-obsidian text-white border border-ds-gold/50 p-2.5 space-y-0.5">
                          <span className="text-ds-2xs uppercase font-bold text-ds-gold block">
                            {tr(lang, 'Assigned Captain (Full Info)', 'مقرر شدہ کیپٹن (مکمل تفصیل)')}
                          </span>
                          <div className="font-bold truncate flex items-center gap-1.5">
                            <span>{ride.partner_name || 'Assigned Driver'}</span>
                            {typeof ride.partner_avg_rating === 'number' && (
                              <span className="inline-flex items-center gap-0.5 text-ds-2xs text-ds-gold-bright">
                                <Star className="w-3 h-3 fill-current" /> {ride.partner_avg_rating}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-ds-micro text-zinc-300 truncate">
                            {ride.partner_phone || '—'}
                            {ride.partner_operating_city ? ` · ${ride.partner_operating_city}` : ''}
                          </div>
                          <div className="text-ds-micro text-ds-gold-bright font-semibold truncate">
                            {ride.partner_vehicle_name || ride.vehicle_category_name || 'Verified Vehicle'}
                            {ride.partner_vehicle_number ? ` · ${ride.partner_vehicle_number}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-ds-micro text-zinc-700 space-y-1 bg-white/80 rounded-xl p-2.5 border border-zinc-200/70">
                        <div className="flex items-center gap-1.5 truncate">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="truncate font-semibold">{ride.pickup_address}</span>
                        </div>
                        <div className="flex items-center gap-1.5 truncate">
                          <Navigation className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          <span className="truncate">{ride.dropoff_address}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openBookingInspector(ride.id);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ds-obsidian text-ds-gold-bright text-[11px] font-extrabold hover:bg-zinc-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {tr(lang, 'Inspect & Re-Activate', 'تفصیل اور ری ایکٹیو')}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openBookingInspector(ride.id);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-ds-gold text-ds-text text-[11px] font-extrabold hover:bg-amber-50"
                        >
                          <UserCog className="w-3.5 h-3.5 text-ds-gold-dark" />
                          {tr(lang, 'Change Driver', 'ڈرائیور تبدیل کریں')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold">
                  {tr(lang, 'Live Operational Street Map (Demand Zones & Active Partners)', 'لائیو آپریشنل اسٹریٹ میپ (ڈیمانڈ زونز اور فعال پارٹنرز)')}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {!firebaseUser?.emailVerified && (
                    <button
                      type="button"
                      onClick={() => void signInAdminWithGooglePopup().catch(() => null)}
                      className="text-xs font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-md hover:bg-amber-200"
                    >
                      {tr(lang, 'Connect Live Cloud', 'لائیو کلاؤڈ جوڑیں')}
                    </button>
                  )}
                  <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                    {onlineMapCount} {tr(lang, 'Online', 'آن لائن')}
                  </span>
                  <span className="text-xs font-mono font-bold text-zinc-600 bg-zinc-100 border border-zinc-300 px-2.5 py-1 rounded-md">
                    {offlineMapCount} {tr(lang, 'Offline', 'آف لائن')}
                  </span>
                  <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-[11px] font-bold">
                    {(
                      [
                        ['all', tr(lang, 'All', 'سب')],
                        ['online', tr(lang, 'Online', 'آن لائن')],
                        ['offline', tr(lang, 'Offline', 'آف لائن')],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setAdminMapFilter(key)}
                        className={`px-2 py-1 rounded-md transition-colors ${
                          adminMapFilter === key
                            ? 'bg-ds-obsidian text-ds-gold shadow-xs'
                            : 'text-zinc-600 hover:text-ds-text'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <StreetMap
                zones={zones}
                partnerMarkers={visibleAdminMapMarkers}
                partnerDisplayMode="admin_full"
                onInspectPartnerInAdmin={(pm) => {
                  setPartnerFilter('all');
                  setPartnerSearchQuery(
                    extractRealPhone(pm.phone) ||
                      extractRealPhone(pm.whatsapp) ||
                      pm.name ||
                      pm.plate ||
                      ''
                  );
                  setTab('partners');
                }}
                heightClass="h-[28.75rem]"
              />
            </div>
          </div>
          );
        })()}

        {/* Dedicated Admin AI Assistant & Vault */}
        {tab === 'ai_assistant' && (
          <AdminAiAssistantTab
            lang={lang}
            onNavigateTab={(nextTab) => setTab(nextTab as AdminTab)}
            runAdminApi={runAdminApi}
          />
        )}

        {/* Super Admin Create Ad & Pro Lite Display Mode */}
        {tab === 'ads' && (
          <AdminAdsTab
            lang={lang}
            runAdminApi={runAdminApi}
            onRefreshConfig={onRefreshConfig}
            onSaveGlobalLayout={async (payload) => {
              let backendOk = false;
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: payload,
                  })
                );
                backendOk = true;
              } catch (err) {
                if (!isNotFoundOrOfflineError(err)) {
                  toast.error(err instanceof Error ? err.message : tr(lang, 'Failed to save ad display mode.', 'اشتہار ڈسپلے موڈ محفوظ نہیں ہو سکا۔'));
                  return;
                }
              }
              const cloudOk = await savePublicLayoutConfigToFirestore({
                themeId: payload.themeId,
                homeLayout: payload.homeLayout,
                authLayout: payload.authLayout,
                forceGlobal: payload.forceGlobal,
                clientUpdatedAtMs: payload.updatedAt,
                uiControls: payload.uiControls,
              }).catch(() => false);
              if (backendOk) {
                await onRefreshConfig?.();
              }
              toast.success(
                cloudOk
                  ? tr(lang, 'Ad display settings saved & synced live!', 'اشتہار سیٹنگز محفوظ کر کے لائیو کر دی گئیں!')
                  : tr(lang, 'Ad display settings updated!', 'اشتہار سیٹنگز اپڈیٹ ہو گئیں!')
              );
            }}
          />
        )}

        {/* Dedicated 3 Home Layouts ON / OFF Manager */}
        {tab === 'home_layouts' && (
          <HomeLayoutsToggleTab
            lang={lang}
            onOpenFullStudio={() => setTab('layout')}
            onSaveGlobalLayout={async (payload) => {
              let backendOk = false;
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: payload,
                  })
                );
                backendOk = true;
              } catch (err) {
                if (!isNotFoundOrOfflineError(err)) {
                  toast.error(err instanceof Error ? err.message : tr(lang, 'Failed to save layout.', 'لے آؤٹ محفوظ نہیں ہو سکا۔'));
                  return;
                }
              }
              const cloudOk = await savePublicLayoutConfigToFirestore({
                themeId: payload.themeId,
                homeLayout: payload.homeLayout,
                authLayout: payload.authLayout,
                forceGlobal: payload.forceGlobal,
                clientUpdatedAtMs: payload.updatedAt,
                uiControls: payload.uiControls,
              }).catch(() => false);
              if (backendOk) {
                await onRefreshConfig?.();
              }
              toast.success(
                cloudOk
                  ? tr(lang, 'Home layout switch saved & synced globally!', 'ہوم لے آؤٹ سوئچ محفوظ کر کے پوری ایپ پر لاگو کر دیا گیا!')
                  : tr(lang, 'Home layout switch updated across app!', 'ہوم لے آؤٹ سوئچ پوری ایپ پر اپڈیٹ ہو گیا!')
              );
            }}
          />
        )}

        {/* Dedicated Global Layout Studio */}
        {tab === 'layout' && (
          <LayoutManagementTab
            lang={lang}
            onSaveGlobalLayout={async (payload) => {
              let backendOk = false;
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: payload,
                  })
                );
                backendOk = true;
              } catch (err) {
                if (!isNotFoundOrOfflineError(err)) {
                  toast.error(err instanceof Error ? err.message : tr(lang, 'Failed to save layout.', 'لے آؤٹ محفوظ نہیں ہو سکا۔'));
                  return;
                }
              }
              const cloudOk = await savePublicLayoutConfigToFirestore({
                themeId: payload.themeId,
                homeLayout: payload.homeLayout,
                authLayout: payload.authLayout,
                forceGlobal: payload.forceGlobal,
                clientUpdatedAtMs: payload.updatedAt,
                uiControls: payload.uiControls,
              }).catch(() => false);
              if (backendOk) {
                await onRefreshConfig?.();
              }
              toast.success(
                cloudOk
                  ? tr(lang, 'Layouts saved & synced globally across all devices!', 'تمام لے آؤٹس محفوظ کر کے پوری ایپ پر لاگو کر دیے گئے!')
                  : tr(lang, 'Layouts saved & applied across app!', 'تمام لے آؤٹس محفوظ اور لاگو کر دیے گئے!')
              );
            }}
          />
        )}

        {/* Global Theme & Design Studio */}
        {tab === 'theme' && (
          <ThemePreferencesPanel
            lang={lang}
            isAdminStudio
            onAdminApplyGlobal={async (payload: {
              themeId: AppThemeId;
              homeLayout: HomeLayoutId;
              authLayout: AuthLayoutId;
              forceGlobal: boolean;
              uiControls?: any;
            }) => {
              const nowTs = Date.now();
              let backendOk = false;
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: payload,
                  })
                );
                backendOk = true;
              } catch (err) {
                if (!isNotFoundOrOfflineError(err)) {
                  toast.error(err instanceof Error ? err.message : tr(lang, 'Failed to save theme.', 'تھیم محفوظ نہیں ہو سکی۔'));
                  return;
                }
              }
              if (payload.uiControls) {
                await savePublicLayoutConfigToFirestore({
                  themeId: payload.themeId,
                  homeLayout: payload.homeLayout,
                  authLayout: payload.authLayout,
                  forceGlobal: payload.forceGlobal,
                  clientUpdatedAtMs: nowTs,
                  uiControls: payload.uiControls,
                }).catch(() => false);
              }
              if (backendOk) {
                await onRefreshConfig?.();
              }
              toast.success(tr(lang, 'Theme, Hero & AI settings applied to entire app!', 'تھیم، ہیرو اور اے آئی سیٹنگز پوری ایپ پر لاگو کر دی گئیں!'));
            }}
          />
        )}

        {/* 2. Pro Partner & Document Review */}
        {tab === 'partners' && (() => {
          const isPartnerPending = (p: any) =>
            ['under_review', 'documents_pending', 'incomplete'].includes(p.verification_status);

          const queryNorm = partnerSearchQuery.trim().toLowerCase();
          const getPartnerIds = (p: any) =>
            [p.user_id, p.id, p.cloud_uid]
              .map((v) => String(v || '').trim().toLowerCase())
              .filter(Boolean);
          const getPartnerSearchRank = (p: any): number => {
            if (!queryNorm) return 99;
            const ids = getPartnerIds(p);
            if (ids.some((id) => id === queryNorm)) return 0;
            if (ids.some((id) => id.startsWith(queryNorm))) return 1;
            if (ids.some((id) => id.includes(queryNorm))) return 2;
            const phone = String(p.phone || '').toLowerCase();
            const plate = String(p.vehicle_number || '').toLowerCase();
            const name = String(p.full_name || '').toLowerCase();
            if (phone.includes(queryNorm) || plate.includes(queryNorm)) return 3;
            if (name.startsWith(queryNorm)) return 4;
            return 5;
          };
          const filteredPartners = partners
            .filter((p) => {
              const idMatch = queryNorm ? getPartnerIds(p).some((id) => id.includes(queryNorm)) : false;
              if (!idMatch) {
                if (partnerFilter === 'pending' && !isPartnerPending(p)) return false;
                if (partnerFilter === 'approved' && p.verification_status !== 'approved') return false;
                if (partnerFilter === 'other' && !['rejected', 'suspended'].includes(p.verification_status)) return false;
              }
              if (!queryNorm) return true;
              const hay = `${p.user_id || ''} ${p.id || ''} ${p.cloud_uid || ''} ${p.full_name || ''} ${p.phone || ''} ${p.vehicle_number || ''} ${p.vehicle_name || ''} ${p.operating_city || ''} ${p.email || ''}`.toLowerCase();
              return hay.includes(queryNorm);
            })
            .sort((a, b) => (queryNorm ? getPartnerSearchRank(a) - getPartnerSearchRank(b) : 0));

          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold text-ds-text">
                    {tr(lang, 'Pro Partner Verification & Document Review', 'پرو پارٹنر تصدیق اور دستاویزات کا جائزہ')}
                  </h1>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {tr(
                      lang,
                      'Inspect submitted CNIC, driving licence, vehicle documents, and reference contacts before approval.',
                      'منظوری سے قبل شناختی کارڈ، ڈرائیونگ لائسنس، گاڑی کی دستاویزات اور ریفرنس نمبر کی تصدیق کریں۔'
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isVerifiedSuperAdminCloud ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {tr(lang, 'Cloud Sync Active', 'کلاؤڈ سنک فعال ہے')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={syncingCloud}
                      onClick={handleSyncCloudPartners}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-bold hover:bg-zinc-800 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? 'animate-spin' : ''}`} />
                      {tr(lang, 'Sync Cloud Docs', 'کلاؤڈ دستاویزات سنک کریں')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => void loadAll({ includeCloud: true, forceCloud: true })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-700 text-xs font-semibold hover:bg-zinc-50 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-ds-gold' : ''}`} />
                    {isRefreshing ? tr(lang, 'Refreshing...', 'ریفریش...') : tr(lang, 'Refresh', 'تازہ کریں')}
                  </button>
                </div>
              </div>

              {/* Super Admin Strict Driver KYC & Online Lock ON/OFF Control */}
              {(() => {
                const strictVerifyOn =
                  settings.strict_driver_verification_enabled !== undefined
                    ? settings.strict_driver_verification_enabled !== '0'
                    : currentUiControls.strictDriverVerificationEnabled !== false;
                return (
                  <div
                    className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs ${
                      strictVerifyOn
                        ? 'border-blue-300 bg-blue-50/75'
                        : 'border-zinc-300 bg-zinc-50/80'
                    }`}
                  >
                    <div className="space-y-0.5 max-w-2xl">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className={`w-4 h-4 ${strictVerifyOn ? 'text-blue-700' : 'text-zinc-600'}`} />
                        <span className="font-bold text-sm text-ds-text">
                          {tr(
                            lang,
                            'Strict Driver KYC & Online Gate',
                            'سخت ڈرائیور ویریفیکیشن اور آن لائن پابندی'
                          )}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-ds-2xs font-mono font-bold uppercase ${
                            strictVerifyOn ? 'bg-blue-700 text-white' : 'bg-zinc-600 text-white'
                          }`}
                        >
                          {strictVerifyOn ? tr(lang, 'STRICT ON', 'سخت پابندی آن') : tr(lang, 'NORMAL (OFF)', 'نارمل (آف)')}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-700">
                        {strictVerifyOn
                          ? tr(
                              lang,
                              'When ON: tapping Online sends unverified drivers straight to step-by-step KYC (Live Face Selfie, Front/Back CNIC, Licence, Vehicle Book & Vehicle Photos) — no skipping.',
                              'آن ہونے پر: غیر تصدیق شدہ ڈرائیور آن لائن بٹن دباتے ہی سیدھا دستاویزات پر چلا جائے گا — واضح چہرہ سیلفی، شناختی کارڈ فرنٹ/بیک، لائسنس اور گاڑی کی تصدیق کے بغیر آن لائن نہیں ہو سکے گا۔'
                            )
                          : tr(
                              lang,
                              'When OFF (Normal Mode): drivers can go Online and upload documents flexibly without strict camera/Online locks.',
                              'بند ہونے پر (نارمل موڈ): ڈرائیور آسانی سے آن لائن ہو سکیں گے اور مرحلہ وار سخت لاک ہٹا دیا گیا ہے۔'
                            )}
                      </p>
                    </div>
                    <AdminSlidingToggle
                      checked={strictVerifyOn}
                      disabled={savingStrictVerifyDocs}
                      onLabel={tr(lang, 'ON', 'آن')}
                      offLabel={tr(lang, 'OFF', 'آف')}
                      onToggle={() => void handleToggleStrictDriverVerification(!strictVerifyOn)}
                    />
                  </div>
                );
              })()}

              {/* Manual Admin-Only Verification Policy Banner */}
              <div className="rounded-2xl border border-amber-300 bg-amber-50/75 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-700" />
                    <span className="font-bold text-sm text-ds-text">
                      {tr(
                        lang,
                        'Admin-Only Driver Verification Lock',
                        'صرف ایڈمن کی جانب سے ڈرائیور ویریفیکیشن'
                      )}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-ds-2xs font-mono font-bold uppercase bg-amber-700 text-white">
                      {tr(lang, 'MANUAL ONLY', 'صرف ایڈمن آن کرے گا')}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-700">
                    {tr(
                      lang,
                      'No driver receives a Verified badge automatically. Slide the Verified toggle right (ON) on any driver card below to verify, or slide left (OFF) to revoke.',
                      'کوئی بھی ڈرائیور خود بخود ویریفائیڈ نہیں ہو گا۔ ہر ڈرائیور کارڈ پر موجود ویریفائیڈ سلائیڈ بٹن دائیں (ON) کرنے پر ہی ویریفائیڈ بیج لگے گا، اور بائیں (OFF) کرنے پر ہٹ جائے گا۔'
                    )}
                  </p>
                </div>
              </div>

              {/* Super Admin Police Character Certificate Requirement ON/OFF Control */}
              {(() => {
                const charCertOn =
                  settings.character_certificate_required !== undefined
                    ? settings.character_certificate_required === '1'
                    : currentUiControls.characterCertificateRequired === true;
                return (
                  <div
                    className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs ${
                      charCertOn
                        ? 'border-indigo-300 bg-indigo-50/75'
                        : 'border-zinc-300 bg-zinc-50/80'
                    }`}
                  >
                    <div className="space-y-0.5 max-w-2xl">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className={`w-4 h-4 ${charCertOn ? 'text-indigo-700' : 'text-zinc-600'}`} />
                        <span className="font-bold text-sm text-ds-text">
                          {tr(
                            lang,
                            'Police Character Certificate Requirement',
                            'پولیس کریکٹر سرٹیفیکیٹ (کریکٹر سرٹیفیکیٹ بٹن)'
                          )}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-ds-2xs font-mono font-bold uppercase ${
                            charCertOn ? 'bg-indigo-700 text-white' : 'bg-zinc-600 text-white'
                          }`}
                        >
                          {charCertOn ? tr(lang, 'REQUIRED (ON)', 'لازمی (آن)') : tr(lang, 'OPTIONAL (OFF)', 'اختیاری (آف)')}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-700">
                        {charCertOn
                          ? tr(
                              lang,
                              'When ON: drivers MUST upload and verify their Police Character Certificate before final submission & going Online.',
                              'آن ہونے پر: ہر ڈرائیور کو رجسٹریشن مکمل کرنے اور آن لائن ہونے کے لیے پولیس کریکٹر سرٹیفیکیٹ اپلوڈ کرنا لازمی ہے۔'
                            )
                          : tr(
                              lang,
                              'When OFF (Default): Character Certificate is optional — drivers can register & go Online smoothly, and you can turn this ON anytime later.',
                              'آف ہونے پر (نارمل): کریکٹر سرٹیفیکیٹ اختیاری ہے — جب ضرورت ہو تب آپ یہاں سے ایک بٹن دبا کر لازمی (ON) کر سکتے ہیں۔'
                            )}
                      </p>
                    </div>
                    <AdminSlidingToggle
                      checked={charCertOn}
                      disabled={savingCharCertToggle}
                      onLabel={tr(lang, 'ON', 'آن')}
                      offLabel={tr(lang, 'OFF', 'آف')}
                      onToggle={() => void handleToggleCharacterCertificateRequired(!charCertOn)}
                    />
                  </div>
                );
              })()}

              {/* Filter Tabs + Captain Quick Search */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-zinc-200 w-fit text-xs font-semibold">
                  {[
                    { id: 'all' as const, label: tr(lang, `All (${partners.length})`, `تمام (${partners.length})`) },
                    {
                      id: 'pending' as const,
                      label: tr(
                        lang,
                        `Pending (${partners.filter(isPartnerPending).length})`,
                        `زیرِ غور (${partners.filter(isPartnerPending).length})`
                      ),
                    },
                    {
                      id: 'approved' as const,
                      label: tr(
                        lang,
                        `Approved (${partners.filter((p) => p.verification_status === 'approved').length})`,
                        `منظور شدہ (${partners.filter((p) => p.verification_status === 'approved').length})`
                      ),
                    },
                    {
                      id: 'other' as const,
                      label: tr(
                        lang,
                        `Rejected / Suspended (${partners.filter((p) => ['rejected', 'suspended'].includes(p.verification_status)).length})`,
                        `مسترد / معطل (${partners.filter((p) => ['rejected', 'suspended'].includes(p.verification_status)).length})`
                      ),
                    },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPartnerFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg transition-colors ${
                        partnerFilter === f.id
                          ? 'bg-ds-gold text-ds-text font-bold'
                          : 'text-zinc-600 hover:bg-zinc-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={partnerSearchQuery}
                    onChange={(e) => setPartnerSearchQuery(e.target.value)}
                    placeholder={tr(lang, 'Search Driver ID, name, phone, plate...', 'ڈرائیور آئی ڈی، نام، فون یا نمبر پلیٹ تلاش کریں...')}
                    className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs text-ds-text w-64 focus:outline-none focus:border-ds-gold"
                  />
                  {partnerSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setPartnerSearchQuery('')}
                      className="px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-bold text-zinc-600 hover:bg-zinc-50"
                    >
                      {tr(lang, 'Clear', 'صاف کریں')}
                    </button>
                  )}
                </div>
              </div>

              {filteredPartners.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center space-y-2">
                  <p className="text-sm font-semibold text-zinc-700">
                    {tr(lang, 'No Pro Partner applications found in this view.', 'اس حصے میں ابھی کوئی پارٹنر درخواست موجود نہیں۔')}
                  </p>
                  {!isVerifiedSuperAdminCloud && (
                    <p className="text-xs text-zinc-500">
                      {tr(
                        lang,
                        'Tip: Click "Sync Cloud Docs" above with prorider.pk786@gmail.com to fetch online cloud submissions.',
                        'کلاؤڈ سے درخواستیں دیکھنے کے لیے اوپر "کلاؤڈ دستاویزات سنک کریں" پر کلک کریں۔'
                      )}
                    </p>
                  )}
                </div>
              ) : (
                <VirtualWindowList
                  items={filteredPartners}
                  initialCount={15}
                  stepCount={15}
                  className="space-y-4"
                  getKey={(p) => p.user_id}
                  loadMoreLabel={tr(lang, 'Load more partners', 'مزید پارٹنرز دکھائیں')}
                  renderItem={(p) => {
                    const docsList = Array.isArray(p.documents) ? p.documents : [];
                    const servicesList = Array.isArray(p.service_eligibility) ? p.service_eligibility : [];
                    const statusColor =
                      p.verification_status === 'approved'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : ['under_review', 'documents_pending'].includes(p.verification_status)
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : p.verification_status === 'rejected' || p.verification_status === 'suspended'
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-zinc-100 border-zinc-200 text-zinc-700';

                    return (
                      <div key={p.user_id} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-lg font-bold text-ds-text">{p.full_name}</span>
                              {p.verification_status === 'approved' && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  try {
                                    void navigator.clipboard.writeText(String(p.user_id || ''));
                                    toast.success(tr(lang, `Copied ID: ${p.user_id}`, `آئی ڈی کاپی ہو گئی: ${p.user_id}`));
                                  } catch {
                                    // ignore clipboard errors
                                  }
                                }}
                                title={tr(lang, 'Click to copy Driver ID', 'ڈرائیور آئی ڈی کاپی کریں')}
                                className="px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-amber-100 border border-zinc-300 text-[11px] font-mono font-bold text-ds-text cursor-pointer"
                              >
                                ID: {p.user_id}
                              </button>
                              {p.email && <span className="text-xs text-zinc-500 font-mono">({p.email})</span>}
                            </div>
                            <div className="text-xs text-zinc-600 font-mono flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span>
                                <strong>{tr(lang, 'Mobile:', 'موبائل:')}</strong> {p.phone || '—'}
                              </span>
                              {p.reference_phone && (
                                <span className="inline-flex items-center gap-1 text-amber-800">
                                  <PhoneCall className="w-3 h-3" />
                                  <strong>{tr(lang, 'Reference:', 'ریفرنس:')}</strong> {p.reference_phone}
                                </span>
                              )}
                              <span>
                                <strong>{tr(lang, 'City:', 'شہر:')}</strong> {p.operating_city || '—'}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-600 font-mono flex flex-wrap items-center gap-x-3 gap-y-1">
                              {p.father_name && (
                                <span>
                                  <strong>{tr(lang, 'Father:', 'ولدیت:')}</strong> {p.father_name}
                                </span>
                              )}
                              <span>
                                <strong>{tr(lang, 'CNIC:', 'شناختی کارڈ:')}</strong> {p.cnic_number || 'N/A'}
                                {p.cnic_issue_date ? ` (${tr(lang, 'Iss:', 'اجرا:')} ${p.cnic_issue_date})` : ''}
                                {p.cnic_expiry ? ` (${tr(lang, 'Exp:', 'میعاد:')} ${p.cnic_expiry})` : ''}
                              </span>
                              <span>
                                <strong>{tr(lang, 'Licence:', 'لائسنس:')}</strong> {p.licence_number || 'N/A'}
                                {p.licence_expiry ? ` (${tr(lang, 'Exp:', 'میعاد:')} ${p.licence_expiry})` : ''}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-600">
                              {tr(lang, 'Vehicle:', 'گاڑی:')} <strong>{p.vehicle_name || 'N/A'}</strong> (
                              {p.vehicle_number || tr(lang, 'No Plate', 'نمبر پلیٹ نہیں')} · {p.seating_capacity || 4}{' '}
                              {tr(lang, 'seats', 'سیٹیں')} · {p.fuel_type || 'Petrol'}) ·{' '}
                              {tr(lang, 'Services:', 'سروسز:')} {servicesList.join(', ') || 'pick_and_drop'}
                              {p.owner_name ? ` · ${tr(lang, 'Owner:', 'مالک:')} ${p.owner_name}` : ''}
                              {p.tax_paid_status ? ` · ${tr(lang, 'Tax:', 'ٹیکس:')} ${p.tax_paid_status}` : ''}
                              {p.tax_due_date ? ` (${p.tax_due_date})` : ''}
                            </div>
                            <CaptainTierProgressBar
                              completedTrips={p.completed_trips_count ?? 0}
                              avgRating={p.avg_rating ?? null}
                              ratingCount={p.rating_count ?? 0}
                              lang={lang}
                              compact
                              className="mt-2 max-w-md"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-xs font-bold">
                              {tr(lang, 'Wallet:', 'والیٹ:')} Rs. {Number(p.wallet_balance_pkr || 0).toLocaleString()}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const selfieDoc = docsList.find((d: any) => d.doc_type === 'profile_photo');
                                setQrModalDriver({
                                  id: p.user_id,
                                  fullName: p.full_name,
                                  fatherName: p.father_name,
                                  phone: p.phone,
                                  referencePhone: p.reference_phone,
                                  email: p.email,
                                  cnicNumber: p.cnic_number,
                                  cnicExpiry: p.cnic_expiry,
                                  licenceNumber: p.licence_number,
                                  licenceExpiry: p.licence_expiry,
                                  city: p.operating_city || p.city,
                                  operatingArea: p.operating_area,
                                  vehicleCategoryId: p.vehicle_category_id,
                                  vehicleName: p.vehicle_name,
                                  vehicleNumber: p.vehicle_number,
                                  seatingCapacity: p.seating_capacity,
                                  fuelType: p.fuel_type,
                                  ownerName: p.owner_name,
                                  services: servicesList,
                                  avatarUrl: p.avatar_url || selfieDoc?.file_data_url || '',
                                  verificationStatus: p.verification_status,
                                  completedTrips: p.completed_trips_count ?? 0,
                                  avgRating: p.avg_rating ?? null,
                                  ratingCount: p.rating_count ?? 0,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ds-obsidian text-ds-gold-bright border border-ds-gold/50 text-xs font-bold hover:bg-zinc-800 cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>{tr(lang, 'Generate QR Pass', 'کیو آر کارڈ بنائیں')}</span>
                            </button>
                            {p.cloud_uid &&
                              ['under_review', 'documents_pending', 'incomplete'].includes(
                                p.cloud_verification_status
                              ) &&
                              p.verification_status === 'approved' && (
                                <span className="px-3 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-mono text-xs font-bold">
                                  {tr(lang, 'Cloud Pending — Tap Approve', 'کلاؤڈ اپروول باقی — منظور کریں')}
                                </span>
                              )}
                            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-zinc-200 bg-zinc-50">
                              <span className="text-[11px] font-bold text-zinc-700">
                                {tr(lang, 'Verified', 'ویریفائیڈ')}
                              </span>
                              <AdminSlidingToggle
                                checked={p.verification_status === 'approved'}
                                disabled={verifyingPartnerId === p.user_id}
                                size="sm"
                                onLabel={tr(lang, 'ON', 'آن')}
                                offLabel={tr(lang, 'OFF', 'آف')}
                                title={tr(
                                  lang,
                                  'Slide right (ON) to verify driver, slide left (OFF) to revoke verified badge',
                                  'ویریفائی کرنے کے لیے دائیں (ON) اور ہٹانے کے لیے بائیں (OFF) سلائیڈ کریں'
                                )}
                                onToggle={() => {
                                  const nextStatus =
                                    p.verification_status === 'approved' ? 'under_review' : 'approved';
                                  void reviewPartner(
                                    p.user_id,
                                    nextStatus,
                                    nextStatus === 'approved' && Boolean(p.pending_vehicle_review),
                                    p.cloud_uid,
                                    p.email
                                  );
                                }}
                              />
                            </div>
                            <span className={`px-3 py-1 rounded-lg border font-mono text-xs font-bold uppercase ${statusColor}`}>
                              {trVerificationStatus(lang, p.verification_status)}
                            </span>
                          </div>
                        </div>

                        {/* Automated AI Document & Vehicle Category Audit Log */}
                        {p.ai_verification && (() => {
                          const ai = p.ai_verification;
                          const isAutoOk = ai.status === 'AUTO_APPROVED';
                          return (
                            <div
                              className={`rounded-xl border px-3.5 py-3 text-xs space-y-2 ${
                                isAutoOk
                                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                                  : 'border-amber-300 bg-amber-50/80 text-amber-950'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 font-bold">
                                  <ShieldCheck className={`w-4 h-4 ${isAutoOk ? 'text-emerald-600' : 'text-amber-600'}`} />
                                  <span>{tr(lang, 'AI Verification Log', 'AI تصدیق ریکارڈ')}</span>
                                  <span className="px-2 py-0.5 rounded-md bg-white border border-black/10 font-mono text-ds-2xs">
                                    {tr(lang, 'Locked:', 'لاک:')} {ai.assigned_category}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md bg-white border border-black/10 font-mono text-ds-2xs">
                                    {Math.round(Number(ai.confidence_score || 0) * 100)}%
                                  </span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-md font-mono text-ds-2xs font-bold uppercase ${
                                    isAutoOk ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
                                  }`}
                                >
                                  {ai.status}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-ds-micro font-mono">
                                <div>
                                  <span className="opacity-70">Detected:</span>{' '}
                                  <strong>{[ai.make, ai.model, ai.year].filter(Boolean).join(' ') || ai.vehicle_type}</strong>
                                  {ai.engine_cc ? ` (${ai.engine_cc}cc)` : ''}
                                </div>
                                <div>
                                  <span className="opacity-70">Plate Doc/Photo:</span>{' '}
                                  <strong>
                                    {ai.plate_number_doc || '—'} / {ai.plate_number_photo || '—'}
                                  </strong>{' '}
                                  <span className={ai.plate_match ? 'text-emerald-700' : 'text-rose-700'}>
                                    ({ai.plate_match ? 'MATCH' : 'MISMATCH'})
                                  </span>
                                </div>
                                <div>
                                  <span className="opacity-70">Visual Model:</span>{' '}
                                  <strong className={ai.visual_model_match ? 'text-emerald-700' : 'text-rose-700'}>
                                    {ai.visual_model_match ? 'MATCH' : 'MISMATCH'}
                                  </strong>
                                </div>
                                <div>
                                  <span className="opacity-70">License:</span>{' '}
                                  <strong className={ai.license_valid ? 'text-emerald-700' : 'text-rose-700'}>
                                    {ai.license_valid ? 'VALID' : 'EXPIRED/CHECK'}
                                  </strong>
                                  {ai.license_expiry_date ? ` (${ai.license_expiry_date})` : ''}
                                </div>
                              </div>
                              {Array.isArray(ai.flags) && ai.flags.length > 0 && (
                                <div className="text-ds-micro font-mono bg-white/80 rounded-lg border border-amber-200 px-2.5 py-1.5 text-amber-900">
                                  <strong>Flags:</strong> {ai.flags.join(' · ')}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Lower Category / Free Picker Control Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ds-gold/30 bg-ds-surface-warm px-3.5 py-2.5 text-xs">
                          <div>
                            <div className="font-bold text-ds-text">
                              {tr(lang, 'Lower Category Rides (Free Picker Mode)', 'لو کیٹگری رائیڈز قبول کرنے کا اختیار')}
                            </div>
                            <div className="text-ds-micro text-zinc-600">
                              {tr(
                                lang,
                                'Allow this higher-tier vehicle to also receive Economy/lower category ride requests.',
                                'بڑی/پریمیم گاڑی کو چھوٹی کیٹیگری کی سواریاں بھی بھجوائیں۔'
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={togglingLowerPartnerId === p.user_id}
                            onClick={async () => {
                              const nextVal = !(p.accept_lower_categories === 1);
                              setTogglingLowerPartnerId(p.user_id);
                              try {
                                await runAdminApi(() =>
                                  apiRequest(`/api/admin/partners/${p.user_id}/preferences`, {
                                    method: 'PATCH',
                                    role: 'admin',
                                    body: { acceptLowerCategories: nextVal },
                                  })
                                );
                                setPartners((prev) =>
                                  prev.map((item) =>
                                    item.user_id === p.user_id
                                      ? { ...item, accept_lower_categories: nextVal ? 1 : 0 }
                                      : item
                                  )
                                );
                                toast.success(
                                  nextVal
                                    ? tr(lang, `Enabled lower-category rides for ${p.full_name}.`, `${p.full_name} کے لیے لو کیٹگری رائیڈز آن کر دی گئیں۔`)
                                    : tr(lang, `Disabled lower-category rides for ${p.full_name}.`, `${p.full_name} کے لیے لو کیٹگری رائیڈز بند کر دی گئیں۔`)
                                );
                              } catch (err: any) {
                                toast.error(err?.message || tr(lang, 'Failed to update partner preference.', 'ترجیح اپڈیٹ نہ ہو سکی۔'));
                              } finally {
                                setTogglingLowerPartnerId(null);
                              }
                            }}
                            className={`px-3.5 py-1.5 rounded-xl font-bold text-ds-micro border transition-colors ${
                              p.accept_lower_categories === 1
                                ? 'bg-emerald-600 text-white border-emerald-700'
                                : 'bg-white text-zinc-700 border-zinc-300 hover:border-ds-gold'
                            }`}
                          >
                            {togglingLowerPartnerId === p.user_id
                              ? '...'
                              : p.accept_lower_categories === 1
                              ? tr(lang, 'Enabled (ON)', 'آن ہے ✓')
                              : tr(lang, 'Disabled (OFF)', 'آف ہے')}
                          </button>
                        </div>

                        {docsList.length > 0 || Number(p.docs_count || 0) > 0 ? (
                          <div className="space-y-2">
                            {docsList.some((d: any) => !d.file_data_url && d.has_file) ||
                            (docsList.length === 0 && Number(p.docs_count || 0) > 0 && !loadedPartnerDocsIds[p.user_id]) ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs">
                                <span className="text-zinc-600">
                                  {tr(
                                    lang,
                                    `${Math.max(docsList.length, Number(p.docs_count || 0))} document(s) attached — load photos to inspect full images.`,
                                    `${Math.max(docsList.length, Number(p.docs_count || 0))} دستاویزات موجود ہیں — تصاویر دیکھنے کے لیے لوڈ کریں۔`
                                  )}
                                </span>
                                <button
                                  type="button"
                                  disabled={partnerDocsLoadingId === p.user_id}
                                  onClick={() => void hydratePartnerDocuments(p)}
                                  className="px-3 py-1 rounded-lg bg-ds-obsidian text-ds-gold-bright font-bold text-ds-micro hover:bg-zinc-800 disabled:opacity-60"
                                >
                                  {partnerDocsLoadingId === p.user_id
                                    ? tr(lang, 'Loading...', 'لوڈ ہو رہا ہے...')
                                    : tr(lang, 'Load Document Photos', 'دستاویزات کی تصاویر لوڈ کریں')}
                                </button>
                              </div>
                            ) : null}
                            {docsList.length > 0 && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                                {docsList.map((doc: any) => {
                                  const isPdf = String(doc.file_data_url || '').startsWith('data:application/pdf');
                                  const labelText = String(doc.doc_type || 'document').replaceAll('_', ' ');
                                  return (
                                    <button
                                      key={doc.id || doc.doc_type}
                                      type="button"
                                      onClick={async () => {
                                        let targetDoc = doc;
                                        if (!targetDoc.file_data_url) {
                                          const hydrated = await hydratePartnerDocuments(p);
                                          const found = hydrated.find((x: any) => x.doc_type === doc.doc_type);
                                          if (found) targetDoc = found;
                                        }
                                        if (!targetDoc.file_data_url) {
                                          toast.warning(
                                            tr(lang, 'Document image could not be loaded.', 'دستاویز کی تصویر لوڈ نہ ہو سکی۔')
                                          );
                                          return;
                                        }
                                        setPreviewDoc({
                                          title: labelText.toUpperCase(),
                                          dataUrl: targetDoc.file_data_url,
                                          fileName: targetDoc.file_name,
                                          partnerName: p.full_name,
                                          status: targetDoc.status,
                                          expiryDate: targetDoc.expiry_date,
                                        });
                                      }}
                                      className="group text-start rounded-xl border border-zinc-200 p-2 space-y-1.5 text-ds-micro hover:border-ds-gold hover:bg-amber-50/40 transition-colors"
                                    >
                                      <div className="relative w-full h-24 rounded-lg overflow-hidden bg-zinc-100 flex items-center justify-center">
                                        {isPdf ? (
                                          <div className="flex flex-col items-center justify-center text-zinc-600 gap-1">
                                            <FileText className="w-7 h-7 text-ds-gold-deep" />
                                            <span className="text-ds-2xs font-bold">PDF</span>
                                          </div>
                                        ) : doc.file_data_url ? (
                                          <img
                                            src={doc.file_data_url}
                                            alt={labelText}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <div className="flex flex-col items-center justify-center text-zinc-500 gap-1">
                                            <Eye className="w-5 h-5 text-ds-gold-deep" />
                                            <span className="text-ds-2xs font-semibold">
                                              {tr(lang, 'Tap to View', 'دیکھیں')}
                                            </span>
                                          </div>
                                        )}
                                        <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                          <Eye className="w-5 h-5" />
                                        </span>
                                      </div>
                                      <div className="font-semibold capitalize truncate text-ds-text">{labelText}</div>
                                      <div className="flex items-center justify-between text-ds-2xs text-zinc-500 uppercase">
                                        <span>{doc.status || 'pending'}</span>
                                        {doc.expiry_date && <span className="font-mono">{doc.expiry_date}</span>}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-500">
                            {tr(lang, 'No document photos uploaded yet.', 'ابھی تک کوئی دستاویز اپلوڈ نہیں کی گئی۔')}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100">
                          <input
                            placeholder={tr(lang, 'Admin review notes (optional)...', 'ایڈمن کے ریویو نوٹس (اختیاری)...')}
                            value={partnerNotes[p.user_id] ?? p.admin_notes ?? ''}
                            onChange={(e) => setPartnerNotes((n) => ({ ...n, [p.user_id]: e.target.value }))}
                            className="flex-1 min-w-[12.5rem] px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => reviewPartner(p.user_id, 'approved', Boolean(p.pending_vehicle_review), p.cloud_uid, p.email)}
                            className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                          >
                            {tr(lang, 'Approve Partner', 'پارٹنر منظور کریں')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await runAdminApi(() =>
                                  apiRequest(`/api/admin/partners/${p.user_id}/wallet`, {
                                    method: 'POST',
                                    role: 'admin',
                                    body: {
                                      amountPkr: 1000,
                                      type: 'credit',
                                      note: 'Super Admin Partner Wallet Top-Up (+Rs. 1,000)',
                                    },
                                  })
                                );
                              } catch (walletErr) {
                                if (!isNotFoundOrOfflineError(walletErr)) {
                                  toast.error(
                                    walletErr instanceof Error
                                      ? walletErr.message
                                      : tr(lang, 'Wallet update failed.', 'والیٹ اپڈیٹ نہ ہو سکا۔')
                                  );
                                  return;
                                }
                              }
                              const cloudCredited = await creditUserWalletInFirestore({
                                targetUid: p.cloud_uid || p.user_id,
                                role: 'partner',
                                amountPkr: 1000,
                                adminNote: 'Super Admin Direct Top-Up (+Rs. 1,000)',
                                fallbackEmail: p.email,
                              }).catch(() => false);
                              writeSharedLocalPartnerUpdate(p.user_id, { wallet_delta_pkr: 1000 });
                              setPartners((prev) =>
                                prev.map((item) =>
                                  item.user_id === p.user_id
                                    ? { ...item, wallet_balance_pkr: Number(item.wallet_balance_pkr || 0) + 1000 }
                                    : item
                                )
                              );
                              toast.success(
                                tr(
                                  lang,
                                  `Added Rs. 1,000 to ${p.full_name}'s wallet.`,
                                  `${p.full_name} کے والیٹ میں 1,000 روپے شامل کر دیے گئے۔`
                                )
                              );
                              if (!cloudCredited && !isVerifiedSuperAdminCloud) {
                                toast.warning(
                                  tr(
                                    lang,
                                    'Connect PRO RIDER Cloud Sync (prorider.pk786@gmail.com) so this balance reflects immediately on the driver mobile.',
                                    'ڈرائیور کے موبائل پر فوری بیلنس بھیجنے کے لیے اوپر "پرو رائیڈر کلاؤڈ سنک" کنیکٹ کریں۔'
                                  )
                                );
                              }
                              await loadAll();
                            }}
                            className="px-3.5 py-2 rounded-xl bg-ds-gold text-ds-text text-xs font-bold hover:bg-ds-gold-soft"
                          >
                            {tr(lang, '+ Top Up Rs. 1,000', '+ 1,000 روپے والیٹ')}
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewPartner(p.user_id, 'rejected', false, p.cloud_uid, p.email)}
                            className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
                          >
                            {tr(lang, 'Reject', 'مسترد کریں')}
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewPartner(p.user_id, 'suspended', false, p.cloud_uid, p.email)}
                            className="px-4 py-2 rounded-xl border border-zinc-300 text-xs font-bold hover:bg-zinc-50"
                          >
                            {tr(lang, 'Suspend', 'معطل کریں')}
                          </button>
                        </div>
                      </div>
                    );
                  }}
                />
              )}
            </div>
          );
        })()}

        {/* Fleet Management (Add genuine original photos, edit, delete, tariffs, enable/disable) */}
        {tab === 'fleet' && (() => {
          const disabledSet = new Set(
            String(currentUiControls.disabledFleetIdsCsv || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          );
          const effectiveFleet =
            fleet.length > 0
              ? fleet
              : DEFAULT_PUBLIC_CONFIG.fleet.map((f) => ({
                  ...f,
                  is_active: disabledSet.has(f.id) ? 0 : 1,
                }));
          return (
            <FleetManagementTab
              fleet={effectiveFleet}
              settings={settings}
              uiControls={currentUiControls}
              lang={lang}
              onReload={async () => {
                await loadAll();
                await onRefreshConfig?.();
                window.dispatchEvent(new Event('pr:refresh-config'));
              }}
              onSyncDisabledFleetIds={async (disabledCsv) => {
                const nowTs = Date.now();
                const nextUiControls = {
                  ...currentUiControls,
                  disabledFleetIdsCsv: disabledCsv,
                };
                try {
                  await runAdminApi(() =>
                    apiRequest('/api/admin/theme', {
                      method: 'PUT',
                      role: 'admin',
                      body: {
                        themeId: adminDefaultConfig.themeId,
                        homeLayout: adminDefaultConfig.homeLayout,
                        authLayout: adminDefaultConfig.authLayout,
                        forceGlobal: true,
                        uiControls: nextUiControls,
                      },
                    })
                  );
                } catch {
                  // Continue to Firestore + local live sync even in serverless Vercel mode
                }
                await savePublicLayoutConfigToFirestore({
                  themeId: adminDefaultConfig.themeId,
                  homeLayout: adminDefaultConfig.homeLayout,
                  authLayout: adminDefaultConfig.authLayout,
                  forceGlobal: true,
                  clientUpdatedAtMs: nowTs,
                  uiControls: nextUiControls,
                }).catch(() => false);
                window.dispatchEvent(
                  new CustomEvent('pr:apply-local-config', {
                    detail: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      updatedAt: nowTs,
                      uiControls: nextUiControls,
                    },
                  })
                );
              }}
              onSyncInstantCommissionControls={async (payload) => {
                const nowTs = Date.now();
                const nextUiControls = {
                  ...currentUiControls,
                  instantCommissionEnabled: payload.instantCommissionEnabled,
                  instantCommissionPct: payload.instantCommissionPct,
                  instantCommissionFleetMap: payload.instantCommissionFleetMap,
                };
                try {
                  await runAdminApi(() =>
                    apiRequest('/api/admin/theme', {
                      method: 'PUT',
                      role: 'admin',
                      body: {
                        themeId: adminDefaultConfig.themeId,
                        homeLayout: adminDefaultConfig.homeLayout,
                        authLayout: adminDefaultConfig.authLayout,
                        forceGlobal: true,
                        uiControls: nextUiControls,
                      },
                    })
                  );
                } catch {
                  // Continue to Firestore + local live sync even in serverless mode
                }
                await savePublicLayoutConfigToFirestore({
                  themeId: adminDefaultConfig.themeId,
                  homeLayout: adminDefaultConfig.homeLayout,
                  authLayout: adminDefaultConfig.authLayout,
                  forceGlobal: true,
                  clientUpdatedAtMs: nowTs,
                  uiControls: nextUiControls,
                }).catch(() => false);
                window.dispatchEvent(
                  new CustomEvent('pr:apply-local-config', {
                    detail: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      updatedAt: nowTs,
                      uiControls: nextUiControls,
                    },
                  })
                );
              }}
              onShowToast={(msg: string, type?: ToastType) =>
                toast.show(msg, { type: type ?? inferToastType(msg) })
              }
            />
          );
        })()}

        {/* Fare Management (Base fares, per-km rates, extra stops, waiting, multipliers, negotiation bounds) */}
        {tab === 'fares' && (
          <FareManagementTab
            fleet={fleet}
            settings={settings}
            uiControls={currentUiControls}
            lang={lang}
            onSyncInstantCommissionControls={async (payload) => {
              const nowTs = Date.now();
              const nextUiControls = {
                ...currentUiControls,
                instantCommissionEnabled: payload.instantCommissionEnabled,
                instantCommissionPct: payload.instantCommissionPct,
              };
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      uiControls: nextUiControls,
                    },
                  })
                );
              } catch {
                // ignore
              }
              await savePublicLayoutConfigToFirestore({
                themeId: adminDefaultConfig.themeId,
                homeLayout: adminDefaultConfig.homeLayout,
                authLayout: adminDefaultConfig.authLayout,
                forceGlobal: true,
                clientUpdatedAtMs: nowTs,
                uiControls: nextUiControls,
              }).catch(() => false);
              window.dispatchEvent(
                new CustomEvent('pr:apply-local-config', {
                  detail: {
                    themeId: adminDefaultConfig.themeId,
                    homeLayout: adminDefaultConfig.homeLayout,
                    authLayout: adminDefaultConfig.authLayout,
                    forceGlobal: true,
                    updatedAt: nowTs,
                    uiControls: nextUiControls,
                  },
                })
              );
            }}
            onSyncMonthlyMinLocks={async (locks) => {
              const nowTs = Date.now();
              const nextUiControls = {
                ...currentUiControls,
                monthlyPickDropMinLocks: locks,
              };
              try {
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      uiControls: nextUiControls,
                    },
                  })
                );
              } catch {
                // Continue to Firestore + local live sync even in serverless mode
              }
              await savePublicLayoutConfigToFirestore({
                themeId: adminDefaultConfig.themeId,
                homeLayout: adminDefaultConfig.homeLayout,
                authLayout: adminDefaultConfig.authLayout,
                forceGlobal: true,
                clientUpdatedAtMs: nowTs,
                uiControls: nextUiControls,
              }).catch(() => false);
              window.dispatchEvent(
                new CustomEvent('pr:apply-local-config', {
                  detail: {
                    themeId: adminDefaultConfig.themeId,
                    homeLayout: adminDefaultConfig.homeLayout,
                    authLayout: adminDefaultConfig.authLayout,
                    forceGlobal: true,
                    updatedAt: nowTs,
                    uiControls: nextUiControls,
                  },
                })
              );
            }}
            onReload={async () => {
              await loadAll();
              await onRefreshConfig?.();
            }}
            onShowToast={(msg: string, type?: ToastType) =>
              toast.show(msg, { type: type ?? inferToastType(msg) })
            }
          />
        )}

        {/* Passenger Management (Accounts, wallet balances, trips, verify/suspend controls) */}
        {tab === 'passengers' && (
          <PassengerManagementTab
            passengers={passengers}
            lang={lang}
            onReload={loadAll}
            onShowToast={(msg: string, type?: ToastType) =>
              toast.show(msg, { type: type ?? inferToastType(msg) })
            }
          />
        )}

        {/* Live Bookings & Official PDF Invoices */}
        {tab === 'bookings' && (
          <BookingsManagementTab
            bookings={bookings}
            partners={partners}
            initialSelectedBookingId={selectedBookingIdForConsole}
            onClearInitialSelected={() => setSelectedBookingIdForConsole(null)}
            settings={settings}
            lang={lang}
            onReload={loadAll}
            onUpdatePolicySettings={async (patch: Record<string, string>) => {
              await apiRequest('/api/admin/settings', {
                method: 'PUT',
                role: 'admin',
                body: patch,
              });
              setSettings((prev) => ({ ...prev, ...patch }));
              await onRefreshConfig?.();
            }}
            onClearAllRides={async () => {
              await apiRequest('/api/admin/bookings/clear-all', {
                method: 'DELETE',
                role: 'admin',
              }).catch(() => null);
              await adminClearAllRidesInFirestore().catch(() => 0);
              purgeAllLocalRidesCache();
              setBookings([]);
              setOverview((ovPrev: any) =>
                ovPrev
                  ? {
                      ...ovPrev,
                      kpis: {
                        ...(ovPrev.kpis || {}),
                        activeBookings: 0,
                        completedBookings: 0,
                        pendingMonthlyAppsCount: 0,
                      },
                      mapBookings: [],
                    }
                  : ovPrev
              );
              await loadAll();
            }}
            onShowToast={(msg: string, type?: ToastType) =>
              toast.show(msg, { type: type ?? inferToastType(msg) })
            }
          />
        )}

        {/* Operating Zones & Heat Map Demand */}
        {tab === 'zones' && (
          <ZonesManagementTab
            zones={zones}
            lang={lang}
            onReload={loadAll}
            onShowToast={(msg: string, type?: ToastType) =>
              toast.show(msg, { type: type ?? inferToastType(msg) })
            }
          />
        )}

        {/* 7. Schedule & Go Now Negotiation Limits */}
        {tab === 'schedule' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const nextPayControls = {
                  ...currentUiControls,
                  easypaisaNumber: (settings.easypaisa_account || currentUiControls.easypaisaNumber || '03125007782').trim(),
                  jazzcashNumber: (settings.jazzcash_account || currentUiControls.jazzcashNumber || '03145654722').trim(),
                  bankName: (settings.bank_name ?? currentUiControls.bankName ?? '').trim(),
                  bankAccountTitle: (settings.bank_account_title || currentUiControls.bankAccountTitle || 'PRO RIDER AI').trim(),
                  bankAccountNumber: (settings.bank_account_number ?? currentUiControls.bankAccountNumber ?? '').trim(),
                };
                const nowTs = Date.now();
                await runAdminApi(() =>
                  apiRequest('/api/admin/settings', {
                    method: 'PUT',
                    role: 'admin',
                    body: settings,
                  })
                ).catch((err: any) => {
                  if (!isNotFoundOrOfflineError(err)) throw err;
                });
                await runAdminApi(() =>
                  apiRequest('/api/admin/theme', {
                    method: 'PUT',
                    role: 'admin',
                    body: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      uiControls: nextPayControls,
                    },
                  })
                ).catch(() => null);
                await savePublicLayoutConfigToFirestore({
                  themeId: adminDefaultConfig.themeId,
                  homeLayout: adminDefaultConfig.homeLayout,
                  authLayout: adminDefaultConfig.authLayout,
                  forceGlobal: true,
                  clientUpdatedAtMs: nowTs,
                  uiControls: nextPayControls,
                }).catch(() => false);
                window.dispatchEvent(
                  new CustomEvent('pr:apply-local-config', {
                    detail: {
                      themeId: adminDefaultConfig.themeId,
                      homeLayout: adminDefaultConfig.homeLayout,
                      authLayout: adminDefaultConfig.authLayout,
                      forceGlobal: true,
                      updatedAt: nowTs,
                      uiControls: nextPayControls,
                      paymentAccounts: {
                        easypaisaNumber: nextPayControls.easypaisaNumber,
                        jazzcashNumber: nextPayControls.jazzcashNumber,
                        bankName: nextPayControls.bankName,
                        bankAccountTitle: nextPayControls.bankAccountTitle,
                        bankAccountNumber: nextPayControls.bankAccountNumber,
                      },
                    },
                  })
                );
                lastSettingsSaveAtRef.current = Date.now();
                settingsDirtyRef.current = false;
                try {
                  lastSettingsSigRef.current = JSON.stringify(settings);
                } catch {
                  // ignore
                }
                await onRefreshConfig?.();
                window.dispatchEvent(new Event('pr:refresh-config'));
                toast.success(tr(lang, 'Settings & Payment Accounts updated across all devices.', 'سیٹنگز اور پیمنٹ اکاؤنٹس تمام ڈیوائسز پر اپڈیٹ ہو گئے۔'));
              } catch (err: any) {
                toast.error(err?.message || tr(lang, 'Failed to update schedule limits.', 'سیٹنگز محفوظ نہیں ہو سکیں۔'));
              }
            }}
            className="max-w-2xl rounded-2xl border border-zinc-200 bg-white p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-display text-xl font-bold">{tr(lang, 'Schedule & Go Now Controls', 'شیڈول اور گو ناؤ کنٹرولز')}</h1>
              <button
                type="button"
                onClick={() => {
                  const curEnabled =
                    settings.driver_call_alert_enabled !== undefined
                      ? settings.driver_call_alert_enabled !== '0'
                      : currentUiControls.driverCallAlertEnabled !== false;
                  const cur = Number(
                    settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec || 10
                  );
                  setCallAlertDraftEnabled(curEnabled);
                  setRingDraftSec([5, 10, 15, 20].includes(cur) ? cur : 10);
                  setRingModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright border border-ds-gold text-xs font-bold hover:brightness-110"
              >
                <Timer className="w-4 h-4" />
                <span>
                  {tr(lang, 'Driver Call Timer:', 'ڈرائیور کال ٹائمر:')}{' '}
                  {settings.driver_call_alert_enabled === '0' ||
                  (settings.driver_call_alert_enabled === undefined &&
                    currentUiControls.driverCallAlertEnabled === false)
                    ? tr(lang, 'OFF', 'بند')
                    : `${
                        [5, 10, 15, 20].includes(
                          Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                        )
                          ? Number(settings.driver_ring_duration_sec || currentUiControls.driverRingDurationSec)
                          : 10
                      }s`}
                </span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Go Now Min Offer (%)', 'گو ناؤ کم از کم آفر (%)')}</label>
                <input
                  value={settings.go_now_min_offer_pct || '80'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, go_now_min_offer_pct: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Go Now Max Offer (%)', 'گو ناؤ زیادہ سے زیادہ آفر (%)')}</label>
                <input
                  value={settings.go_now_max_offer_pct || '135'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, go_now_max_offer_pct: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Schedule Default Pickup', 'شیڈول ڈیفالٹ پک اپ وقت')}</label>
                <input
                  value={settings.schedule_default_pickup || '08:00 AM'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, schedule_default_pickup: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Schedule Default Drop', 'شیڈول ڈیفالٹ ڈراپ وقت')}</label>
                <input
                  value={settings.schedule_default_drop || '05:30 PM'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, schedule_default_drop: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Schedule Rate (PKR/km)', 'شیڈول ریٹ (روپے/کلومیٹر)')}</label>
                <input
                  value={settings.schedule_rate_per_km || '38'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, schedule_rate_per_km: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Official Support WhatsApp', 'آفیشل سپورٹ واٹس ایپ')}</label>
                <input
                  value={settings.support_whatsapp || '03125007782'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, support_whatsapp: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Default Ride Bell Sound', 'ڈرائیور رائیڈ بیل ساؤنڈ')}</label>
                <select
                  value={settings.default_ride_bell_sound || 'soft_gold'}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, default_ride_bell_sound: e.target.value }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white"
                >
                  <option value="soft_gold">Soft Gold Chime (نرم گولڈ ٹون)</option>
                  <option value="classic_bell">Classic Bell (کلاسک بیل)</option>
                  <option value="pak_chime">City Melody (سٹی میلوڈی)</option>
                  <option value="urgent_dispatch">Urgent Dispatch (تیز ڈسپیچ رنگ)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-zinc-600 mb-1">{tr(lang, 'Custom Audio URL / MP3 Link', 'کسٹم آڈیو یو آر ایل / MP3 لنک')}</label>
                <input
                  value={settings.custom_bell_audio_url || ''}
                  onChange={(e) => {
                    settingsDirtyRef.current = true;
                    setSettings((s) => ({ ...s, custom_bell_audio_url: e.target.value }));
                  }}
                  placeholder="https://example.com/ring.mp3"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 font-mono text-xs"
                />
              </div>
            </div>

            {/* Official Payment Receiving Accounts (EasyPaisa / JazzCash / Bank) */}
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
              <div>
                <h2 className="font-display text-sm font-black text-ds-text">
                  {tr(lang, 'Official Receiving Accounts (EasyPaisa / JazzCash / Bank)', 'رقم وصول کرنے کے آفیشل اکاؤنٹس (ایزی پیسہ / جاز کیش / بینک)')}
                </h2>
                <p className="text-[11px] text-zinc-600 mt-0.5">
                  {tr(
                    lang,
                    'Shown live to Passengers & Drivers on Wallet Top-Up and Monthly Advance screens.',
                    'یہ نمبرز اور بینک اکاؤنٹ تمام مسافر اور ڈرائیور صارفین کو والیٹ ریچارج اور ماہانہ ایڈوانس میں نظر آئیں گے۔'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'EasyPaisa Account Number', 'ایزی پیسہ اکاؤنٹ نمبر')}
                  </label>
                  <input
                    value={settings.easypaisa_account ?? currentUiControls.easypaisaNumber ?? '03125007782'}
                    onChange={(e) => {
                      settingsDirtyRef.current = true;
                      setSettings((s) => ({ ...s, easypaisa_account: e.target.value }));
                    }}
                    placeholder="03125007782"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'JazzCash Account Number', 'جاز کیش اکاؤنٹ نمبر')}
                  </label>
                  <input
                    value={settings.jazzcash_account ?? currentUiControls.jazzcashNumber ?? '03145654722'}
                    onChange={(e) => {
                      settingsDirtyRef.current = true;
                      setSettings((s) => ({ ...s, jazzcash_account: e.target.value }));
                    }}
                    placeholder="03145654722"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Bank Name (Optional)', 'بینک کا نام (اختیاری)')}
                  </label>
                  <input
                    value={settings.bank_name ?? currentUiControls.bankName ?? ''}
                    onChange={(e) => {
                      settingsDirtyRef.current = true;
                      setSettings((s) => ({ ...s, bank_name: e.target.value }));
                    }}
                    placeholder="e.g. Meezan Bank / HBL / UBL"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Bank Account Title', 'بینک اکاؤنٹ ٹائٹل')}
                  </label>
                  <input
                    value={settings.bank_account_title ?? currentUiControls.bankAccountTitle ?? 'PRO RIDER AI'}
                    onChange={(e) => {
                      settingsDirtyRef.current = true;
                      setSettings((s) => ({ ...s, bank_account_title: e.target.value }));
                    }}
                    placeholder="PRO RIDER AI"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tr(lang, 'Bank Account Number / IBAN', 'بینک اکاؤنٹ نمبر / IBAN')}
                  </label>
                  <input
                    value={settings.bank_account_number ?? currentUiControls.bankAccountNumber ?? ''}
                    onChange={(e) => {
                      settingsDirtyRef.current = true;
                      setSettings((s) => ({ ...s, bank_account_number: e.target.value }));
                    }}
                    placeholder={tr(lang, 'Enter IBAN or Account Number when ready...', 'تیار ہونے پر IBAN یا بینک اکاؤنٹ نمبر درج کریں...')}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 bg-white font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button type="submit" className="px-6 py-2.5 rounded-xl bg-ds-gold text-ds-text text-xs font-bold">
                {tr(lang, 'Update Settings', 'سیٹنگز اپڈیٹ کریں')}
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('pr_custom_bell_audio_url', settings.custom_bell_audio_url || '');
                  } catch {
                    // ignore
                  }
                  import('../../utils/rideBell').then(({ playRideBell }) => {
                    playRideBell((settings.default_ride_bell_sound as any) || 'soft_gold', 5000);
                  });
                  toast.success(tr(lang, 'Test ring played successfully!', 'ٹیسٹ رنگ کامیابی سے بجائی گئی!'));
                }}
                className="px-4 py-2.5 rounded-xl border border-zinc-300 bg-zinc-50 text-xs font-bold hover:bg-zinc-100"
              >
                {tr(lang, 'Test Bell Ring', 'بیل ٹیسٹ کریں')}
              </button>
            </div>
          </form>
        )}

        {/* 8. Monthly Packages */}
        {tab === 'packages' && (
          <div className="space-y-5">
            <h1 className="font-display text-2xl font-bold">{tr(lang, 'Monthly Packages Management', 'ماہانہ پیکیجز کا انتظام')}</h1>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {packages.map((p) => (
                <div key={p.id} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
                  <div className="font-display font-bold text-base">{p.name}</div>
                  <div className="font-mono text-lg font-bold text-ds-gold-deep">Rs. {p.base_monthly_pkr.toLocaleString()}</div>
                  <p className="text-xs text-zinc-500">{p.description}</p>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiRequest(`/api/admin/packages/${p.id}`, {
                          method: 'PATCH',
                          role: 'admin',
                          body: { is_active: p.is_active !== 1 },
                        });
                        toast.success(
                          tr(
                            lang,
                            `Package "${p.name}" ${p.is_active !== 1 ? 'activated' : 'paused'}.`,
                            `پیکیج "${p.name}" ${p.is_active !== 1 ? 'فعال' : 'روک دیا'} گیا۔`
                          )
                        );
                        await loadAll();
                      } catch (err: any) {
                        toast.error(err?.message || tr(lang, 'Could not update package.', 'پیکیج اپڈیٹ نہیں ہو سکا۔'));
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                      p.is_active === 1 ? 'bg-emerald-700 text-white' : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {p.is_active === 1 ? tr(lang, 'Active', 'فعال') : tr(lang, 'Paused', 'روکا ہوا')}
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiRequest('/api/admin/packages', {
                    method: 'POST',
                    role: 'admin',
                    body: {
                      name: newPkgName,
                      vehicle_category_id: fleet[0]?.id || 'fleet-sedan',
                      base_monthly_pkr: Number(newPkgPrice),
                      description: 'Admin-created monthly commuter package.',
                    },
                  });
                  toast.success(tr(lang, `Package "${newPkgName}" created.`, `نیا پیکیج "${newPkgName}" شامل ہو گیا۔`));
                  setNewPkgName('');
                  await loadAll();
                } catch (err: any) {
                  toast.error(err?.message || tr(lang, 'Failed to add package.', 'پیکیج شامل نہیں ہو سکا۔'));
                }
              }}
              className="rounded-2xl border border-zinc-200 bg-white p-5 flex flex-wrap gap-3"
            >
              <input
                required
                placeholder={tr(lang, 'New Package Name', 'نئے پیکیج کا نام')}
                value={newPkgName}
                onChange={(e) => setNewPkgName(e.target.value)}
                className="flex-1 min-w-[12.5rem] px-3 py-2 rounded-xl border border-zinc-200 text-xs"
              />
              <input
                type="number"
                value={newPkgPrice}
                onChange={(e) => setNewPkgPrice(e.target.value)}
                className="w-32 px-3 py-2 rounded-xl border border-zinc-200 text-xs font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-ds-obsidian text-white text-xs font-bold">
                {tr(lang, '+ Add Package', '+ پیکیج شامل کریں')}
              </button>
            </form>
          </div>
        )}

        {/* 9. Finance & Settlements */}
        {tab === 'finance' && (() => {
          const filteredTopups = walletTopups.filter((req) =>
            topupFilter === 'all' ? true : req.status === topupFilter
          );
          return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold">
                  {tr(lang, 'Wallet Top-Up Verification & Ledger', 'والیٹ ٹاپ اپ تصدیق اور مالیاتی کھاتہ')}
                </h1>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tr(
                    lang,
                    'Verify Passenger & Driver JazzCash/EasyPaisa/Bank TID references before crediting wallets.',
                    'مسافر اور ڈرائیور کے ٹاپ اپ TID اور رسید چیک کر کے والیٹ بیلنس منظور یا مسترد کریں۔'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void loadAll({ includeCloud: true, forceCloud: true })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-bold hover:bg-zinc-50 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-ds-gold' : ''}`} />
                {isRefreshing ? tr(lang, 'Refreshing...', 'ریفریش...') : tr(lang, 'Refresh Queue', 'ریفریش کریں')}
              </button>
            </div>

            {(() => {
              const payAcc = resolvePaymentAccounts({
                uiControls: currentUiControls,
                paymentAccounts: {
                  easypaisaNumber: settings.easypaisa_account ?? currentUiControls.easypaisaNumber ?? '03125007782',
                  jazzcashNumber: settings.jazzcash_account ?? currentUiControls.jazzcashNumber ?? '03145654722',
                  bankName: settings.bank_name ?? currentUiControls.bankName ?? '',
                  bankAccountTitle: settings.bank_account_title ?? currentUiControls.bankAccountTitle ?? 'PRO RIDER AI',
                  bankAccountNumber: settings.bank_account_number ?? currentUiControls.bankAccountNumber ?? '',
                },
              } as any);
              return (
                <div className="rounded-2xl border border-ds-gold/40 bg-ds-obsidian text-white p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                    <div>
                      <span className="text-zinc-400">EasyPaisa:</span>{' '}
                      <strong className="font-mono text-ds-gold-bright">{formatPkAccountNumber(payAcc.easypaisaNumber)}</strong>
                    </div>
                    <div>
                      <span className="text-zinc-400">JazzCash:</span>{' '}
                      <strong className="font-mono text-ds-gold-bright">{formatPkAccountNumber(payAcc.jazzcashNumber)}</strong>
                    </div>
                    <div>
                      <span className="text-zinc-400">{tr(lang, 'Bank:', 'بینک:')}</span>{' '}
                      {payAcc.bankAccountNumber ? (
                        <strong className="font-mono text-emerald-300">
                          {payAcc.bankName ? `${payAcc.bankName} · ` : ''}{payAcc.bankAccountNumber} ({payAcc.bankAccountTitle})
                        </strong>
                      ) : (
                        <span className="text-amber-300/90">
                          {tr(lang, 'Not added yet (optional)', 'ابھی شامل نہیں کیا گیا')}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('schedule')}
                    className="px-3 py-1.5 rounded-xl bg-ds-gold text-ds-obsidian text-xs font-extrabold hover:brightness-110 shrink-0"
                  >
                    {tr(lang, 'Edit Bank / Accounts', 'بینک / اکاؤنٹس ایڈٹ کریں')}
                  </button>
                </div>
              );
            })()}

            {!isVerifiedSuperAdminCloud && (
              <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-amber-950">
                  <strong>{tr(lang, 'Cloud Sync Required for Cross-Device Balances:', 'موبائل پر لائیو بیلنس بھیجنے کے لیے کلاؤڈ سنک ضروری ہے:')}</strong>{' '}
                  {tr(
                    lang,
                    'Connect Super Admin Google account (prorider.pk786@gmail.com) so approved top-ups sync live to Driver & Passenger phones.',
                    'سپر ایڈمن گوگل اکاؤنٹ (prorider.pk786@gmail.com) کنیکٹ کریں تاکہ منظور شدہ بیلنس فوری موبائل پر نظر آئے۔'
                  )}
                </div>
                <button
                  type="button"
                  disabled={syncingCloud}
                  onClick={handleSyncCloudPartners}
                  className="px-4 py-2 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-bold hover:bg-zinc-800 shrink-0 disabled:opacity-50"
                >
                  {syncingCloud
                    ? tr(lang, 'Connecting...', 'منسلک ہو رہا ہے...')
                    : tr(lang, 'Connect PRO RIDER Cloud Sync', 'پرو رائیڈر کلاؤڈ سنک کنیکٹ کریں')}
                </button>
              </div>
            )}

            {/* Wallet Top-Up Verification Queue */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-ds-text">
                  {tr(lang, 'Top-Up Verification Queue', 'ٹاپ اپ تصدیقی قطار')}
                </h2>
                <div className="inline-flex flex-wrap gap-1.5 bg-white border border-zinc-200 rounded-xl p-1 text-xs">
                  {[
                    { id: 'all' as const, label: tr(lang, `All (${walletTopups.length})`, `تمام (${walletTopups.length})`) },
                    { id: 'pending' as const, label: tr(lang, `Pending (${pendingTopupsBadge})`, `زیرِ غور (${pendingTopupsBadge})`) },
                    { id: 'approved' as const, label: tr(lang, 'Approved', 'منظور شدہ') },
                    { id: 'rejected' as const, label: tr(lang, 'Rejected', 'مسترد') },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTopupFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg transition-colors ${
                        topupFilter === f.id
                          ? 'bg-ds-gold text-ds-text font-bold'
                          : 'text-zinc-600 hover:bg-zinc-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTopups.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
                  {tr(lang, 'No top-up requests in this queue.', 'اس حصے میں ابھی کوئی ٹاپ اپ درخواست موجود نہیں۔')}
                </div>
              ) : (
                <VirtualWindowList
                  items={filteredTopups}
                  initialCount={16}
                  stepCount={16}
                  className="grid grid-cols-1 lg:grid-cols-2 gap-4"
                  getKey={(req) => req.id}
                  loadMoreLabel={tr(lang, 'Load more top-up requests', 'مزید درخواستیں دکھائیں')}
                  renderItem={(req) => {
                    const statusBadge =
                      req.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : req.status === 'rejected'
                        ? 'bg-red-100 text-red-800 border-red-200'
                        : 'bg-amber-100 text-amber-900 border-amber-200';
                    const roleBadge =
                      req.role === 'partner'
                        ? 'bg-ds-obsidian text-ds-gold-bright'
                        : 'bg-sky-100 text-sky-900';

                    return (
                      <div key={req.id} className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3 shadow-xs">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display font-bold text-sm text-ds-text">{req.full_name}</span>
                              <span className={`px-2 py-0.5 rounded-md text-ds-2xs font-bold uppercase ${roleBadge}`}>
                                {req.role}
                              </span>
                            </div>
                            <div className="text-ds-micro font-mono text-zinc-500 flex flex-wrap gap-x-3">
                              {req.phone && <span>{req.phone}</span>}
                              {req.email && <span>{req.email}</span>}
                            </div>
                          </div>
                          <div className="text-end shrink-0">
                            <div className="font-mono text-lg font-extrabold text-ds-text">
                              Rs. {Number(req.amount_pkr || 0).toLocaleString()}
                            </div>
                            <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full border text-ds-2xs font-bold uppercase ${statusBadge}`}>
                              {req.status}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <strong>{tr(lang, 'Channel:', 'ذریعہ:')}</strong>{' '}
                              <span className="uppercase font-semibold">{String(req.payment_method || '').replace('_', ' ')}</span>
                            </span>
                            <span className="font-mono font-bold text-ds-text">
                              TID: {req.tid_ref || req.tx_ref}
                            </span>
                          </div>
                          {req.description && (
                            <p className="text-ds-micro text-zinc-600">{req.description}</p>
                          )}
                          {req.proof_data_url && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  title: `TOP-UP RECEIPT (${req.tid_ref || req.tx_ref})`,
                                  dataUrl: req.proof_data_url,
                                  partnerName: `${req.full_name} (${req.role})`,
                                  status: req.status,
                                })
                              }
                              className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-ds-gold bg-amber-50 text-ds-micro font-bold text-ds-text hover:bg-amber-100"
                            >
                              <Eye className="w-3.5 h-3.5 text-ds-gold-dark" />
                              {tr(lang, 'Inspect Payment Receipt', 'رسید دیکھیں')}
                            </button>
                          )}
                        </div>

                        {req.status === 'pending' ? (
                          <div className="space-y-2 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                placeholder={tr(lang, 'Verification / receipt note...', 'تصدیق یا رسید نوٹ...')}
                                value={topupAdminNotes[req.id] ?? ''}
                                onChange={(e) =>
                                  setTopupAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                className="flex-1 min-w-[10rem] px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                              />
                              <button
                                type="button"
                                disabled={topupBusyId === req.id}
                                onClick={() => handleReviewTopup(req, 'approved')}
                                className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-50"
                              >
                                {tr(lang, 'Approve & Credit', 'منظور اور بیلنس شامل')}
                              </button>
                              <button
                                type="button"
                                disabled={topupBusyId === req.id}
                                onClick={() => handleReviewTopup(req, 'rejected')}
                                className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                              >
                                {tr(lang, 'Reject', 'مسترد کریں')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="border-t border-zinc-100 pt-2.5 space-y-2">
                            {req.admin_note && (
                              <div className="text-ds-micro text-zinc-600">
                                <strong>{tr(lang, 'Admin Note:', 'ایڈمن نوٹ:')}</strong> {req.admin_note}
                              </div>
                            )}
                            {req.status !== 'rejected' && (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  placeholder={tr(lang, 'Optional receipt note for user...', 'صارف کے لیے رسید کا پیغام...')}
                                  value={topupAdminNotes[req.id] ?? ''}
                                  onChange={(e) =>
                                    setTopupAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                                  }
                                  className="flex-1 min-w-[9rem] px-3 py-1.5 rounded-xl border border-zinc-200 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={topupBusyId === req.id}
                                  onClick={() => handleSendOfficialReceipt(req, false)}
                                  className="px-3 py-1.5 rounded-xl bg-ds-obsidian text-ds-gold-bright text-xs font-bold hover:brightness-110 disabled:opacity-50"
                                >
                                  {tr(lang, 'Send Receipt to User', 'صارف کو رسید بھیجیں')}
                                </button>
                                <button
                                  type="button"
                                  disabled={topupBusyId === req.id}
                                  onClick={() => handleSendOfficialReceipt(req, true)}
                                  className="px-3 py-1.5 rounded-xl border border-ds-gold bg-amber-50 text-ds-text text-xs font-bold hover:bg-amber-100 disabled:opacity-50"
                                >
                                  {tr(lang, 'PDF + Send', 'PDF رسید')}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
              )}
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-lg font-bold">
                {tr(lang, 'Full Financial Ledger & Partner Withdrawals', 'مکمل مالیاتی کھاتہ اور پارٹنر ادائیگیاں')}
              </h2>
              <div className="rounded-2xl border border-zinc-200 bg-white overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">{tr(lang, 'Tx Ref', 'ٹرانزیکشن نمبر')}</th>
                    <th className="px-4 py-3">{tr(lang, 'User', 'صارف')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Role', 'کردار')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Type', 'قسم')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Status', 'حالت')}</th>
                    <th className="px-4 py-3 text-right">{tr(lang, 'Amount', 'رقم')}</th>
                    <th className="px-4 py-3 text-right">{tr(lang, 'Action', 'کارروائی')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                        {tr(lang, 'No transactions recorded yet.', 'ابھی کوئی مالیاتی ریکارڈ موجود نہیں۔')}
                      </td>
                    </tr>
                  ) : (
                    <TableWindowRows
                      items={transactions}
                      colSpan={7}
                      initialCount={25}
                      stepCount={25}
                      loadMoreLabel={tr(lang, 'Load more transactions', 'مزید ٹرانزیکشنز دکھائیں')}
                      renderRow={(tx: any) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-3 font-mono font-bold">{tx.tx_ref}</td>
                        <td className="px-4 py-3">{tx.full_name}</td>
                        <td className="px-4 py-3 uppercase">{tx.role}</td>
                        <td className="px-4 py-3 uppercase">{tx.type}</td>
                        <td className="px-4 py-3 uppercase font-semibold">{tx.status}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold">Rs. {Number(tx.amount_pkr).toLocaleString()}</td>
                        <td className="px-4 py-3 text-right">
                          {tx.type === 'withdrawal' && tx.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiRequest(`/api/admin/settlements/${tx.id}/pay`, { method: 'POST', role: 'admin' });
                                  toast.success(tr(lang, `Withdrawal ${tx.tx_ref} marked settled.`, `ادائیگی ${tx.tx_ref} مکمل نشان زد ہو گئی۔`));
                                  await loadAll();
                                } catch (err: any) {
                                  toast.error(err?.message || tr(lang, 'Settlement failed.', 'ادائیگی اپڈیٹ نہیں ہو سکی۔'));
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-700 text-white font-bold"
                            >
                              <CheckCircle2 className="w-3 h-3" /> {tr(lang, 'Mark Settled', 'ادائیگی مکمل کریں')}
                            </button>
                          )}
                        </td>
                      </tr>
                      )}
                    />
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
          );
        })()}

        {/* 10. Support Tickets */}
        {tab === 'tickets' && (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-bold">{tr(lang, 'Support Tickets', 'سپورٹ ٹکٹس')}</h1>
            {tickets.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
                {tr(lang, 'No open support tickets.', 'اس وقت کوئی سپورٹ ٹکٹ نہیں ہے۔')}
              </div>
            ) : (
              <VirtualWindowList
                items={tickets}
                initialCount={16}
                stepCount={16}
                className="space-y-3"
                getKey={(tkt) => tkt.id}
                loadMoreLabel={tr(lang, 'Load more tickets', 'مزید ٹکٹس دکھائیں')}
                renderItem={(tkt) => (
                  <div key={tkt.id} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span className="font-mono font-bold text-ds-text">
                        {tkt.id} · {tkt.role.toUpperCase()} · {tkt.full_name} ({tkt.phone})
                      </span>
                      <span className="uppercase font-bold">{tkt.status}</span>
                    </div>
                    <p className="font-semibold text-sm">{tkt.subject}</p>
                    <p className="text-xs text-zinc-600">{tkt.message}</p>
                    <div className="flex flex-wrap gap-2 pt-2">
                      <input
                        placeholder={tr(lang, 'Write admin reply...', 'ایڈمن کا جواب لکھیں...')}
                        value={ticketReplies[tkt.id] ?? tkt.admin_reply ?? ''}
                        onChange={(e) => setTicketReplies((r) => ({ ...r, [tkt.id]: e.target.value }))}
                        className="flex-1 min-w-[13.75rem] px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/admin/tickets/${tkt.id}/reply`, {
                              method: 'POST',
                              role: 'admin',
                              body: { reply: ticketReplies[tkt.id] || tr(lang, 'Resolved by Support', 'سپورٹ ٹیم کی طرف سے حل کر دیا گیا'), status: 'resolved' },
                            });
                            toast.success(tr(lang, `Ticket ${tkt.id} resolved and reply sent.`, `ٹکٹ ${tkt.id} حل کر دیا گیا اور جواب بھیج دیا گیا۔`));
                            await loadAll();
                          } catch (err: any) {
                            toast.error(err?.message || tr(lang, 'Reply failed.', 'جواب ارسال نہیں ہو سکا۔'));
                          }
                        }}
                        className="px-4 py-2 rounded-xl bg-ds-obsidian text-white text-xs font-bold"
                      >
                        {tr(lang, 'Send Reply & Resolve', 'جواب بھیجیں اور حل کریں')}
                      </button>
                    </div>
                  </div>
                )}
              />
            )}

            {/* Account Deletion Requests (Play Store Compliance Queue) */}
            <div className="pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold">
                  {tr(lang, 'Account Deletion Requests', 'اکاؤنٹ ڈیلیٹ کرنے کی درخواستیں')}
                </h2>
                <span className="text-xs font-mono text-zinc-500">
                  {tr(lang, 'Public URL:', 'پبلک لنک:')} /delete-account
                </span>
              </div>
              {deletionRequests.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
                  {tr(lang, 'No account deletion requests submitted yet.', 'ابھی تک کوئی اکاؤنٹ ڈیلیٹ کرنے کی درخواست موصول نہیں ہوئی۔')}
                </div>
              ) : (
                <div className="space-y-3">
                  {deletionRequests.map((reqRow) => (
                    <div key={reqRow.id} className="rounded-2xl border border-red-200/80 bg-white p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-bold text-ds-text">
                          {reqRow.id} · {String(reqRow.role || 'passenger').toUpperCase()} · {reqRow.full_name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-ds-2xs font-black uppercase ${
                            reqRow.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-700'
                              : reqRow.status === 'rejected'
                              ? 'bg-zinc-200 text-zinc-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {reqRow.status}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-700 font-mono">
                        {reqRow.email || '—'} · {reqRow.phone || '—'}
                      </p>
                      {reqRow.reason && <p className="text-xs text-zinc-600">{reqRow.reason}</p>}
                      {reqRow.status !== 'completed' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/admin/account-deletions/${reqRow.id}/status`, {
                                  method: 'POST',
                                  role: 'admin',
                                  body: { status: 'completed', purgeAccount: true, adminNote: 'Account data purged per request.' },
                                });
                                toast.success(tr(lang, `Deletion ${reqRow.id} completed.`, `درخواست ${reqRow.id} مکمل کر دی گئی۔`));
                                await loadAll();
                              } catch (err: any) {
                                toast.error(err?.message || 'Action failed.');
                              }
                            }}
                            className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                          >
                            {tr(lang, 'Confirm Purge & Complete', 'اکاؤنٹ حذف کر کے مکمل کریں')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/admin/account-deletions/${reqRow.id}/status`, {
                                  method: 'POST',
                                  role: 'admin',
                                  body: { status: 'rejected', purgeAccount: false, adminNote: 'Could not verify matching account.' },
                                });
                                toast.info(tr(lang, `Deletion ${reqRow.id} marked rejected.`, `درخواست ${reqRow.id} مسترد کر دی گئی۔`));
                                await loadAll();
                              } catch (err: any) {
                                toast.error(err?.message || 'Action failed.');
                              }
                            }}
                            className="px-3.5 py-2 rounded-xl border border-zinc-300 text-zinc-700 text-xs font-bold"
                          >
                            {tr(lang, 'Reject', 'مسترد کریں')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 11. Security & Audit Logs */}
        {tab === 'security' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold flex items-center gap-2">
                  <ShieldAlert className="w-6 h-6 text-ds-gold" />
                  {tr(lang, 'Super Admin Security & Access Audit', 'سپر ایڈمن سیکیورٹی اور رسائی آڈٹ')}
                </h1>
                <p className="text-xs text-zinc-500 mt-1">
                  {tr(
                    lang,
                    'Server-verified authentication, setup, recovery, and blocked-access audit trail.',
                    'سرور سے تصدیق شدہ لاگ ان، سیٹ اپ، ریکوری اور بلاک رسائی کا مکمل ریکارڈ۔'
                  )}
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-white overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">{tr(lang, 'Timestamp', 'وقت')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Action', 'عمل')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Status', 'حالت')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Email', 'ای میل')}</th>
                    <th className="px-4 py-3">{tr(lang, 'Details', 'تفصیلات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {securityLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                        {tr(lang, 'No security audit events recorded yet.', 'ابھی کوئی سیکیورٹی آڈٹ ریکارڈ موجود نہیں۔')}
                      </td>
                    </tr>
                  ) : (
                    <TableWindowRows
                      items={securityLogs}
                      colSpan={5}
                      initialCount={25}
                      stepCount={25}
                      loadMoreLabel={tr(lang, 'Load more logs', 'مزید لاگز دکھائیں')}
                      renderRow={(log: any) => (
                      <tr key={log.id}>
                        <td className="px-4 py-3 font-mono text-zinc-500 whitespace-nowrap">{log.created_at}</td>
                        <td className="px-4 py-3 font-mono font-bold text-ds-text">{log.action}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-ds-2xs font-bold uppercase ${
                              log.status === 'success' || log.status === 'challenge_issued'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono">{log.email || '—'}</td>
                        <td className="px-4 py-3 text-zinc-600">{log.details || '—'}</td>
                      </tr>
                      )}
                    />
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'sheets' && (
          <GoogleSheetsSyncPanel
            lang={lang}
            bookings={bookings}
            transactions={transactions}
            partners={partners}
          />
        )}
      </main>

      {/* Full-Resolution Partner Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl bg-white border border-zinc-200 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-ds-obsidian text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-ds-gold-bright truncate">{previewDoc.title}</div>
                <div className="text-ds-micro text-zinc-300 truncate">
                  {previewDoc.partnerName || 'Pro Partner'}
                  {previewDoc.expiryDate ? ` · ${tr(lang, 'Expiry', 'میعاد')}: ${previewDoc.expiryDate}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewDoc.dataUrl && (
                  <a
                    href={previewDoc.dataUrl}
                    download={previewDoc.fileName || `${previewDoc.title}.jpg`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ds-gold text-ds-text text-xs font-bold hover:bg-ds-gold-soft"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {tr(lang, 'Download', 'ڈاؤن لوڈ')}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:text-white"
                  aria-label={tr(lang, 'Close Preview', 'بند کریں')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-zinc-100 flex items-center justify-center max-h-[80vh] overflow-auto">
              {String(previewDoc.dataUrl || '').startsWith('data:application/pdf') ? (
                <iframe
                  src={previewDoc.dataUrl}
                  title={previewDoc.title}
                  className="w-full h-[70vh] rounded-xl border border-zinc-200 bg-white"
                />
              ) : previewDoc.dataUrl ? (
                <img
                  src={previewDoc.dataUrl}
                  alt={previewDoc.title}
                  className="max-h-[72vh] w-auto mx-auto rounded-xl object-contain shadow-md"
                />
              ) : (
                <p className="text-sm text-zinc-500 py-12">
                  {tr(lang, 'Document preview unavailable.', 'دستاویز کا پیش نظارہ دستیاب نہیں ہے۔')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Driver Incoming Call Notification Duration Popup Modal (5s / 10s / 15s / 20s) */}
      {ringModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !savingRingSec && setRingModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-ds-obsidian text-white border-2 border-ds-gold shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#17150E] border-b border-ds-gold/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-ds-gold/20 border border-ds-gold/50 flex items-center justify-center shrink-0">
                  <Timer className="w-5 h-5 text-ds-gold-bright" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-white truncate">
                    {tr(lang, 'Driver Call Alert Duration', 'ڈرائیور کال نوٹیفیکیشن ٹائمر')}
                  </h3>
                  <p className="text-ds-micro text-zinc-400 truncate">
                    {tr(lang, 'Choose how long the ride call popup stays on driver screen', 'ڈرائیور کی اسکرین پر کال پاپ اپ کتنی دیر رہے')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingRingSec}
                onClick={() => setRingModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 text-zinc-300 hover:text-white"
                aria-label={tr(lang, 'Close', 'بند کریں')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Master ON / OFF Switch for Driver Incoming Call Alert */}
              <div className="rounded-2xl border border-ds-gold/40 bg-[#17150E] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${callAlertDraftEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                    <PhoneCall className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white">
                      {tr(lang, 'Incoming Ride Call Alert (Ring)', 'آنے والی رائیڈ کال الرٹ (رنگ)')}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">
                      {callAlertDraftEnabled
                        ? tr(lang, 'Drivers receive a full-screen call ring when rides arrive.', 'نئی رائیڈ آنے پر ڈرائیور کو فل اسکرین کال اور رنگ ٹون جائے گی۔')
                        : tr(lang, 'Call popup & ring disabled; drivers only see silent notifications.', 'کال پاپ اپ اور رنگ بند ہے؛ ڈرائیورز کو صرف سادہ نوٹیفیکیشن ملے گا۔')}
                    </p>
                  </div>
                </div>
                <AdminSlidingToggle
                  checked={callAlertDraftEnabled}
                  size="sm"
                  onLabel={tr(lang, 'ON', 'آن')}
                  offLabel={tr(lang, 'OFF', 'بند')}
                  onToggle={() => setCallAlertDraftEnabled((v) => !v)}
                />
              </div>

              <div className={`grid grid-cols-2 gap-3 transition-opacity ${callAlertDraftEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
                {[5, 10, 15, 20].map((sec) => {
                  const selected = ringDraftSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setRingDraftSec(sec)}
                      className={`p-4 rounded-2xl border-2 text-center transition-all ${
                        selected
                          ? 'bg-gradient-to-br from-ds-gold to-ds-gold-bright text-ds-text border-white shadow-[0_0_24px_rgba(244,196,48,0.45)]'
                          : 'bg-ds-obsidian-soft text-white border-zinc-800 hover:border-ds-gold/60'
                      }`}
                    >
                      <div className="font-display text-2xl font-black tabular-nums">{sec}s</div>
                      <div className={`text-ds-micro font-bold mt-0.5 ${selected ? 'text-ds-text/85' : 'text-zinc-400'}`}>
                        {sec === 10
                          ? tr(lang, 'Default · Recommended', 'ڈیفالٹ · تجویز کردہ')
                          : tr(lang, `${sec} Seconds`, `${sec} سیکنڈ`)}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                <button
                  type="button"
                  disabled={savingRingSec}
                  onClick={() => setRingModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-zinc-700 text-xs font-bold text-zinc-300 hover:bg-zinc-900"
                >
                  {tr(lang, 'Cancel', 'منسوخ')}
                </button>
                <button
                  type="button"
                  disabled={savingRingSec}
                  onClick={async () => {
                    setSavingRingSec(true);
                    const nowTs = Date.now();
                    const nextUiControls = {
                      ...currentUiControls,
                      driverCallAlertEnabled: callAlertDraftEnabled,
                      driverRingDurationSec: ringDraftSec,
                    };
                    try {
                      try {
                        await runAdminApi(() =>
                          apiRequest('/api/admin/settings', {
                            method: 'PUT',
                            role: 'admin',
                            body: {
                              driver_call_alert_enabled: callAlertDraftEnabled ? '1' : '0',
                              driver_ring_duration_sec: String(ringDraftSec),
                            },
                          })
                        );
                        await runAdminApi(() =>
                          apiRequest('/api/admin/theme', {
                            method: 'PUT',
                            role: 'admin',
                            body: {
                              themeId: adminDefaultConfig.themeId,
                              homeLayout: adminDefaultConfig.homeLayout,
                              authLayout: adminDefaultConfig.authLayout,
                              forceGlobal: true,
                              uiControls: nextUiControls,
                            },
                          })
                        );
                      } catch (backendErr: any) {
                        if (!isNotFoundOrOfflineError(backendErr)) {
                          throw backendErr;
                        }
                      }
                      await savePublicLayoutConfigToFirestore({
                        themeId: adminDefaultConfig.themeId,
                        homeLayout: adminDefaultConfig.homeLayout,
                        authLayout: adminDefaultConfig.authLayout,
                        forceGlobal: true,
                        clientUpdatedAtMs: nowTs,
                        uiControls: nextUiControls,
                      }).catch(() => false);
                      setSettings((prev) => ({
                        ...prev,
                        driver_call_alert_enabled: callAlertDraftEnabled ? '1' : '0',
                        driver_ring_duration_sec: String(ringDraftSec),
                      }));
                      window.dispatchEvent(
                        new CustomEvent('pr:apply-local-config', {
                          detail: {
                            themeId: adminDefaultConfig.themeId,
                            homeLayout: adminDefaultConfig.homeLayout,
                            authLayout: adminDefaultConfig.authLayout,
                            forceGlobal: true,
                            updatedAt: nowTs,
                            uiControls: nextUiControls,
                          },
                        })
                      );
                      await onRefreshConfig?.();
                      window.dispatchEvent(new Event('pr:refresh-config'));
                      await loadAll();
                      toast.success(
                        callAlertDraftEnabled
                          ? tr(
                              lang,
                              `Driver call alert ON (${ringDraftSec} seconds live now).`,
                              `ڈرائیور کال الرٹ آن ہے (${ringDraftSec} سیکنڈ پر سیٹ ہو گیا)۔`
                            )
                          : tr(
                              lang,
                              'Driver incoming call alert turned OFF (notifications only).',
                              'ڈرائیور کال الرٹ بند کر دیا گیا (صرف نوٹیفیکیشنز فعال ہیں)۔'
                            )
                      );
                      setRingModalOpen(false);
                    } catch (err: any) {
                      toast.error(err?.message || tr(lang, 'Failed to save timer setting.', 'ٹائمر سیٹنگ محفوظ نہیں ہو سکی۔'));
                    } finally {
                      setSavingRingSec(false);
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-ds-gold to-ds-gold-bright text-ds-text text-xs font-extrabold hover:brightness-105 disabled:opacity-60"
                >
                  {savingRingSec
                    ? tr(lang, 'Saving...', 'محفوظ ہو رہا ہے...')
                    : callAlertDraftEnabled
                    ? tr(lang, `Save ON · ${ringDraftSec}s`, `آن · ${ringDraftSec} سیکنڈ محفوظ کریں`)
                    : tr(lang, 'Save OFF', 'بند محفوظ کریں')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <GeminiAutonomousEcosystemModal
        isOpen={ecosystemOpen}
        initialPillar={ecosystemPillar}
        lang={lang}
        onClose={() => setEcosystemOpen(false)}
        onSafetyUpdated={() => void loadSafetyBadgeCount()}
      />

      {qrModalDriver && (
        <DriverQrStickerModal
          driver={qrModalDriver}
          lang={lang}
          onClose={() => setQrModalDriver(null)}
        />
      )}
    </div>
  );
};
