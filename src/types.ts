export type Language = 'en' | 'ur';

export type UserRole = 'passenger' | 'partner' | 'admin';

export type ServiceType = 'pick_and_drop' | 'ride_sharing' | 'fuel_sharing';

export type BookingStatus =
  | 'searching'
  | 'negotiating'
  | 'confirmed'
  | 'on_the_way'
  | 'arrived'
  | 'started'
  | 'completed'
  | 'cancelled';

export type VerificationStatus =
  | 'not_registered'
  | 'incomplete'
  | 'documents_pending'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface User {
  id: string;
  firebase_uid?: string;
  role: UserRole;
  full_name: string;
  phone: string;
  whatsapp: string;
  email: string;
  city: string;
  operating_area?: string;
  phone_verified: number;
  notify_push?: number;
  notify_sms?: number;
  status?: string;
  created_at: string;
}

export interface ShowcaseGalleryItem {
  id: string;
  url: string;
  caption: string;
  category?: 'selfie' | 'vehicle' | 'gallery';
  is_public: number;
  created_at: string;
}

export type CaptainTierId = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface CaptainTierInfo {
  tier: CaptainTierId;
  priorityRank: 1 | 2 | 3 | 4;
  progressPct: number;
}

export interface PartnerAiVerificationSummary {
  id?: string;
  status: 'AUTO_APPROVED' | 'PENDING_MANUAL_REVIEW';
  vehicle_type: 'Bike' | 'Rickshaw' | 'Car' | 'Van' | 'Coaster' | string;
  make: string;
  model: string;
  year: number | null;
  engine_cc: number | null;
  plate_number_doc: string;
  plate_number_photo: string;
  plate_match: boolean;
  visual_model_match: boolean;
  assigned_category: string;
  assigned_category_id?: string;
  license_valid: boolean;
  confidence_score: number;
  flags: string[];
  owner_name?: string;
  full_name_cnic?: string;
  full_name_license?: string;
  name_match?: boolean;
  cnic_number?: string;
  license_number?: string;
  license_expiry_date?: string;
  license_vehicle_class?: string;
  seating_capacity?: number;
  doc_summary?: string;
  images_checked?: string[];
  category_locked?: boolean;
  min_required_year?: number;
  model_year_eligible?: boolean;
  model_year_error?: string;
  created_at?: string;
}

export interface PartnerProfile {
  user_id: string;
  verification_status: VerificationStatus;
  father_name?: string;
  cnic_number: string;
  cnic_issue_date?: string;
  cnic_expiry: string;
  licence_number: string;
  licence_expiry: string;
  vehicle_category_id: string;
  vehicle_name: string;
  vehicle_number: string;
  owner_name?: string;
  tax_paid_status?: string;
  tax_due_date?: string;
  seating_capacity: number;
  fuel_type: string;
  operating_city: string;
  service_eligibility: ServiceType[];
  is_online: number;
  instant_booking_enabled?: number;
  current_lat: number | null;
  current_lng: number | null;
  last_location_at: string | null;
  admin_notes: string;
  pending_vehicle_review?: any;
  handle?: string;
  bio?: string;
  cover_photo_url?: string;
  cover_is_public?: number;
  avatar_url?: string;
  avatar_is_public?: number;
  profile_published?: number;
  profile_template?: 'clean_light' | 'obsidian_gold' | 'emerald_pro';
  showcase_gallery?: ShowcaseGalleryItem[];
  reference_phone?: string;
  accept_lower_categories?: number;
  completed_trips_count?: number;
  avg_rating?: number | null;
  rating_count?: number;
  captain_tier?: CaptainTierInfo;
  ai_verification?: PartnerAiVerificationSummary | null;
}

export interface PublicDriverQrBio {
  published?: boolean;
  id: string;
  full_name: string;
  father_name?: string;
  cnic_number?: string;
  licence_number?: string;
  handle?: string;
  bio?: string;
  city: string;
  operating_area?: string;
  verification_status: string;
  is_online?: boolean;
  vehicle_category_id?: string;
  vehicle_name: string;
  vehicle_number: string;
  seating_capacity?: number;
  fuel_type?: string;
  owner_name?: string;
  avatar_url?: string;
  vehicle_photo_url?: string;
  completedTrips: number;
  avgRating?: number | null;
  ratingCount?: number;
  captainTier?: CaptainTierInfo;
}

export interface PartnerDocument {
  id: string;
  partner_id: string;
  doc_type:
    | 'profile_photo'
    | 'cnic_front'
    | 'cnic_back'
    | 'driving_licence'
    | 'driving_licence_back'
    | 'vehicle_registration'
    | 'vehicle_registration_back'
    | 'vehicle_photo'
    | 'character_certificate';
  file_name: string;
  file_data_url: string;
  status: 'pending' | 'approved' | 'rejected';
  expiry_date: string;
  review_notes: string;
  is_public?: number;
  uploaded_at: string;
}

export interface FleetCategory {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  image_url: string;
  models?: string;
  seating_capacity: number;
  base_fare_pkr: number;
  per_km_min_pkr: number;
  per_km_max_pkr: number;
  waiting_charge_per_min: number;
  extra_stop_pkr: number;
  commission_pct: number;
  commission_enabled?: number;
  services_eligible: ServiceType[];
  is_active: number;
  sort_order?: number;
}

export interface PassengerAccount {
  id: string;
  full_name: string;
  phone: string;
  whatsapp: string;
  email: string;
  city: string;
  operating_area?: string;
  phone_verified: number;
  status: string;
  created_at: string;
  total_bookings: number;
  wallet_balance_pkr: number;
}

export interface ServiceZone {
  id: string;
  city: string;
  area_name: string;
  center_lat: number;
  center_lng: number;
  radius_km: number;
  demand_level: 'low' | 'medium' | 'high';
  rickshaw_enabled: number;
  rickshaw_rate_pkr: number;
  rickshaw_hours: string;
  is_active: number;
}

export interface MonthlyPackage {
  id: string;
  name: string;
  service_type: ServiceType;
  vehicle_category_id: string;
  duration_days: number;
  trips_included: number;
  discount_pct: number;
  base_monthly_pkr: number;
  description: string;
  is_active: number;
}

export type AppThemeId =
  | 'classic-ivory'
  | 'obsidian-gold'
  | 'emerald-noir'
  | 'frosted-glass'
  | 'royal-navy'
  | 'pearl-marble'
  | 'sovereign-noir'
  | 'light-blue'
  | 'green-fresh';

export type HomeLayoutId = 'onboarding' | 'classic' | 'sovereign' | 'editorial' | 'executive';

export type AuthLayoutId =
  | 'pro-obsidian'
  | 'onboarding-carousel'
  | 'editorial-cream'
  | 'hero-sheet'
  | 'classic-card'
  | 'split-showcase';

export interface ThemeConfig {
  themeId: AppThemeId;
  homeLayout: HomeLayoutId;
  authLayout: AuthLayoutId;
  forceGlobal: boolean;
  updatedAt: number;
}

export type MasterLayoutPackId =
  | 'classic_current'
  | 'gold_studio_pro'
  | 'obsidian_digital'
  | 'compact_grid';

export type PassengerHomeModeLayoutId = 'classic' | 'center_hero_steps' | 'curved_podium';

export type PassengerHomeStyleId = 'classic' | 'map_express' | 'lite';

export type DriverHomeStyleId = 'general' | 'lite' | 'pro_express';

export type FleetStepLayoutId = 'classic' | 'carousel_arc' | 'studio_lineup' | 'hero_grid_4';

export type TimePickerLayoutId = 'dual_scroll' | 'auto_voice' | 'classic';

export type CalendarLayoutId = 'dark_gold_grid' | 'classic';

export type TripTypeLayoutId = 'dark_gold_glow' | 'classic';

export type DriverSurfaceStyleId = 'default' | 'obsidian_gold' | 'studio_clean';

export type ClassicNavBarToneId = 'glass' | 'blue' | 'gold';

export interface UiControlsConfig {
  aiAssistantEnabled: boolean;
  aiPassengerEnabled: boolean;
  aiPartnerEnabled: boolean;
  welcomeHeroStyle: 'simple' | 'poster';
  heroWelcomePortalEnabled?: boolean;
  welcomeHeroImageUrl: string;
  heroShowOverlayText: boolean;
  heroShowServiceTiles: boolean;
  heroShowWebsiteButton: boolean;
  authShowGoogle: boolean;
  authShowEmail: boolean;
  authShowPhoneOtp: boolean;
  authRequirePhoneAndWhatsapp?: boolean;
  authShowFacebookComingSoon: boolean;
  authShowComingSoonFooter: boolean;
  authShowHeroBannerText: boolean;
  screenBgColor?: string;
  cardBgColor?: string;
  primaryBtnBgColor?: string;
  primaryBtnTextColor?: string;
  secondaryBtnBgColor?: string;
  secondaryBtnTextColor?: string;
  maleAcceptColor?: string;
  femaleAcceptColor?: string;
  // Switchable Layout Folder / Engine Controls (Super Admin Global)
  layoutOverridesEnabled?: boolean;
  masterLayoutPack?: MasterLayoutPackId;
  passengerHomeModeLayout?: PassengerHomeModeLayoutId;
  passengerHomeStyle?: PassengerHomeStyleId;
  enabledPassengerHomeStyles?: PassengerHomeStyleId[];
  classicNavBarTone?: ClassicNavBarToneId;
  driverHomeStyle?: DriverHomeStyleId;
  enabledDriverHomeStyles?: DriverHomeStyleId[];
  fleetStepLayout?: FleetStepLayoutId;
  timePickerLayout?: TimePickerLayoutId;
  calendarLayout?: CalendarLayoutId;
  tripTypeLayout?: TripTypeLayoutId;
  driverSurfaceStyle?: DriverSurfaceStyleId;
  profileHeaderStyle?: 'midnight_banner' | 'classic';
  driverCallAlertEnabled?: boolean;
  driverRingDurationSec?: number;
  broadcastAllRidesToAllDrivers?: boolean;
  autoVerifyCompletePartnerDocs?: boolean;
  strictDriverVerificationEnabled?: boolean;
  characterCertificateRequired?: boolean;
  sponsoredAdsEnabled?: boolean;
  sponsoredAdsDisplayMode?: SponsoredAdDisplayMode;
  partnerAdsEnabled?: boolean;
  partnerAdsDisplayMode?: SponsoredAdDisplayMode;
  disabledFleetIdsCsv?: string;
  monthlyPickDropMinLocks?: Record<string, number>;
  instantCommissionEnabled?: boolean;
  instantCommissionPct?: number;
  instantCommissionFleetMap?: Record<string, number>;
  servicePickDropEnabled?: boolean;
  serviceRideSharingEnabled?: boolean;
  serviceFuelSharingEnabled?: boolean;
  driverScheduleEnabled?: boolean;
  easypaisaNumber?: string;
  jazzcashNumber?: string;
  bankName?: string;
  bankAccountTitle?: string;
  bankAccountNumber?: string;
}

export type SponsoredAdDisplayMode = 'slider' | 'landing' | 'both';
export type SponsoredAdCtaType = 'whatsapp' | 'phone' | 'url';
export type SponsoredAdAccentTone = 'gold' | 'emerald' | 'blue' | 'obsidian';
export type SponsoredAdTargetAudience = 'passenger' | 'partner' | 'both';
export type SponsoredAdCardShape = 'standard' | 'box' | 'tall';

export interface SponsoredAd {
  id: string;
  company_name: string;
  headline: string;
  description: string;
  image_url: string;
  cta_label: string;
  cta_type: SponsoredAdCtaType;
  cta_value: string;
  target_city: string;
  display_placement: SponsoredAdDisplayMode;
  accent_tone: SponsoredAdAccentTone;
  target_audience?: SponsoredAdTargetAudience;
  card_shape?: SponsoredAdCardShape;
  duration_days: number;
  expires_at: string;
  is_active: number;
  sort_order: number;
  views_count?: number;
  clicks_count?: number;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PublicConfig {
  brand: string;
  tagline: string;
  appBuildVersion?: string;
  googleMapsApiKey?: string;
  supportWhatsapp: string;
  supportEmail: string;
  goNowMinOfferPct: number;
  goNowMaxOfferPct: number;
  minPartnerWalletPkr?: number;
  instantCommissionEnabled?: boolean;
  instantCommissionPct?: number;
  useGlobalInstantCommission?: boolean;
  commissionDeductionRule?: string;
  minMonthlyPartnerWalletPkr?: number;
  monthlyCommissionPct?: number;
  monthlyEscrowMode?: string;
  monthlyWalletRule?: 'passenger_advance' | 'driver_wallet' | 'both' | string;
  monthlyRequestExpiryHours?: number;
  driverCancelEnabled?: boolean;
  cancellationPenaltyEnabled?: boolean;
  cancellationGraceSec?: number;
  cancellationPenaltyPkr?: number;
  driverCallAlertEnabled?: boolean;
  driverRingDurationSec?: number;
  dispatchRadiusKm?: number;
  scheduleDefaults: {
    pickupTime: string;
    dropTime: string;
    allowedDays: string[];
    ratePerKm: number;
  };
  themeConfig?: ThemeConfig;
  uiControls?: UiControlsConfig;
  paymentAccounts?: {
    easypaisaNumber: string;
    jazzcashNumber: string;
    bankName: string;
    bankAccountTitle: string;
    bankAccountNumber: string;
  };
  fleet: FleetCategory[];
  zones: ServiceZone[];
  packages: MonthlyPackage[];
  sponsoredAds?: SponsoredAd[];
}

export interface MapPoint {
  label: string;
  lat: number;
  lng: number;
}

export interface RouteResult {
  distanceKm: number;
  durationMin: number;
  coordinates: [number, number][];
}

export interface DemandHotspot {
  id: string;
  city: string;
  areaName: string;
  lat: number;
  lng: number;
  radiusKm: number;
  demandLevel: 'low' | 'medium' | 'high';
  activeBookings: number;
  openRequests: number;
  recentBookings: number;
  surgeMultiplier: number;
  demandScore: number;
  rickshawEnabled: boolean;
}

export interface DemandPoint {
  lat: number;
  lng: number;
  weight: number;
  areaName: string;
  isLiveBooking: boolean;
}

export interface DemandMapData {
  hotspots: DemandHotspot[];
  points: DemandPoint[];
  totalOpenRequests: number;
  totalActiveBookings: number;
  updatedAt: string;
}

export interface BookingOffer {
  id: string;
  booking_id: string;
  partner_id: string;
  sender_role: 'partner' | 'passenger';
  amount_pkr: number;
  message: string;
  status: 'pending' | 'accepted' | 'rejected' | 'skipped';
  created_at: string;
  partner_name?: string;
  partner_vehicle_name?: string;
  partner_vehicle_number?: string;
  partner_vehicle_category_id?: string;
  partner_seating_capacity?: number;
  partner_rating?: number | null;
  partner_avatar_url?: string;
  partner_completed_trips?: number;
}

export interface WalletTransaction {
  id: string;
  tx_ref: string;
  user_id: string;
  role: UserRole;
  booking_id: string | null;
  type: 'credit' | 'debit' | 'commission' | 'settlement' | 'withdrawal';
  amount_pkr: number;
  payment_method: 'wallet' | 'cash' | 'jazzcash' | 'easypaisa' | 'bank_transfer' | 'admin_adjustment';
  status: 'confirmed' | 'pending' | 'failed' | 'rejected';
  description: string;
  tid_ref?: string;
  proof_data_url?: string;
  admin_note?: string;
  reviewed_by?: string;
  reviewed_at?: string | null;
  full_name?: string;
  phone?: string;
  email?: string;
  created_at: string;
}

export interface BookingApplication {
  id: string;
  booking_id: string;
  partner_id: string;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
  proposed_fare_pkr?: number | null;
  distance_to_pickup_km?: number | null;
  wallet_balance_snapshot_pkr?: number | null;
  created_at: string;
  reviewed_at?: string | null;
  partner_name?: string;
  partner_phone?: string;
  partner_whatsapp?: string;
  partner_email?: string;
  partner_city?: string;
  partner_selfie_url?: string;
  partner_vehicle_name?: string;
  partner_vehicle_number?: string;
  partner_vehicle_category_id?: string;
  partner_seating_capacity?: number;
  partner_verification_status?: string;
  partner_operating_city?: string;
  completed_trips?: number;
  avg_rating?: number | null;
  wallet_balance_pkr?: number;
}

export interface MonthlyAttendanceDay {
  id: string;
  rideId: string;
  dayNumber: number;
  passengerId: string;
  partnerId?: string | null;
  driverCompleted: boolean;
  driverCompletedAt?: string | null;
  passengerConfirmed: boolean;
  passengerConfirmedAt?: string | null;
  morningDriverAt?: string | null;
  morningPassengerAt?: string | null;
  eveningDriverAt?: string | null;
  eveningPassengerAt?: string | null;
  adminVerified?: boolean;
  payoutReleased?: boolean;
  payoutTxRef?: string;
  grossDayPkr?: number;
  commissionDayPkr?: number;
  netDriverDayPkr?: number;
  releasedAt?: string | null;
  note?: string;
  updatedByRole: 'passenger' | 'partner' | 'admin';
  updatedAt?: string;
}

export interface MonthlyScheduleSummary {
  bookingId: string;
  totalDays: 22 | 26;
  totalFarePkr: number;
  commissionPct: number;
  driverSharePct: number;
  dailyGrossPkr: number;
  dailyCommissionPkr: number;
  dailyDriverNetPkr: number;
  escrowPaidTotalPkr: number;
  escrowHeldPkr: number;
  escrowReleasedToDriverPkr: number;
  escrowCommissionDeductedPkr: number;
  driverDoneCount: number;
  passengerDoneCount: number;
  verifiedCount: number;
  paidDaysCount: number;
  remainingDaysCount: number;
  morningVerifiedCount?: number;
  eveningVerifiedCount?: number;
}

export interface Booking {
  id: string;
  invoice_number: string;
  booking_mode: 'go_now' | 'schedule';
  service_type: ServiceType;
  passenger_id: string;
  partner_id: string | null;
  priority_partner_id?: string | null;
  is_priority_for_me?: boolean;
  driver_distance_km?: number | null;
  vehicle_category_id: string;
  vehicle_category_name?: string;
  vehicle_image_url?: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  distance_km: number;
  duration_min: number;
  seats_requested: number;
  pickup_date: string;
  pickup_time: string;
  expected_dropoff_date: string;
  expected_dropoff_time: string;
  actual_dropoff_time: string | null;
  return_journey: number;
  package_id: string | null;
  schedule_days?: string[];
  notes: string;
  proposed_fare_pkr: number;
  agreed_fare_pkr: number | null;
  total_bill_pkr: number;
  amount_paid_pkr: number;
  commission_pkr: number;
  commission_deducted?: number;
  escrow_balance_pkr?: number;
  escrow_released_pkr?: number;
  escrow_commission_pkr?: number;
  payment_status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  status: BookingStatus;
  partner_name?: string;
  partner_selfie_url?: string;
  partner_vehicle_name?: string;
  partner_vehicle_number?: string;
  partner_vehicle_category_id?: string;
  partner_operating_city?: string;
  partner_whatsapp?: string;
  partner_email?: string;
  partner_cnic?: string;
  partner_licence?: string;
  partner_seating_capacity?: number;
  partner_verification_status?: string;
  partner_completed_trips?: number;
  partner_avg_rating?: number | null;
  partner_lat?: number | null;
  partner_lng?: number | null;
  passenger_lat_live?: number | null;
  passenger_lng_live?: number | null;
  chained_partner_id?: string | null;
  chained_after_booking_id?: string | null;
  chained_score?: number | null;
  chained_assigned_at?: string | null;
  is_chained_for_me?: boolean;
  map_viewport?: {
    centerLat: number;
    centerLng: number;
    zoom: number;
    swLat: number;
    swLng: number;
    neLat: number;
    neLng: number;
    distanceKm?: number;
  } | null;
  passenger_name?: string;
  passenger_phone?: string;
  passenger_whatsapp?: string;
  monthly_wallet_rule?: 'passenger_advance' | 'driver_wallet' | 'both' | string;
  passenger_agreement_signed?: number | boolean;
  passenger_agreement_at?: string | null;
  driver_agreement_signed?: number | boolean;
  driver_agreement_at?: string | null;
  advance_commission_pkr?: number;
  advance_commission_paid_pkr?: number;
  remaining_driver_fare_pkr?: number;
  advance_topup_tx_id?: string | null;
  advance_topup_status?: 'pending' | 'confirmed' | 'rejected' | string | null;
  advance_topup_tx_ref?: string | null;
  advance_topup_method?: string | null;
  contact_unlocked?: number | boolean;
  available_drivers_count?: number;
  requests_offers_count?: number;
  application_id?: string;
  application_status?: 'pending' | 'approved' | 'rejected';
  application_proposed_fare_pkr?: number | null;
  application_note?: string | null;
  application_created_at?: string | null;
  application_reviewed_at?: string | null;
  passenger_masked_number?: string;
  partner_phone?: string;
  partner_masked_number?: string;
  passenger_display?: string;
  base_fare_pkr?: number;
  rate_per_km_pkr?: number;
  waiting_charge_pkr?: number;
  waiting_minutes?: number;
  extra_stops_count?: number;
  extra_stops_charge_pkr?: number;
  commission_pct?: number;
  driver_payout_pkr?: number;
  my_rating?: number | null;
  my_application?: BookingApplication | null;
  total_applicants_count?: number;
  applications?: BookingApplication[];
  offers?: BookingOffer[];
  my_offers?: BookingOffer[];
  transactions?: WalletTransaction[];
  monthly_attendance?: MonthlyAttendanceDay[];
  confirmed_at?: string | null;
  cancelled_at?: string | null;
  cancelled_by_role?: 'passenger' | 'partner' | 'admin' | string;
  cancellation_reason?: string;
  cancellation_penalty_pkr?: number;
  created_at: string;
}

export interface AppNotification {
  id: string;
  category: string;
  title: string;
  body: string;
  booking_id: string | null;
  is_read: number;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  role: 'passenger' | 'partner';
  booking_id: string | null;
  category: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  admin_reply: string;
  created_at: string;
  full_name?: string;
  phone?: string;
}

export interface PublicTripTracking {
  id: string;
  invoice_number: string;
  booking_mode: 'go_now' | 'schedule';
  service_type: ServiceType;
  status: BookingStatus;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  distance_km: number;
  duration_min: number;
  pickup_date: string;
  pickup_time: string;
  confirmed_at?: string | null;
  on_the_way_at?: string | null;
  arrived_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  vehicle_category_name?: string;
  vehicle_image_url?: string;
  partner_name?: string;
  partner_vehicle_name?: string;
  partner_vehicle_number?: string;
  partner_lat?: number | null;
  partner_lng?: number | null;
  partner_location_at?: string | null;
  passenger_display?: string;
}

export interface SavedContact {
  id: string;
  name: string;
  phone: string;
  relationship?: string;
  createdAt: string;
}

export type SeatGender = 'ladies' | 'gents';

export interface DriverRouteStop {
  id: string;
  order: number;
  address: string;
  lat: number;
  lng: number;
  eta_time: string;
  return_eta_time?: string;
  km_from_start: number;
  is_auto_detected?: boolean;
}

export interface DriverRouteSeat {
  seat_number: number;
  label: string;
  row_position: 'front' | 'middle' | 'rear';
  status: 'available' | 'booked';
  gender: SeatGender | null;
  passenger_id?: string | null;
  passenger_name?: string | null;
  booking_id?: string | null;
  seat_booking_id?: string | null;
  manual_override?: boolean;
  morning_status?: 'available' | 'booked';
  morning_gender?: SeatGender | null;
  morning_booking_id?: string | null;
  return_status?: 'available' | 'booked';
  return_gender?: SeatGender | null;
  return_booking_id?: string | null;
}

export interface DriverRouteAmenities {
  ac: boolean;
  smoking: 'no_smoking' | 'allowed';
  music: boolean;
  ladies_friendly: boolean;
  luggage: boolean;
  charger: boolean;
  custom_offer?: string;
}

export interface DriverRoute {
  id: string;
  partner_id: string;
  partner_name?: string;
  partner_avatar_url?: string | null;
  partner_rating?: number | null;
  partner_completed_trips?: number;
  partner_verification_status?: string;
  partner_phone?: string | null;
  partner_whatsapp?: string | null;
  contact_locked?: boolean;
  title: string;
  service_types: ServiceType[];
  start_address: string;
  start_lat: number;
  start_lng: number;
  end_address: string;
  end_lat: number;
  end_lng: number;
  leave_home_time: string;
  pickup_first_time: string;
  end_arrival_time: string;
  return_departure_time: string;
  return_arrival_time: string;
  is_round_trip: boolean;
  schedule_days: string[];
  package_days: number;
  total_distance_km: number;
  estimated_duration_min: number;
  vehicle_category_id: string;
  vehicle_name: string;
  vehicle_number: string;
  vehicle_photo_url?: string | null;
  vehicle_amenities?: DriverRouteAmenities;
  total_seats: number;
  rate_per_km_pkr: number;
  per_passenger_fare_pkr?: number;
  route_polyline: Array<[number, number]>;
  stops: DriverRouteStop[];
  seats: DriverRouteSeat[];
  available_seats_count: number;
  booked_ladies_count: number;
  booked_gents_count: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Populated during passenger route search:
  matched_pickup_stop?: string;
  matched_dropoff_stop?: string;
  matched_pickup_eta?: string;
  matched_dropoff_eta?: string;
  pickup_distance_to_route_km?: number;
  dropoff_distance_to_route_km?: number;
  segment_distance_km?: number;
  corridor_matched?: boolean;
  auto_fare_pkr?: number;
  deposit_10pct_pkr?: number;
  driver_remaining_pkr?: number;
  rate_used_per_km?: number;
  seat_bookings?: RouteSeatBooking[];
}

export interface RouteSeatBooking {
  id: string;
  route_id: string;
  partner_id: string;
  passenger_id: string;
  passenger_name?: string;
  passenger_phone?: string;
  booking_id?: string | null;
  seat_numbers: number[];
  passenger_gender: SeatGender;
  passenger_pickup_address: string;
  passenger_dropoff_address: string;
  matched_pickup_stop: string;
  matched_dropoff_stop: string;
  pickup_eta: string;
  dropoff_eta: string;
  segment_distance_km: number;
  total_fare_pkr: number;
  upfront_pct: number;
  company_paid_pkr: number;
  driver_remaining_pkr: number;
  payment_plan: 'company_10pct' | 'full_wallet';
  payment_method: 'wallet' | 'jazzcash' | 'easypaisa' | 'bank_transfer';
  payment_ref: string;
  payment_status: 'DEPOSIT_10PCT_PAID' | 'FULL_PAID';
  status: 'confirmed' | 'cancelled';
  trip_direction?: 'morning' | 'return' | 'both';
  booking_package_type?: 'daily' | 'monthly';
  package_days?: number;
  cancelled_at?: string | null;
  partner_name?: string;
  partner_phone?: string;
  partner_whatsapp?: string;
  vehicle_name?: string;
  vehicle_number?: string;
  created_at: string;
}

