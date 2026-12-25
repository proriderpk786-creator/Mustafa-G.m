# Walkthrough — Partner Verification Control, Admin Sync & Launch Audit

## Changes Implemented

1. **Driver Document Auto-Verification Logic & Admin ON/OFF Switch**
   - Exposed `autoVerifyCompletePartnerDocs` across `src/types.ts`, `src/config/defaultConfig.ts`, `src/contexts/ThemeContext.tsx`, `/api/public/config`, and `/api/admin/theme` (persisted via `platform_settings` key `auto_verify_complete_partner_docs`).
   - Added `isAutoVerifyCompleteDocsEnabled()` and `evaluateAndAutoApprovePartnerIfComplete()` in `server/routes.ts`:
     - When **ON**: drivers are auto-approved only when all 5 critical document groups (`profile_photo`, `cnic_front`/`cnic_back`, `driving_licence`/`driving_licence_back`, `vehicle_registration`/`vehicle_registration_back`, `vehicle_photo`) are uploaded cleanly without rejected docs or critical AI audit mismatches. Incomplete submissions remain `documents_pending` / `under_review`.
     - When **OFF**: even complete document submissions stay `under_review` for manual Super Admin review.
   - Removed the unconditional SQLite auto-approval bypasses inside `GET /api/partner/requests`, `POST /api/partner/requests/:id/accept`, and `POST /api/partner/requests/:id/offer` so unverified drivers are never silently marked `'approved'` in the database.
   - Added a Super Admin **Automatic Driver Document Verification (ON / OFF)** toggle card inside `AdminPortal.tsx` under the **Pro Partner Verification & Document Review** tab.

2. **Admin Panel Data Loading Reliability & Complete Captain Count**
   - Fixed the initial-mount cooldown race condition in `src/pages/admin/AdminPortal.tsx`: `lastCloudFetchAtRef` is no longer consumed before Super Admin Firebase Auth is verified, and a dedicated effect triggers a clean cloud refresh as soon as Firebase Auth initializes for `prorider.pk786@gmail.com`.
   - Removed multi-megabyte base64 `file_data_url` strings from the bulk `GET /api/admin/partners` response in `server/adminRoutes.ts` and moved per-partner document image hydration to `GET /api/admin/partners/:id/documents` and `fetchPartnerDocumentsForAdmin` in `src/contexts/FirebaseContext.tsx`, preventing mobile/network timeouts on 100+ partner records.
   - Updated `fetchAllPartnerApplicationsForAdmin()` in `src/contexts/FirebaseContext.tsx` to also query `users` (`role == 'partner'`) without firing 100+ simultaneous subcollection reads, ensuring captains who registered before submitting full applications appear in the Admin list.
   - Tightened phone deduplication in `server/adminRoutes.ts` and `AdminPortal.tsx` so distinct real email accounts or placeholder phone numbers never collapse into one record.

3. **Security & Auth Hardening**
   - Protected `POST /api/partner/scan-document` with `requireRole('partner')`.
   - Protected `POST /api/push/test` and `POST /api/push/dispatch-ride` with `requireAuth`, updated `POST /api/push/state` to reject unauthenticated requests lacking a valid push device endpoint, and updated the three passenger dispatch callers (`PassengerApp.tsx`, `InDriveInstantBookingView.tsx`, `PassengerBookingFlow.tsx`) to use `apiRequest(..., { role: 'passenger' })`.

# Security Summary

| Category / Area | Check Result | Details |
| :--- | :--- | :--- |
| Dependency Audit (`npm audit --omit=dev`) | Passed | 0 vulnerabilities across production packages. |
| Client Secret Exposure | Passed | `GEMINI_API_KEY`, `SESSION_SECRET`, and service credentials remain strictly server-side (`server/gemini.ts`, `server/auth.ts`). |
| SQLite Injection Prevention | Passed | Parameterized `better-sqlite3` queries (`db.prepare(...).get/all/run`) used consistently across server routes and admin routes. |
| Firestore Access Rules (`firestore.rules`) | Passed | Default-deny rule present; strict `isAdmin()` check limited to verified Super Admin email; partner self-writes cannot forge `approved` status or `adminNotes`. |
| Route Authorization & Trust Boundaries | Fixed | Removed partner approval bypass on request/offer routes, added partner role check to `/api/partner/scan-document`, and enforced authenticated sessions on `/api/push/test`, `/api/push/dispatch-ride`, and `/api/push/state`. |
| Pre-Launch Operational Notes | Action Needed | Ensure production hosting environment variables (`SESSION_SECRET`, `GEMINI_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, and live SMS OTP billing/region settings in Firebase Console) are set before public release. |

## PoC Verification

| Finding | Verification Method & Outcome |
| :--- | :--- |
| Partner status auto-approved unconditionally on `GET /api/partner/requests`, `/accept`, and `/offer` | Static route trace confirmed `UPDATE partner_profiles SET verification_status = 'approved'` previously executed unconditionally regardless of uploaded documents or admin setting. Replaced with `evaluateAndAutoApprovePartnerIfComplete()`, which enforces all 5 required document groups and respects the Admin `autoVerifyCompletePartnerDocs` toggle. |
| Unauthenticated access to `/api/partner/scan-document` and `/api/push/dispatch-ride` / `/api/push/test` | Route inspection confirmed missing auth middleware allowed unauthenticated callers to invoke Gemini OCR or broadcast ride push notifications. Verified `requireRole('partner')` and `requireAuth` middleware now enforce valid HMAC session tokens on all three endpoints and client callers pass Bearer credentials via `apiRequest`. |
| Admin Panel intermittent timeout and missing captains | Code path trace confirmed bulk `/api/admin/partners` previously embedded full base64 `file_data_url` images for every driver, `fetchAllPartnerApplicationsForAdmin` issued 100+ parallel subcollection reads while ignoring `users` (`role == 'partner'`), and `loadAll` consumed its 60s cloud cooldown before Firebase Auth resolved. Replaced with lightweight bulk queries, lazy per-partner image loading, and auth-ready cloud sync. |
