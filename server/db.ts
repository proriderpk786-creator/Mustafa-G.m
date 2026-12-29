import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const primaryDbDir = process.env.RAILWAY_VOLUME_MOUNT_PATH || process.cwd();
const primaryDbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.resolve(primaryDbDir, 'prorider.db');

function openDatabaseResilient(): { dbPath: string; instance: Database.Database } {
  const candidates = [
    primaryDbPath,
    path.resolve(process.cwd(), 'prorider.db'),
    path.resolve(os.tmpdir(), 'prorider.db'),
  ];
  let lastErr: unknown;
  for (const candidate of candidates) {
    try {
      fs.mkdirSync(path.dirname(candidate), { recursive: true });
      const instance = new Database(candidate);
      return { dbPath: candidate, instance };
    } catch (err) {
      lastErr = err;
      console.error(`[PRO RIDER AI] Could not open SQLite at ${candidate}, trying fallback:`, err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to initialize SQLite database');
}

const openedDb = openDatabaseResilient();
export const DB_PATH = openedDb.dbPath;
export const db = openedDb.instance;

try {
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 10000');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('mmap_size = 33554432');
  db.pragma('wal_autocheckpoint = 1000');
} catch {
  // fallback
}
db.pragma('foreign_keys = ON');

export const SUPER_ADMIN_EMAIL = 'prorider.pk786@gmail.com';
export const SUPER_ADMIN_ALLOWLIST = new Set<string>([SUPER_ADMIN_EMAIL]);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!password || !stored || !stored.includes(':')) return false;
  const [salt, originalHash] = stored.split(':');
  if (!salt || !originalHash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHash, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

export function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('passenger', 'partner', 'admin')),
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      whatsapp TEXT,
      email TEXT,
      password_hash TEXT NOT NULL,
      city TEXT DEFAULT 'Islamabad',
      operating_area TEXT DEFAULT '',
      phone_verified INTEGER NOT NULL DEFAULT 0,
      notify_push INTEGER NOT NULL DEFAULT 1,
      notify_sms INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended', 'deletion_requested')),
      token_version INTEGER NOT NULL DEFAULT 1,
      admin_setup_completed INTEGER NOT NULL DEFAULT 0,
      recovery_phrase_hash TEXT DEFAULT '',
      recovery_key_hash TEXT DEFAULT '',
      failed_admin_attempts INTEGER NOT NULL DEFAULT 0,
      admin_locked_until INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(phone, role)
    );

    CREATE INDEX IF NOT EXISTS idx_users_email_role ON users(email, role);

    CREATE TABLE IF NOT EXISTS admin_security_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK(purpose IN ('setup', 'recovery')),
      token_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_security_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      email TEXT DEFAULT '',
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      ip TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      role TEXT NOT NULL,
      salt TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'verify_phone',
      expires_at INTEGER NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS partner_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      verification_status TEXT NOT NULL DEFAULT 'not_registered'
        CHECK(verification_status IN ('not_registered', 'incomplete', 'documents_pending', 'under_review', 'approved', 'rejected', 'suspended')),
      cnic_number TEXT DEFAULT '',
      cnic_expiry TEXT DEFAULT '',
      licence_number TEXT DEFAULT '',
      licence_expiry TEXT DEFAULT '',
      vehicle_category_id TEXT DEFAULT '',
      vehicle_name TEXT DEFAULT '',
      vehicle_number TEXT DEFAULT '',
      seating_capacity INTEGER DEFAULT 4,
      fuel_type TEXT DEFAULT 'Petrol',
      operating_city TEXT DEFAULT 'Islamabad',
      service_eligibility TEXT NOT NULL DEFAULT '["pick_and_drop"]',
      is_online INTEGER NOT NULL DEFAULT 0,
      instant_booking_enabled INTEGER NOT NULL DEFAULT 1,
      current_lat REAL,
      current_lng REAL,
      last_location_at TEXT,
      admin_notes TEXT DEFAULT '',
      pending_vehicle_review TEXT DEFAULT '',
      handle TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      cover_photo_url TEXT DEFAULT '',
      cover_is_public INTEGER NOT NULL DEFAULT 1,
      avatar_url TEXT DEFAULT '',
      avatar_is_public INTEGER NOT NULL DEFAULT 1,
      profile_published INTEGER NOT NULL DEFAULT 0,
      profile_template TEXT DEFAULT 'clean_light',
      showcase_gallery TEXT NOT NULL DEFAULT '[]',
      reference_phone TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS partner_documents (
      id TEXT PRIMARY KEY,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL CHECK(doc_type IN ('profile_photo', 'cnic_front', 'cnic_back', 'driving_licence', 'driving_licence_back', 'vehicle_registration', 'vehicle_registration_back', 'vehicle_photo', 'character_certificate')),
      file_name TEXT NOT NULL,
      file_data_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      expiry_date TEXT DEFAULT '',
      review_notes TEXT DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(partner_id, doc_type)
    );

    CREATE TABLE IF NOT EXISTS fleet_categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      image_url TEXT NOT NULL,
      seating_capacity INTEGER NOT NULL DEFAULT 4,
      base_fare_pkr REAL NOT NULL DEFAULT 200,
      per_km_min_pkr REAL NOT NULL DEFAULT 35,
      per_km_max_pkr REAL NOT NULL DEFAULT 45,
      waiting_charge_per_min REAL NOT NULL DEFAULT 5,
      extra_stop_pkr REAL NOT NULL DEFAULT 50,
      commission_pct REAL NOT NULL DEFAULT 15,
      commission_enabled INTEGER NOT NULL DEFAULT 0,
      services_eligible TEXT NOT NULL DEFAULT '["pick_and_drop","ride_sharing","fuel_sharing"]',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS service_zones (
      id TEXT PRIMARY KEY,
      city TEXT NOT NULL,
      area_name TEXT NOT NULL,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      radius_km REAL NOT NULL DEFAULT 8,
      demand_level TEXT NOT NULL DEFAULT 'medium' CHECK(demand_level IN ('low', 'medium', 'high')),
      rickshaw_enabled INTEGER NOT NULL DEFAULT 0,
      rickshaw_rate_pkr REAL NOT NULL DEFAULT 20,
      rickshaw_hours TEXT NOT NULL DEFAULT '6 AM - 10 PM',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS monthly_packages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      service_type TEXT NOT NULL,
      vehicle_category_id TEXT NOT NULL,
      duration_days INTEGER NOT NULL DEFAULT 22,
      trips_included INTEGER NOT NULL DEFAULT 44,
      discount_pct REAL NOT NULL DEFAULT 18,
      base_monthly_pkr REAL NOT NULL DEFAULT 24000,
      description TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      booking_mode TEXT NOT NULL CHECK(booking_mode IN ('go_now', 'schedule')),
      service_type TEXT NOT NULL CHECK(service_type IN ('pick_and_drop', 'ride_sharing', 'fuel_sharing')),
      passenger_id TEXT NOT NULL REFERENCES users(id),
      partner_id TEXT REFERENCES users(id),
      vehicle_category_id TEXT NOT NULL REFERENCES fleet_categories(id),
      pickup_address TEXT NOT NULL,
      pickup_lat REAL NOT NULL,
      pickup_lng REAL NOT NULL,
      dropoff_address TEXT NOT NULL,
      dropoff_lat REAL NOT NULL,
      dropoff_lng REAL NOT NULL,
      distance_km REAL NOT NULL,
      duration_min INTEGER NOT NULL,
      seats_requested INTEGER NOT NULL DEFAULT 1,
      pickup_date TEXT NOT NULL,
      pickup_time TEXT NOT NULL,
      expected_dropoff_date TEXT,
      expected_dropoff_time TEXT,
      actual_dropoff_time TEXT,
      return_journey INTEGER NOT NULL DEFAULT 0,
      package_id TEXT,
      schedule_days_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      proposed_fare_pkr REAL NOT NULL,
      agreed_fare_pkr REAL,
      total_bill_pkr REAL NOT NULL,
      amount_paid_pkr REAL NOT NULL DEFAULT 0,
      commission_pkr REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK(payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')),
      status TEXT NOT NULL DEFAULT 'searching'
        CHECK(status IN ('searching', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'started', 'completed', 'cancelled')),
      confirmed_at TEXT,
      on_the_way_at TEXT,
      arrived_at TEXT,
      started_at TEXT,
      completed_at TEXT,
      cancelled_at TEXT,
      partner_lat REAL,
      partner_lng REAL,
      escrow_balance_pkr REAL NOT NULL DEFAULT 0,
      escrow_released_pkr REAL NOT NULL DEFAULT 0,
      escrow_commission_pkr REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monthly_duty_logs (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      day_number INTEGER NOT NULL,
      passenger_id TEXT NOT NULL,
      partner_id TEXT,
      driver_completed INTEGER NOT NULL DEFAULT 0,
      driver_completed_at TEXT,
      passenger_confirmed INTEGER NOT NULL DEFAULT 0,
      passenger_confirmed_at TEXT,
      admin_verified INTEGER NOT NULL DEFAULT 0,
      admin_verified_at TEXT,
      payout_released INTEGER NOT NULL DEFAULT 0,
      payout_tx_ref TEXT DEFAULT '',
      gross_day_pkr REAL NOT NULL DEFAULT 0,
      commission_day_pkr REAL NOT NULL DEFAULT 0,
      net_driver_day_pkr REAL NOT NULL DEFAULT 0,
      released_at TEXT,
      note TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(booking_id, day_number)
    );

    CREATE INDEX IF NOT EXISTS idx_monthly_duty_booking ON monthly_duty_logs(booking_id, day_number);

    CREATE TABLE IF NOT EXISTS booking_offers (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      partner_id TEXT NOT NULL REFERENCES users(id),
      sender_role TEXT NOT NULL CHECK(sender_role IN ('partner', 'passenger')),
      amount_pkr REAL NOT NULL,
      message TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'rejected', 'skipped')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS booking_skips (
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (booking_id, partner_id)
    );

    CREATE TABLE IF NOT EXISTS booking_applications (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      proposed_fare_pkr REAL NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      distance_to_pickup_km REAL,
      wallet_balance_snapshot_pkr REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'withdrawn')),
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(booking_id, partner_id)
    );

    CREATE INDEX IF NOT EXISTS idx_booking_apps_booking ON booking_applications(booking_id, status);
    CREATE INDEX IF NOT EXISTS idx_booking_apps_partner ON booking_applications(partner_id, status);

    CREATE TABLE IF NOT EXISTS booking_ratings (
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      passenger_id TEXT NOT NULL REFERENCES users(id),
      partner_id TEXT NOT NULL REFERENCES users(id),
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      tx_ref TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK(role IN ('passenger', 'partner', 'admin')),
      booking_id TEXT REFERENCES bookings(id),
      type TEXT NOT NULL CHECK(type IN ('credit', 'debit', 'commission', 'settlement', 'withdrawal')),
      amount_pkr REAL NOT NULL,
      payment_method TEXT NOT NULL CHECK(payment_method IN ('wallet', 'cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'admin_adjustment')),
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'pending', 'failed', 'rejected')),
      description TEXT NOT NULL,
      tid_ref TEXT DEFAULT '',
      proof_data_url TEXT DEFAULT '',
      admin_note TEXT DEFAULT '',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('passenger', 'partner', 'admin')),
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      booking_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('passenger', 'partner')),
      booking_id TEXT,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_progress', 'resolved')),
      admin_reply TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ride_messages (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL,
      sender_role TEXT NOT NULL CHECK(sender_role IN ('passenger', 'partner', 'system')),
      msg_type TEXT NOT NULL DEFAULT 'text' CHECK(msg_type IN ('text', 'voice', 'system')),
      body TEXT NOT NULL DEFAULT '',
      audio_data_url TEXT DEFAULT '',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      delivered_at TEXT DEFAULT NULL,
      read_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ride_messages_booking ON ride_messages(booking_id, created_at);

    CREATE TABLE IF NOT EXISTS ride_safety_events (
      id TEXT PRIMARY KEY,
      booking_id TEXT,
      reporter_id TEXT NOT NULL,
      reporter_role TEXT NOT NULL CHECK(reporter_role IN ('passenger', 'partner', 'admin', 'system')),
      event_type TEXT NOT NULL CHECK(event_type IN ('sos', 'acoustic_anomaly', 'route_deviation', 'fatigue_alert', 'vision_check')),
      severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical')),
      summary TEXT NOT NULL,
      ai_guidance TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'acknowledged', 'resolved')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_safety_events_status ON ride_safety_events(status, created_at);

    CREATE TABLE IF NOT EXISTS driver_telemetry (
      partner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      session_started_at TEXT NOT NULL DEFAULT (datetime('now')),
      continuous_drive_mins INTEGER NOT NULL DEFAULT 0,
      harsh_events_count INTEGER NOT NULL DEFAULT 0,
      fatigue_score INTEGER NOT NULL DEFAULT 10,
      fatigue_status TEXT NOT NULL DEFAULT 'alert' CHECK(fatigue_status IN ('alert', 'break_recommended', 'critical')),
      last_ai_tip TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('passenger', 'partner', 'admin')),
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      lat REAL,
      lng REAL,
      city TEXT DEFAULT 'Islamabad',
      vehicle_category_id TEXT DEFAULT '',
      vehicle_name TEXT DEFAULT '',
      is_online INTEGER NOT NULL DEFAULT 1,
      is_logged_in INTEGER NOT NULL DEFAULT 1,
      notify_push INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_push_subs_role_user ON push_subscriptions(role, user_id);

    CREATE TABLE IF NOT EXISTS dispatch_queue_logs (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL,
      partner_id TEXT NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      channel TEXT NOT NULL DEFAULT 'ws',
      status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent', 'acked', 'timeout', 'offline_push', 'cancelled', 'accepted')),
      latency_ms INTEGER,
      ack_source TEXT DEFAULT '',
      distance_km REAL,
      sent_at_ms INTEGER NOT NULL,
      resolved_at_ms INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_dispatch_logs_booking ON dispatch_queue_logs(booking_id);
    CREATE INDEX IF NOT EXISTS idx_dispatch_logs_partner_status ON dispatch_queue_logs(partner_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatch_unique_pair ON dispatch_queue_logs(booking_id, partner_id);

    CREATE TABLE IF NOT EXISTS account_deletion_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      full_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'passenger' CHECK(role IN ('passenger', 'partner', 'both')),
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_review', 'completed', 'rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS driver_routes (
      id TEXT PRIMARY KEY,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      service_types_json TEXT NOT NULL DEFAULT '["pick_and_drop","ride_sharing","fuel_sharing"]',
      start_address TEXT NOT NULL,
      start_lat REAL NOT NULL,
      start_lng REAL NOT NULL,
      end_address TEXT NOT NULL,
      end_lat REAL NOT NULL,
      end_lng REAL NOT NULL,
      leave_home_time TEXT NOT NULL,
      pickup_first_time TEXT NOT NULL DEFAULT '',
      end_arrival_time TEXT NOT NULL,
      return_departure_time TEXT NOT NULL DEFAULT '',
      return_arrival_time TEXT NOT NULL DEFAULT '',
      is_round_trip INTEGER NOT NULL DEFAULT 1,
      schedule_days_json TEXT NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri"]',
      package_days INTEGER NOT NULL DEFAULT 22,
      total_distance_km REAL NOT NULL DEFAULT 0,
      estimated_duration_min INTEGER NOT NULL DEFAULT 30,
      vehicle_category_id TEXT NOT NULL DEFAULT 'fleet-comfort',
      vehicle_name TEXT NOT NULL DEFAULT '',
      vehicle_number TEXT NOT NULL DEFAULT '',
      total_seats INTEGER NOT NULL DEFAULT 4,
      rate_per_km_pkr REAL NOT NULL DEFAULT 25,
      route_polyline_json TEXT NOT NULL DEFAULT '[]',
      stops_json TEXT NOT NULL DEFAULT '[]',
      seats_json TEXT NOT NULL DEFAULT '[]',
      vehicle_amenities_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_driver_routes_partner ON driver_routes(partner_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_driver_routes_active ON driver_routes(is_active, updated_at);

    CREATE TABLE IF NOT EXISTS route_seat_bookings (
      id TEXT PRIMARY KEY,
      route_id TEXT NOT NULL REFERENCES driver_routes(id) ON DELETE CASCADE,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      passenger_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      booking_id TEXT REFERENCES bookings(id) ON DELETE SET NULL,
      seat_numbers_json TEXT NOT NULL DEFAULT '[]',
      passenger_gender TEXT NOT NULL CHECK(passenger_gender IN ('ladies', 'gents')),
      passenger_pickup_address TEXT NOT NULL,
      passenger_pickup_lat REAL NOT NULL,
      passenger_pickup_lng REAL NOT NULL,
      passenger_dropoff_address TEXT NOT NULL,
      passenger_dropoff_lat REAL NOT NULL,
      passenger_dropoff_lng REAL NOT NULL,
      matched_pickup_stop TEXT NOT NULL DEFAULT '',
      matched_dropoff_stop TEXT NOT NULL DEFAULT '',
      pickup_eta TEXT NOT NULL DEFAULT '',
      dropoff_eta TEXT NOT NULL DEFAULT '',
      segment_distance_km REAL NOT NULL DEFAULT 0,
      total_fare_pkr REAL NOT NULL DEFAULT 0,
      upfront_pct REAL NOT NULL DEFAULT 10,
      company_paid_pkr REAL NOT NULL DEFAULT 0,
      driver_remaining_pkr REAL NOT NULL DEFAULT 0,
      payment_plan TEXT NOT NULL CHECK(payment_plan IN ('company_10pct', 'full_wallet')),
      payment_method TEXT NOT NULL CHECK(payment_method IN ('wallet', 'jazzcash', 'easypaisa', 'bank_transfer')),
      payment_ref TEXT NOT NULL DEFAULT '',
      tid_ref TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL CHECK(payment_status IN ('DEPOSIT_10PCT_PAID', 'FULL_PAID')),
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_route_seat_bookings_route ON route_seat_bookings(route_id, status);
    CREATE INDEX IF NOT EXISTS idx_route_seat_bookings_passenger ON route_seat_bookings(passenger_id, created_at);

    CREATE TABLE IF NOT EXISTS admin_ai_records (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('snapshot', 'memory', 'briefing')),
      category TEXT NOT NULL DEFAULT 'general',
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      spoken_summary TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      storage_location TEXT NOT NULL DEFAULT 'Admin AI Vault → Saved Archive',
      target_tab TEXT NOT NULL DEFAULT 'ai_assistant',
      created_by TEXT NOT NULL DEFAULT 'Super Admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_admin_ai_records_kind ON admin_ai_records(kind, created_at);

    CREATE TABLE IF NOT EXISTS partner_ai_verification_logs (
      id TEXT PRIMARY KEY,
      partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('AUTO_APPROVED', 'PENDING_MANUAL_REVIEW')),
      assigned_category_id TEXT NOT NULL,
      assigned_category_label TEXT NOT NULL,
      vehicle_type TEXT NOT NULL DEFAULT 'Car',
      make TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      model_year INTEGER,
      engine_cc INTEGER,
      plate_number_doc TEXT NOT NULL DEFAULT '',
      plate_number_photo TEXT NOT NULL DEFAULT '',
      plate_match INTEGER NOT NULL DEFAULT 0,
      visual_model_match INTEGER NOT NULL DEFAULT 0,
      owner_name TEXT NOT NULL DEFAULT '',
      full_name_cnic TEXT NOT NULL DEFAULT '',
      full_name_license TEXT NOT NULL DEFAULT '',
      name_match INTEGER NOT NULL DEFAULT 0,
      cnic_number TEXT NOT NULL DEFAULT '',
      license_number TEXT NOT NULL DEFAULT '',
      license_expiry_date TEXT NOT NULL DEFAULT '',
      license_vehicle_class TEXT NOT NULL DEFAULT '',
      license_valid INTEGER NOT NULL DEFAULT 0,
      confidence_score REAL NOT NULL DEFAULT 0,
      flags_json TEXT NOT NULL DEFAULT '[]',
      result_json TEXT NOT NULL DEFAULT '{}',
      images_checked_json TEXT NOT NULL DEFAULT '[]',
      category_locked INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_partner_ai_logs_partner ON partner_ai_verification_logs(partner_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_partner_ai_logs_status ON partner_ai_verification_logs(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS sponsored_ads (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      headline TEXT NOT NULL,
      description TEXT NOT NULL,
      image_url TEXT NOT NULL,
      cta_label TEXT NOT NULL,
      cta_type TEXT NOT NULL CHECK(cta_type IN ('whatsapp', 'phone', 'url')),
      cta_value TEXT NOT NULL,
      target_city TEXT NOT NULL DEFAULT 'All Pakistan',
      display_placement TEXT NOT NULL DEFAULT 'both' CHECK(display_placement IN ('slider', 'landing', 'both')),
      accent_tone TEXT NOT NULL DEFAULT 'gold' CHECK(accent_tone IN ('gold', 'emerald', 'blue', 'obsidian')),
      target_audience TEXT NOT NULL DEFAULT 'passenger' CHECK(target_audience IN ('passenger', 'partner', 'both')),
      card_shape TEXT NOT NULL DEFAULT 'standard' CHECK(card_shape IN ('standard', 'box', 'tall')),
      duration_days INTEGER NOT NULL DEFAULT 30,
      expires_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 100,
      views_count INTEGER NOT NULL DEFAULT 0,
      clicks_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_sponsored_ads_active ON sponsored_ads(is_active, sort_order, created_at);

    -- High-concurrency composite indexes for 5,000-10,000+ concurrent users
    CREATE INDEX IF NOT EXISTS idx_bookings_partner_status ON bookings(partner_id, status);
    CREATE INDEX IF NOT EXISTS idx_bookings_passenger_created ON bookings(passenger_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_bookings_status_created ON bookings(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_bookings_mode_status ON bookings(booking_mode, status);
    CREATE INDEX IF NOT EXISTS idx_booking_offers_booking ON booking_offers(booking_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_booking_offers_partner ON booking_offers(partner_id, booking_id);
    CREATE INDEX IF NOT EXISTS idx_partner_profiles_online ON partner_profiles(verification_status, is_online, vehicle_category_id);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON wallet_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_status_created ON wallet_transactions(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_role ON notifications(user_id, role, created_at);
    CREATE INDEX IF NOT EXISTS idx_otp_phone_role_expires ON otp_challenges(phone, role, expires_at);
  `);

  // Safe schema migrations for existing SQLite databases
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  const existingCols = new Set(userCols.map((c) => c.name));
  if (!existingCols.has('token_version')) {
    db.exec(`ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1`);
  }
  if (!existingCols.has('admin_setup_completed')) {
    db.exec(`ALTER TABLE users ADD COLUMN admin_setup_completed INTEGER NOT NULL DEFAULT 0`);
  }

  const fleetCols = new Set(
    (db.prepare(`PRAGMA table_info(fleet_categories)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!fleetCols.has('commission_enabled')) {
    db.exec(`ALTER TABLE fleet_categories ADD COLUMN commission_enabled INTEGER NOT NULL DEFAULT 0`);
  }

  const bookingCols = new Set(
    (db.prepare(`PRAGMA table_info(bookings)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  const bookingMigrations: Array<[string, string]> = [
    ['priority_partner_id', `ALTER TABLE bookings ADD COLUMN priority_partner_id TEXT DEFAULT ''`],
    ['commission_pct', `ALTER TABLE bookings ADD COLUMN commission_pct REAL NOT NULL DEFAULT 15`],
    ['commission_deducted', `ALTER TABLE bookings ADD COLUMN commission_deducted INTEGER NOT NULL DEFAULT 0`],
    ['partner_lat', `ALTER TABLE bookings ADD COLUMN partner_lat REAL`],
    ['partner_lng', `ALTER TABLE bookings ADD COLUMN partner_lng REAL`],
    ['passenger_lat_live', `ALTER TABLE bookings ADD COLUMN passenger_lat_live REAL`],
    ['passenger_lng_live', `ALTER TABLE bookings ADD COLUMN passenger_lng_live REAL`],
    ['passenger_location_at', `ALTER TABLE bookings ADD COLUMN passenger_location_at TEXT`],
    ['chained_partner_id', `ALTER TABLE bookings ADD COLUMN chained_partner_id TEXT DEFAULT NULL`],
    ['chained_after_booking_id', `ALTER TABLE bookings ADD COLUMN chained_after_booking_id TEXT DEFAULT NULL`],
    ['chained_score', `ALTER TABLE bookings ADD COLUMN chained_score REAL`],
    ['chained_assigned_at', `ALTER TABLE bookings ADD COLUMN chained_assigned_at TEXT`],
    ['escrow_balance_pkr', `ALTER TABLE bookings ADD COLUMN escrow_balance_pkr REAL NOT NULL DEFAULT 0`],
    ['escrow_released_pkr', `ALTER TABLE bookings ADD COLUMN escrow_released_pkr REAL NOT NULL DEFAULT 0`],
    ['escrow_commission_pkr', `ALTER TABLE bookings ADD COLUMN escrow_commission_pkr REAL NOT NULL DEFAULT 0`],
    ['cancelled_by_role', `ALTER TABLE bookings ADD COLUMN cancelled_by_role TEXT DEFAULT ''`],
    ['cancellation_reason', `ALTER TABLE bookings ADD COLUMN cancellation_reason TEXT DEFAULT ''`],
    ['cancellation_penalty_pkr', `ALTER TABLE bookings ADD COLUMN cancellation_penalty_pkr REAL NOT NULL DEFAULT 0`],
    ['monthly_wallet_rule', `ALTER TABLE bookings ADD COLUMN monthly_wallet_rule TEXT NOT NULL DEFAULT 'passenger_advance'`],
    ['passenger_agreement_signed', `ALTER TABLE bookings ADD COLUMN passenger_agreement_signed INTEGER NOT NULL DEFAULT 0`],
    ['passenger_agreement_at', `ALTER TABLE bookings ADD COLUMN passenger_agreement_at TEXT DEFAULT NULL`],
    ['driver_agreement_signed', `ALTER TABLE bookings ADD COLUMN driver_agreement_signed INTEGER NOT NULL DEFAULT 0`],
    ['driver_agreement_at', `ALTER TABLE bookings ADD COLUMN driver_agreement_at TEXT DEFAULT NULL`],
    ['advance_commission_pkr', `ALTER TABLE bookings ADD COLUMN advance_commission_pkr REAL NOT NULL DEFAULT 0`],
    ['advance_commission_paid_pkr', `ALTER TABLE bookings ADD COLUMN advance_commission_paid_pkr REAL NOT NULL DEFAULT 0`],
    ['advance_topup_tx_id', `ALTER TABLE bookings ADD COLUMN advance_topup_tx_id TEXT DEFAULT NULL`],
    ['contact_unlocked', `ALTER TABLE bookings ADD COLUMN contact_unlocked INTEGER NOT NULL DEFAULT 0`],
  ];
  for (const [col, sql] of bookingMigrations) {
    if (!bookingCols.has(col)) db.exec(sql);
  }

  const appCols = new Set(
    (db.prepare(`PRAGMA table_info(booking_applications)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!appCols.has('reviewed_at')) {
    db.exec(`ALTER TABLE booking_applications ADD COLUMN reviewed_at TEXT DEFAULT NULL`);
  }

  const dutyCols = new Set(
    (db.prepare(`PRAGMA table_info(monthly_duty_logs)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  const dutyMigrations: Array<[string, string]> = [
    ['morning_driver_at', `ALTER TABLE monthly_duty_logs ADD COLUMN morning_driver_at TEXT DEFAULT NULL`],
    ['morning_passenger_at', `ALTER TABLE monthly_duty_logs ADD COLUMN morning_passenger_at TEXT DEFAULT NULL`],
    ['evening_driver_at', `ALTER TABLE monthly_duty_logs ADD COLUMN evening_driver_at TEXT DEFAULT NULL`],
    ['evening_passenger_at', `ALTER TABLE monthly_duty_logs ADD COLUMN evening_passenger_at TEXT DEFAULT NULL`],
  ];
  const driverRouteCols = new Set(
    (db.prepare(`PRAGMA table_info(driver_routes)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!driverRouteCols.has('vehicle_amenities_json')) {
    db.exec(`ALTER TABLE driver_routes ADD COLUMN vehicle_amenities_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!driverRouteCols.has('per_passenger_fare_pkr')) {
    db.exec(`ALTER TABLE driver_routes ADD COLUMN per_passenger_fare_pkr REAL NOT NULL DEFAULT 0`);
  }
  const routeSeatBookingCols = new Set(
    (db.prepare(`PRAGMA table_info(route_seat_bookings)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!routeSeatBookingCols.has('trip_direction')) {
    db.exec(`ALTER TABLE route_seat_bookings ADD COLUMN trip_direction TEXT NOT NULL DEFAULT 'both'`);
  }
  if (!routeSeatBookingCols.has('booking_package_type')) {
    db.exec(`ALTER TABLE route_seat_bookings ADD COLUMN booking_package_type TEXT NOT NULL DEFAULT 'monthly'`);
  }
  if (!routeSeatBookingCols.has('package_days')) {
    db.exec(`ALTER TABLE route_seat_bookings ADD COLUMN package_days INTEGER NOT NULL DEFAULT 22`);
  }
  if (!routeSeatBookingCols.has('cancelled_at')) {
    db.exec(`ALTER TABLE route_seat_bookings ADD COLUMN cancelled_at TEXT DEFAULT NULL`);
  }
  for (const [col, sql] of dutyMigrations) {
    if (!dutyCols.has(col)) db.exec(sql);
  }

  const adCols = new Set(
    (db.prepare(`PRAGMA table_info(sponsored_ads)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!adCols.has('target_audience')) {
    db.exec(`ALTER TABLE sponsored_ads ADD COLUMN target_audience TEXT NOT NULL DEFAULT 'passenger'`);
  }
  if (!adCols.has('card_shape')) {
    db.exec(`ALTER TABLE sponsored_ads ADD COLUMN card_shape TEXT NOT NULL DEFAULT 'standard'`);
  }

  const profileCols = new Set(
    (db.prepare(`PRAGMA table_info(partner_profiles)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  const profileMigrations: Array<[string, string]> = [
    ['handle', `ALTER TABLE partner_profiles ADD COLUMN handle TEXT DEFAULT ''`],
    ['bio', `ALTER TABLE partner_profiles ADD COLUMN bio TEXT DEFAULT ''`],
    ['cover_photo_url', `ALTER TABLE partner_profiles ADD COLUMN cover_photo_url TEXT DEFAULT ''`],
    ['cover_is_public', `ALTER TABLE partner_profiles ADD COLUMN cover_is_public INTEGER NOT NULL DEFAULT 1`],
    ['avatar_url', `ALTER TABLE partner_profiles ADD COLUMN avatar_url TEXT DEFAULT ''`],
    ['avatar_is_public', `ALTER TABLE partner_profiles ADD COLUMN avatar_is_public INTEGER NOT NULL DEFAULT 1`],
    ['profile_published', `ALTER TABLE partner_profiles ADD COLUMN profile_published INTEGER NOT NULL DEFAULT 0`],
    ['profile_template', `ALTER TABLE partner_profiles ADD COLUMN profile_template TEXT DEFAULT 'clean_light'`],
    ['showcase_gallery', `ALTER TABLE partner_profiles ADD COLUMN showcase_gallery TEXT NOT NULL DEFAULT '[]'`],
    ['reference_phone', `ALTER TABLE partner_profiles ADD COLUMN reference_phone TEXT DEFAULT ''`],
    ['instant_booking_enabled', `ALTER TABLE partner_profiles ADD COLUMN instant_booking_enabled INTEGER NOT NULL DEFAULT 1`],
    ['is_busy', `ALTER TABLE partner_profiles ADD COLUMN is_busy INTEGER NOT NULL DEFAULT 0`],
    ['active_booking_id', `ALTER TABLE partner_profiles ADD COLUMN active_booking_id TEXT DEFAULT NULL`],
    ['accept_lower_categories', `ALTER TABLE partner_profiles ADD COLUMN accept_lower_categories INTEGER NOT NULL DEFAULT 1`],
    ['father_name', `ALTER TABLE partner_profiles ADD COLUMN father_name TEXT DEFAULT ''`],
    ['cnic_issue_date', `ALTER TABLE partner_profiles ADD COLUMN cnic_issue_date TEXT DEFAULT ''`],
    ['owner_name', `ALTER TABLE partner_profiles ADD COLUMN owner_name TEXT DEFAULT ''`],
    ['tax_paid_status', `ALTER TABLE partner_profiles ADD COLUMN tax_paid_status TEXT DEFAULT ''`],
    ['tax_due_date', `ALTER TABLE partner_profiles ADD COLUMN tax_due_date TEXT DEFAULT ''`],
  ];
  for (const [col, sql] of profileMigrations) {
    if (!profileCols.has(col)) db.exec(sql);
  }
  const msgCols = new Set(
    (db.prepare(`PRAGMA table_info(ride_messages)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!msgCols.has('delivered_at')) {
    db.exec(`ALTER TABLE ride_messages ADD COLUMN delivered_at TEXT DEFAULT NULL`);
  }
  if (!msgCols.has('read_at')) {
    db.exec(`ALTER TABLE ride_messages ADD COLUMN read_at TEXT DEFAULT NULL`);
  }
  const hasLowerCatMigration = db
    .prepare(`SELECT 1 FROM platform_settings WHERE key = 'migrated_accept_lower_categories_default_v1'`)
    .get();
  if (!hasLowerCatMigration) {
    db.exec(`UPDATE partner_profiles SET accept_lower_categories = 1 WHERE COALESCE(accept_lower_categories, 0) = 0`);
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES ('migrated_accept_lower_categories_default_v1', '1')`).run();
  }

  const docTableMeta = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'partner_documents'`)
    .get() as { sql?: string } | undefined;
  if (
    docTableMeta?.sql &&
    (!docTableMeta.sql.includes('driving_licence_back') ||
      !docTableMeta.sql.includes('vehicle_registration_back') ||
      !docTableMeta.sql.includes('character_certificate'))
  ) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        DROP TABLE IF EXISTS partner_documents_v2;
        CREATE TABLE partner_documents_v2 (
          id TEXT PRIMARY KEY,
          partner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          doc_type TEXT NOT NULL CHECK(doc_type IN ('profile_photo', 'cnic_front', 'cnic_back', 'driving_licence', 'driving_licence_back', 'vehicle_registration', 'vehicle_registration_back', 'vehicle_photo', 'character_certificate')),
          file_name TEXT NOT NULL,
          file_data_url TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
          expiry_date TEXT DEFAULT '',
          review_notes TEXT DEFAULT '',
          is_public INTEGER NOT NULL DEFAULT 0,
          uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(partner_id, doc_type)
        );
        INSERT INTO partner_documents_v2 (id, partner_id, doc_type, file_name, file_data_url, status, expiry_date, review_notes, is_public, uploaded_at)
        SELECT id, partner_id, doc_type, file_name, file_data_url, status, expiry_date, review_notes, COALESCE(is_public, 0), uploaded_at
        FROM partner_documents;
        DROP TABLE partner_documents;
        ALTER TABLE partner_documents_v2 RENAME TO partner_documents;
      `);
    })();
    db.pragma('foreign_keys = ON');
  } else {
    const docCols = new Set(
      (db.prepare(`PRAGMA table_info(partner_documents)`).all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!docCols.has('is_public')) {
      db.exec(`ALTER TABLE partner_documents ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0`);
    }
  }
  if (!existingCols.has('recovery_phrase_hash')) {
    db.exec(`ALTER TABLE users ADD COLUMN recovery_phrase_hash TEXT DEFAULT ''`);
  }
  if (!existingCols.has('recovery_key_hash')) {
    db.exec(`ALTER TABLE users ADD COLUMN recovery_key_hash TEXT DEFAULT ''`);
  }
  if (!existingCols.has('failed_admin_attempts')) {
    db.exec(`ALTER TABLE users ADD COLUMN failed_admin_attempts INTEGER NOT NULL DEFAULT 0`);
  }
  if (!existingCols.has('admin_locked_until')) {
    db.exec(`ALTER TABLE users ADD COLUMN admin_locked_until INTEGER NOT NULL DEFAULT 0`);
  }

  // Safely upgrade wallet_transactions constraints/columns for pending top-up approvals & admin adjustments
  const wtTableMeta = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'wallet_transactions'`)
    .get() as { sql?: string } | undefined;
  if (wtTableMeta?.sql && (!wtTableMeta.sql.includes('admin_adjustment') || !wtTableMeta.sql.includes("'rejected'"))) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        CREATE TABLE wallet_transactions_v2 (
          id TEXT PRIMARY KEY,
          tx_ref TEXT UNIQUE NOT NULL,
          user_id TEXT NOT NULL REFERENCES users(id),
          role TEXT NOT NULL CHECK(role IN ('passenger', 'partner', 'admin')),
          booking_id TEXT REFERENCES bookings(id),
          type TEXT NOT NULL CHECK(type IN ('credit', 'debit', 'commission', 'settlement', 'withdrawal')),
          amount_pkr REAL NOT NULL,
          payment_method TEXT NOT NULL CHECK(payment_method IN ('wallet', 'cash', 'jazzcash', 'easypaisa', 'bank_transfer', 'admin_adjustment')),
          status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'pending', 'failed', 'rejected')),
          description TEXT NOT NULL,
          tid_ref TEXT DEFAULT '',
          proof_data_url TEXT DEFAULT '',
          admin_note TEXT DEFAULT '',
          reviewed_by TEXT DEFAULT '',
          reviewed_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO wallet_transactions_v2 (id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description, created_at)
        SELECT id, tx_ref, user_id, role, booking_id, type, amount_pkr, payment_method, status, description, created_at
        FROM wallet_transactions;
        DROP TABLE wallet_transactions;
        ALTER TABLE wallet_transactions_v2 RENAME TO wallet_transactions;
      `);
    })();
    db.pragma('foreign_keys = ON');
  } else {
    const wtCols = new Set(
      (db.prepare(`PRAGMA table_info(wallet_transactions)`).all() as Array<{ name: string }>).map((c) => c.name)
    );
    const wtMigrations: Array<[string, string]> = [
      ['tid_ref', `ALTER TABLE wallet_transactions ADD COLUMN tid_ref TEXT DEFAULT ''`],
      ['proof_data_url', `ALTER TABLE wallet_transactions ADD COLUMN proof_data_url TEXT DEFAULT ''`],
      ['admin_note', `ALTER TABLE wallet_transactions ADD COLUMN admin_note TEXT DEFAULT ''`],
      ['reviewed_by', `ALTER TABLE wallet_transactions ADD COLUMN reviewed_by TEXT DEFAULT ''`],
      ['reviewed_at', `ALTER TABLE wallet_transactions ADD COLUMN reviewed_at TEXT DEFAULT NULL`],
    ];
    for (const [col, sql] of wtMigrations) {
      if (!wtCols.has(col)) db.exec(sql);
    }
  }

  seedInitialData();
}

function seedInitialData() {
  // 1. Seed Super Admin identity with a ready-to-use default password (ProRider#78600).
  const adminRow = db
    .prepare('SELECT id, admin_setup_completed FROM users WHERE email = ? AND role = ?')
    .get(SUPER_ADMIN_EMAIL, 'admin') as { id: string; admin_setup_completed: number } | undefined;

  if (!adminRow || adminRow.admin_setup_completed !== 1) {
    const defaultAdminPassHash = hashPassword('ProRider#78600');
    const defaultRecoveryPhraseHash = hashPassword('ProRiderRecovery786');
    const defaultRecoveryKeyHash = hashPassword('PRK-7860-7860-7860-7860');

    if (!adminRow) {
      db.prepare(`
        INSERT INTO users (
          id, role, full_name, phone, whatsapp, email, password_hash, city, phone_verified,
          status, admin_setup_completed, recovery_phrase_hash, recovery_key_hash
        ) VALUES (?, 'admin', ?, ?, ?, ?, ?, 'Islamabad', 1, 'active', 1, ?, ?)
      `).run(
        'admin-super-01',
        'PRO RIDER AI Super Admin',
        '03125007782',
        '03125007782',
        SUPER_ADMIN_EMAIL,
        defaultAdminPassHash,
        defaultRecoveryPhraseHash,
        defaultRecoveryKeyHash
      );
    } else {
      db.prepare(`
        UPDATE users
        SET password_hash = ?,
            admin_setup_completed = 1,
            recovery_phrase_hash = COALESCE(NULLIF(recovery_phrase_hash, ''), ?),
            recovery_key_hash = COALESCE(NULLIF(recovery_key_hash, ''), ?)
        WHERE id = ?
      `).run(defaultAdminPassHash, defaultRecoveryPhraseHash, defaultRecoveryKeyHash, adminRow.id);
    }
  }

  // 2. Seed / Upsert Complete Fleet Categories conforming to user rules and screenshots
  const upsertFleet = db.prepare(`
    INSERT INTO fleet_categories (
      id, slug, name, tagline, image_url, seating_capacity, base_fare_pkr,
      per_km_min_pkr, per_km_max_pkr, waiting_charge_per_min, extra_stop_pkr,
      commission_pct, services_eligible, is_active, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      tagline = excluded.tagline,
      image_url = CASE
        WHEN fleet_categories.image_url = ''
          OR fleet_categories.image_url IS NULL
          OR fleet_categories.image_url LIKE 'https://images.unsplash.com/%'
          OR fleet_categories.image_url LIKE '/src/assets/images/fleet_%'
          OR fleet_categories.image_url LIKE '/assets/aistudio/%'
          OR fleet_categories.image_url LIKE '/assets/fleet/%'
        THEN excluded.image_url
        ELSE fleet_categories.image_url
      END,
      seating_capacity = excluded.seating_capacity,
      base_fare_pkr = excluded.base_fare_pkr,
      per_km_min_pkr = excluded.per_km_min_pkr,
      per_km_max_pkr = excluded.per_km_max_pkr,
      services_eligible = excluded.services_eligible,
      sort_order = excluded.sort_order
  `);

  const initialFleet = [
    {
      id: 'fleet-economy',
      slug: 'economy',
      name: 'Economy · اکانومی',
      tagline: '3 seats · 1 bag · Hatchback (Suzuki Alto / Mira / WagonR)',
      image_url: '/assets/aistudio/Meta_AI_938412592_1653759972462338_1383437960980148074_n_20261220_192830_70c4bbce.webp',
      seating_capacity: 3,
      base_fare_pkr: 120,
      per_km_min_pkr: 45,
      per_km_max_pkr: 55,
      waiting_charge_per_min: 5,
      extra_stop_pkr: 50,
      commission_pct: 12,
      services: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
      sort_order: 1,
    },
    {
      id: 'fleet-comfort',
      slug: 'comfort',
      name: 'Comfort · کمفرٹ',
      tagline: '4 seats · 2 bags · Compact AC Car (Honda City / Swift / Cultus)',
      image_url: '/assets/aistudio/Meta_AI_963451427_1717476860160521_3621702371557095863_n_20261220_193656_4c83acb7.webp',
      seating_capacity: 4,
      base_fare_pkr: 200,
      per_km_min_pkr: 50,
      per_km_max_pkr: 60,
      waiting_charge_per_min: 6,
      extra_stop_pkr: 60,
      commission_pct: 14,
      services: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
      sort_order: 2,
    },
    {
      id: 'fleet-comfort-plus',
      slug: 'comfort-plus',
      name: 'Comfort Plus · کمفرٹ پلس',
      tagline: '4 seats · 2 bags · AC Sedan (Toyota Corolla GLi / Yaris)',
      image_url: '/assets/aistudio/Meta_AI_966884383_1170668792552258_512344766046534120_n_20261220_193636_1fb9cff9.webp',
      seating_capacity: 4,
      base_fare_pkr: 300,
      per_km_min_pkr: 60,
      per_km_max_pkr: 80,
      waiting_charge_per_min: 7,
      extra_stop_pkr: 70,
      commission_pct: 14,
      services: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
      sort_order: 3,
    },
    {
      id: 'fleet-sedan',
      slug: 'sedan',
      name: 'Sedan · سیڈان',
      tagline: '4 seats · 3 bags · Executive Sedan (Honda Civic / Corolla Altis)',
      image_url: '/assets/aistudio/Meta_AI_966462300_1710004010911464_7382079506345021955_n_20261220_193644_0cb0eb20.webp',
      seating_capacity: 4,
      base_fare_pkr: 550,
      per_km_min_pkr: 55,
      per_km_max_pkr: 65,
      waiting_charge_per_min: 8,
      extra_stop_pkr: 75,
      commission_pct: 15,
      services: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
      is_active: 0,
      sort_order: 4,
    },
    {
      id: 'fleet-suv',
      slug: 'suv',
      name: 'SUV · ایس یو وی',
      tagline: '6 seats · 4 bags · SUV (Toyota Fortuner / Sportage / BR-V)',
      image_url: '/assets/aistudio/Meta_AI_968872454_1171674315230799_1907169614274321221_n_20261220_193620_a55dc3ba.webp',
      seating_capacity: 6,
      base_fare_pkr: 650,
      per_km_min_pkr: 60,
      per_km_max_pkr: 75,
      waiting_charge_per_min: 10,
      extra_stop_pkr: 100,
      commission_pct: 16,
      services: ['pick_and_drop', 'ride_sharing', 'fuel_sharing'],
      is_active: 0,
      sort_order: 5,
    },
    {
      id: 'fleet-premium',
      slug: 'premium',
      name: 'Premium · پریمیم',
      tagline: '4 seats · 3 bags · Premium Class (Mercedes / Executive Chauffeur)',
      image_url: '/assets/aistudio/Meta_AI_939138036_3898349336970966_3638062117093382662_n_20261220_193629_82113bb3.webp',
      seating_capacity: 4,
      base_fare_pkr: 760,
      per_km_min_pkr: 75,
      per_km_max_pkr: 95,
      waiting_charge_per_min: 12,
      extra_stop_pkr: 120,
      commission_pct: 18,
      services: ['pick_and_drop', 'fuel_sharing'],
      is_active: 1,
      sort_order: 6,
    },
    {
      id: 'fleet-luxury',
      slug: 'luxury',
      name: 'Luxury · لگژری',
      tagline: '6 seats · 4 bags · Luxury VIP (Toyota Prado / Land Cruiser)',
      image_url: '/assets/aistudio/Meta_AI_964923116_1314727464185001_8829845667443895853_n_20261220_193609_78635566.webp',
      seating_capacity: 6,
      base_fare_pkr: 870,
      per_km_min_pkr: 70,
      per_km_max_pkr: 100,
      waiting_charge_per_min: 15,
      extra_stop_pkr: 150,
      commission_pct: 20,
      services: ['pick_and_drop'],
      is_active: 0,
      sort_order: 7,
    },
    {
      id: 'fleet-van-7',
      slug: 'van-7',
      name: 'Van · 7-seater · وین',
      tagline: '7 seats · 3 bags · Van (Suzuki Every / Bolan / APV)',
      image_url: '/assets/aistudio/Meta_AI_938412509_1179278987917868_1209548770311090891_n_20261220_192943_a88d7ba0.webp',
      seating_capacity: 7,
      base_fare_pkr: 980,
      per_km_min_pkr: 20,
      per_km_max_pkr: 30,
      waiting_charge_per_min: 7,
      extra_stop_pkr: 60,
      commission_pct: 15,
      services: ['pick_and_drop'],
      sort_order: 8,
    },
    {
      id: 'fleet-van-12',
      slug: 'van-12',
      name: 'Van · 12-seater · وین',
      tagline: '12 seats · 6 bags · Van (12-seater Toyota HiAce)',
      image_url: '/assets/aistudio/Meta_AI_hiace_12seater_light_20261220_193340_58f53b55.jpg',
      seating_capacity: 12,
      base_fare_pkr: 1090,
      per_km_min_pkr: 20,
      per_km_max_pkr: 30,
      waiting_charge_per_min: 8,
      extra_stop_pkr: 80,
      commission_pct: 15,
      services: ['pick_and_drop'],
      sort_order: 9,
    },
    {
      id: 'fleet-van-15',
      slug: 'van-15',
      name: 'Van · 15-seater High Roof · وین',
      tagline: '15 seats · 8 bags · High Roof Van (15-seater Grand Cabin)',
      image_url: '/assets/aistudio/Meta_AI_964771876_1733615588196160_2313016933793675074_n_20261220_193421_9c1f52b5.webp',
      seating_capacity: 15,
      base_fare_pkr: 1200,
      per_km_min_pkr: 15,
      per_km_max_pkr: 25,
      waiting_charge_per_min: 10,
      extra_stop_pkr: 100,
      commission_pct: 15,
      services: ['pick_and_drop'],
      sort_order: 10,
    },
    {
      id: 'fleet-coaster',
      slug: 'coaster',
      name: 'Coaster / Group Transport · کوسٹر',
      tagline: '28 seats · 15 bags · Coaster (28-seater corporate & university)',
      image_url: '/assets/aistudio/Meta_AI_coaster_12seater_light_20261220_193215_dd5ead91.jpg',
      seating_capacity: 28,
      base_fare_pkr: 1360,
      per_km_min_pkr: 10,
      per_km_max_pkr: 20,
      waiting_charge_per_min: 12,
      extra_stop_pkr: 150,
      commission_pct: 15,
      services: ['pick_and_drop'],
      sort_order: 11,
    },
    {
      id: 'fleet-bike',
      slug: 'bike',
      name: 'Motorcycle / Bike · موٹر سائیکل',
      tagline: '1 seats · 0 bags · Motorcycle (Express single rider)',
      image_url: '/assets/aistudio/Meta_AI_964670730_1206342605688215_3946850985010549654_n_20261220_193947_466153c9.webp',
      seating_capacity: 1,
      base_fare_pkr: 60,
      per_km_min_pkr: 10,
      per_km_max_pkr: 18,
      waiting_charge_per_min: 3,
      extra_stop_pkr: 25,
      commission_pct: 10,
      services: ['pick_and_drop', 'ride_sharing'],
      sort_order: 12,
    },
    {
      id: 'fleet-rickshaw',
      slug: 'rickshaw',
      name: 'City Rickshaw · رکشہ',
      tagline: '3 seats · 1 bags · Auto Rickshaw (Short-hop city travel)',
      image_url: '/assets/aistudio/Meta_AI_939138014_1202315322749137_3900312328993382595_n_20261221_115704_a4989412.webp',
      seating_capacity: 3,
      base_fare_pkr: 120,
      per_km_min_pkr: 15,
      per_km_max_pkr: 22,
      waiting_charge_per_min: 3,
      extra_stop_pkr: 30,
      commission_pct: 12,
      services: ['pick_and_drop'],
      sort_order: 13,
    },
  ];

  for (const item of initialFleet) {
    upsertFleet.run(
      item.id,
      item.slug,
      item.name,
      item.tagline,
      item.image_url,
      item.seating_capacity,
      item.base_fare_pkr,
      item.per_km_min_pkr,
      item.per_km_max_pkr,
      item.waiting_charge_per_min,
      item.extra_stop_pkr,
      item.commission_pct,
      JSON.stringify(item.services),
      (item as { is_active?: number }).is_active ?? 1,
      item.sort_order
    );
  }

  // 3. Seed Service Zones
  const zoneCount = (db.prepare('SELECT COUNT(*) as c FROM service_zones').get() as { c: number }).c;
  if (zoneCount === 0) {
    const insertZone = db.prepare(`
      INSERT INTO service_zones (id, city, area_name, center_lat, center_lng, radius_km, demand_level, rickshaw_enabled, rickshaw_rate_pkr, rickshaw_hours, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertZone.run('zone-isb-f10', 'Islamabad', 'F-10 / G-10 / F-11 Sectors', 33.6968, 73.0125, 10, 'high', 1, 20, '6 AM - 10 PM');
    insertZone.run('zone-isb-blue', 'Islamabad', 'Blue Area / Centaurus / F-6', 33.7077, 73.0501, 12, 'high', 1, 22, '6 AM - 11 PM');
    insertZone.run('zone-rwp-saddar', 'Rawalpindi', 'Saddar / Bahria Town / Chaklala', 33.5973, 73.0479, 14, 'medium', 1, 20, '6 AM - 10 PM');
    insertZone.run('zone-lhr-gulberg', 'Lahore', 'Mall Road / Liberty / Gulberg', 31.5102, 74.3441, 15, 'high', 1, 22, '6 AM - 11 PM');
    insertZone.run('zone-khi-clifton', 'Karachi', 'Clifton / DHA / Shahrah-e-Faisal', 24.8138, 67.0299, 18, 'medium', 0, 25, '7 AM - 10 PM');
  }

  // 4. Seed Monthly Packages
  const pkgCount = (db.prepare('SELECT COUNT(*) as c FROM monthly_packages').get() as { c: number }).c;
  if (pkgCount === 0) {
    const insertPkg = db.prepare(`
      INSERT INTO monthly_packages (id, name, service_type, vehicle_category_id, duration_days, trips_included, discount_pct, base_monthly_pkr, description, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertPkg.run(
      'pkg-office-commute',
      'Office Executive Monthly (22 Days)',
      'pick_and_drop',
      'fleet-comfort-plus',
      22,
      44,
      18,
      26500,
      'Dedicated morning pickup & evening drop-off Mon–Fri with fixed Pro Partner and guaranteed punctuality.',
    );
    insertPkg.run(
      'pkg-university-share',
      'University & College Ride Share (22 Days)',
      'ride_sharing',
      'fleet-economy',
      22,
      44,
      25,
      12800,
      'Verified seat-sharing commuter plan for students & faculty along sector corridors.',
    );
    insertPkg.run(
      'pkg-fuel-pool',
      'Car-Owner Fuel Sharing Pool (30 Days)',
      'fuel_sharing',
      'fleet-comfort',
      30,
      40,
      20,
      15400,
      'Transparent fuel-cost split along daily Islamabad–Rawalpindi and Lahore expressways.',
    );
  }

  // 5. Seed / Upsert Platform Settings
  const insertSetting = db.prepare('INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)');
  insertSetting.run('go_now_min_offer_pct', '80');
  insertSetting.run('go_now_max_offer_pct', '135');
  insertSetting.run('schedule_default_pickup', '09:15 AM');
  insertSetting.run('schedule_default_drop', '06:00 PM');
  insertSetting.run('schedule_allowed_days', JSON.stringify(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']));
  insertSetting.run('schedule_rate_per_km', '38');
  insertSetting.run('support_whatsapp', '03125007782');
  insertSetting.run('support_email', 'ProRider.pk786@gmail.com');

  // Exact user-specified cross-calculation tariff rules
  insertSetting.run('rate_economy_pick_drop_min', '25');
  insertSetting.run('rate_economy_pick_drop_max', '35');
  insertSetting.run('rate_economy_ride_share_min', '20');
  insertSetting.run('rate_economy_ride_share_max', '30');
  insertSetting.run('rate_economy_fuel_share_min', '18');
  insertSetting.run('rate_economy_fuel_share_max', '28');
  insertSetting.run('rate_comfort_addon_per_km', '5');
  insertSetting.run('rate_sedan_addon_per_km', '20');
  insertSetting.run('rate_luxury_multiplier_pct', '10');
  insertSetting.run('rate_comfort_pick_drop_min', '30');
  insertSetting.run('rate_comfort_pick_drop_max', '40');
  insertSetting.run('rate_comfort_plus_pick_drop_min', '40');
  insertSetting.run('rate_comfort_plus_pick_drop_max', '50');
  insertSetting.run('rate_luxury_pick_drop_min', '70');
  insertSetting.run('rate_luxury_pick_drop_max', '100');
  insertSetting.run('rate_van_7_min', '20');
  insertSetting.run('rate_van_7_max', '30');
  insertSetting.run('rate_van_12_min', '20');
  insertSetting.run('rate_van_12_max', '30');
  insertSetting.run('rate_van_15_min', '15');
  insertSetting.run('rate_van_15_max', '25');
  insertSetting.run('rate_coaster_min', '10');
  insertSetting.run('rate_coaster_max', '20');
  insertSetting.run('min_partner_wallet_pkr', '500');
  insertSetting.run('instant_commission_enabled', '0');
  insertSetting.run('instant_commission_pct', '0');
  insertSetting.run('use_global_instant_commission', '0');
  insertSetting.run('commission_deduction_mode', 'on_accept');
  insertSetting.run('min_monthly_partner_wallet_pkr', '0');
  insertSetting.run('monthly_commission_pct', '10');
  insertSetting.run('monthly_escrow_mode', 'per_duty_release');
  insertSetting.run('monthly_wallet_rule', 'passenger_advance');
  insertSetting.run('monthly_request_expiry_hours', '24');
  insertSetting.run('require_driver_proximity_for_arrived', '0');
  insertSetting.run('driver_call_alert_enabled', '1');
  insertSetting.run('driver_ring_duration_sec', '10');
  insertSetting.run('dispatch_radius_km', '10');
  insertSetting.run('driver_cancel_enabled', '0');
  insertSetting.run('cancellation_penalty_enabled', '1');
  insertSetting.run('cancellation_grace_sec', '10');
  insertSetting.run('min_cancellation_fee_pkr', '100');
  // Strict Vehicle Model Year & Auto-Scan Policy defaults
  insertSetting.run('allow_below_min_model_year', '0');
  insertSetting.run('min_car_model_year', '2010');
  insertSetting.run('min_van_model_year', '2015');
  insertSetting.run('min_bike_model_year', '2010');
  insertSetting.run('min_rickshaw_model_year', '2010');

  // Global Theme & Layout Studio defaults (inserted only if not yet configured by Admin)
  insertSetting.run('app_theme', 'classic-ivory');
  insertSetting.run('home_layout', 'onboarding');
  insertSetting.run('auth_layout', 'onboarding-carousel');
  insertSetting.run('theme_force_global', '0');
  insertSetting.run('theme_updated_at', '0');

  // One-time idempotent migrations so existing DBs hide Sedan/SUV/Luxury by default
  // and enable 10s incoming call alerts while preserving any future Admin panel changes.
  const disableFleetMig = db
    .prepare('SELECT value FROM platform_settings WHERE key = ?')
    .get('migration_disable_sedan_suv_luxury_v1') as { value?: string } | undefined;
  if (!disableFleetMig) {
    db.prepare(`UPDATE fleet_categories SET is_active = 0 WHERE id IN ('fleet-sedan', 'fleet-suv', 'fleet-luxury')`).run();
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'migration_disable_sedan_suv_luxury_v1',
      '1'
    );
  }

  const callAlertMig = db
    .prepare('SELECT value FROM platform_settings WHERE key = ?')
    .get('migration_driver_call_10s_v1') as { value?: string } | undefined;
  if (!callAlertMig) {
    const existingDur = db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get('driver_ring_duration_sec') as { value?: string } | undefined;
    if (!existingDur || existingDur.value === '5' || existingDur.value === '0') {
      db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
        'driver_ring_duration_sec',
        '10'
      );
    }
    db.prepare(`INSERT OR IGNORE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'driver_call_alert_enabled',
      '1'
    );
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'migration_driver_call_10s_v1',
      '1'
    );
  }

  const instantFreeMig = db
    .prepare('SELECT value FROM platform_settings WHERE key = ?')
    .get('migration_instant_free_v1') as { value?: string } | undefined;
  if (!instantFreeMig) {
    db.prepare(`UPDATE fleet_categories SET commission_enabled = 0`).run();
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'instant_commission_enabled',
      '0'
    );
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'instant_commission_pct',
      '0'
    );
    db.prepare(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES (?, ?)`).run(
      'migration_instant_free_v1',
      '1'
    );
  }
}
