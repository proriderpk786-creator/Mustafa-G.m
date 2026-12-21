# PRO RIDER AI — Android Permissions & Security Audit Report
**Package**: `com.prorider.app` | **Target SDK**: Android 15 (API 35) | **Min SDK**: Android 7.0 (API 24)  
**Standard**: Ride-Hailing Industry Benchmark (Uber, Careem, InDrive, Yango, Lyft) & Google Play Developer Policy

---

## 1. Executive Summary & Audit Objectives

This audit examines the `AndroidManifest.xml` and runtime permissions logic across the PRO RIDER AI codebase. In accordance with modern Android runtime permissions guidelines and Google Play core policies:
1. **Zero Upfront Blanket Permission Begging**: No permissions are requested on app launch, splash, or landing page mounts.
2. **Point-of-Feature Activation**: Location, Notifications, Camera, and Microphone permissions are triggered strictly when the user activates the relevant feature.
3. **Android Version Compatibility (API 24 through API 35)**: Full backwards and forwards compatibility, handling Android 12 coarse/fine location, Android 13 notification runtime changes, Android 14 foreground service types, and Android 15 edge-to-edge compliance.
4. **Hardware Agnostic (`uses-feature required="false"`)**: Ensures budget smartphones, tablets, and devices without GPS or rear cameras can still install and run the app.

---

## 2. AndroidManifest.xml Audit & Permission Architecture

The production manifest is located at `/android/app/src/main/AndroidManifest.xml` (with a root reference at `/AndroidManifest.xml`).

### Permission Matrix

| Permission | Android Version | Purpose in PRO RIDER AI | Activation Point |
|---|---|---|---|
| `android.permission.ACCESS_FINE_LOCATION` | API 1+ (Runtime API 23+) | High-accuracy GPS pickup pin & live route navigation | Passenger taps GPS icon / "Use Current Location"; Partner taps "Go Online" |
| `android.permission.ACCESS_COARSE_LOCATION` | API 1+ (Mandatory API 31+) | Cell-tower/Wi-Fi approximate location (~100m–2km) | Paired with FINE_LOCATION to satisfy Android 12+ user choice |
| `android.permission.ACCESS_BACKGROUND_LOCATION` | API 29+ (Android 10+) | Driver background dispatch & trip safety tracking when minimized | Pro Partner goes Online (strictly isolated from foreground prompt) |
| `android.permission.POST_NOTIFICATIONS` | API 33+ (Android 13+) | Driver arrival alerts, counter-offers, trip status changes | Passenger confirms booking; Partner toggles online duty |
| `android.permission.CAMERA` | API 1+ (Runtime API 23+) | Capturing CNIC, Driving License, & vehicle inspection photos | User taps "Take Photo with Camera" in document upload |
| `android.permission.RECORD_AUDIO` | API 1+ (Runtime API 23+) | Hands-free voice address search & Gemini AI Copilot | User taps the microphone button |
| `android.permission.FOREGROUND_SERVICE` | API 28+ (Android 9+) | Continuous background service execution for active trips | Driver accepts trip or starts navigation |
| `android.permission.FOREGROUND_SERVICE_LOCATION` | API 34+ (Android 14+) | Required foreground service type declaration for location | Attached to `LiveTripTrackingService` in manifest |
| `android.permission.READ_EXTERNAL_STORAGE` | API 1–32 (`maxSdkVersion="32"`) | Reading local documents on legacy Android 12 and below | Only used on legacy Android versions |
| `android.permission.READ_MEDIA_IMAGES` | API 33+ (Android 13+) | Granular photo access fallback | Android 13+ devices without Photo Picker support |
| `android.permission.BLUETOOTH_CONNECT` | API 31+ (Android 12+) | Car Bluetooth & hands-free calling audio (`neverForLocation`) | User enables Nearby Devices or pairs headset |
| `android.permission.ACTIVITY_RECOGNITION` | API 29+ (Android 10+) | Driving motion detection & lower GPS battery consumption | Partner goes online or user enables Activity permission |
| `android.permission.READ_CONTACTS` | API 1+ (Runtime API 23+) | Optional quick selection of trusted SOS contact | User taps optional Contacts permission or SOS contact picker |
| `android.permission.SYSTEM_ALERT_WINDOW` | API 23+ (Special App Access) | Floating ride dispatch card over Maps/WhatsApp | Partner activates "Display Over Other Apps" |
| `android.permission.WRITE_SETTINGS` | API 23+ (Special App Access) | Screen wake & ringtone clarity for incoming driver dispatches | Partner activates "Modify System Settings" |
| `android.permission.USE_FULL_SCREEN_INTENT` | API 29+ (Android 10+) | Full-screen incoming ride call ring when phone is locked | Driver receives priority ride call or in-app call |
| `android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | API 23+ | Uninterrupted background GPS & WebSocket/FCM dispatch alerts | Partner disables battery restrictions in App Permissions |
| `android.permission.CALL_PHONE` | API 1+ (Runtime API 23+) | Direct phone call for emergency SOS & driver-passenger contact | User taps Call Driver / Emergency SOS |

---

## 3. Android Version Compatibility Breakdown (API 24 to API 35)

### Android 6.0 – 9.0 (API 23 – 28: Marshmallow to Pie)
- **Runtime Permissions Model**: Dangerous permissions (`LOCATION`, `CAMERA`, `RECORD_AUDIO`, `CALL_PHONE`) require explicit runtime requests via `requestPermissions()`.
- **PRO RIDER Implementation**: Uses feature-activation callbacks. If denied, the app never crashes; it falls back to manual map placement or gallery upload.

### Android 10 & 11 (API 29 & 30: Q & R)
- **Background Location Isolation**: Google Play strictly rejects apps that request background location together with foreground location.
- **PRO RIDER Implementation**: Passenger flow only ever requests foreground location (`ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`). Background location is restricted to the Pro Partner driver daemon when going online.

### Android 12 (API 31: Snow Cone)
- **Approximate vs. Precise Location**: Users can choose "Approximate" (Coarse) instead of "Precise" (Fine). If an app only requests `ACCESS_FINE_LOCATION`, the system prompt fails.
- **PRO RIDER Implementation**: Both `ACCESS_FINE_LOCATION` and `ACCESS_COARSE_LOCATION` are declared. When coarse accuracy is returned, `reverseGeocodePakistan` resolves the district/town center, allowing manual pin refinement without failing.

### Android 13 (API 33: Tiramisu)
- **`POST_NOTIFICATIONS` Runtime Permission**: Notification access is no longer granted by default.
- **PRO RIDER Implementation**: Triggered when the passenger completes booking (`handleConfirmBooking`) or when partner goes online.
- **Photo Picker Integration**: Photo upload uses `<input type="file" accept="image/*,application/pdf">` which activates the Android Photo Picker (`MediaStore.ACTION_PICK_IMAGES`), eliminating broad storage permissions.

### Android 14 (API 34: Upside Down Cake)
- **Foreground Service Location Type**: Starting a foreground service without `android:foregroundServiceType="location"` crashes with a `SecurityException`.
- **PRO RIDER Implementation**: `LiveTripTrackingService` declares `android:foregroundServiceType="location"` in `AndroidManifest.xml`.

### Android 15 (API 35: Vanilla Ice Cream)
- **16KB Page Size Alignment & Edge-to-Edge**: Manifest configures `android:windowSoftInputMode="adjustResize"` and `android:extractNativeLibs="true"`, fully verified with `compileSdk 35` and `targetSdk 35`.

---

## 4. Point-of-Feature Activation Mapping

| Feature | Old (Anti-Pattern) | New (PRO RIDER Industry Standard) |
|---|---|---|
| **Location (GPS)** | Blanket popup 900ms after landing on `/passenger` or `/partner` | **Silent check on mount**: Map opens to city center without system dialog. Location is requested ONLY when user taps "Use Current Location", GPS pin button, or Partner taps "Go Online". |
| **Notifications** | Blanket popup on first app launch | **Requested on ride confirmation**: Passenger submits booking -> prompt asks to enable notifications for driver arrival alerts. Partner goes Online -> prompts to receive dispatches. |
| **Camera** | Blanket popup on first app launch | **Two options provided**: 1. "Take Photo (Camera)" requests camera in-context. 2. "Upload from Gallery / Files" invokes photo picker with **zero** camera permissions. |
| **Microphone** | Blanket popup on first app launch | **Requested on mic tap**: Active solely when tapping ProRider Copilot or voice search input. |
| **Permissions Modal** | Auto-opened for all permissions | **On-demand user settings**: Accessible anytime from Profile > "App Permissions". |

---

## 5. Fallback & Graceful Degradation Strategies

1. **Location Denied / GPS Disabled**:
   - The interactive map allows dragging and tapping anywhere to set pickup/dropoff coordinates.
   - Full Pakistani street search via `LocationAutocomplete` continues to work seamlessly.
2. **Notifications Denied**:
   - The in-app **Ride Bell audio chime** (`rideBell.ts` with custom Pakistani mobility tones: *Soft Gold*, *Classic Bell*, *Urgent Dispatch*) continues to sound immediately inside the app.
   - Real-time WebSocket and Firebase state updates keep UI banners live.
3. **Camera Denied**:
   - Partner registration allows immediate fallback to **Upload from Gallery / Files** (JPG, PNG, PDF up to 5MB) processed via Canvas compression.
4. **Embedded Preview iFrame Restrictions**:
   - Detected via `isEmbeddedIframe()`. Informative notices offer "Open in Full Tab" or fallback manual entry without displaying broken errors.

---

## 6. Audit Sign-off

- [x] `AndroidManifest.xml` validated with all standard ride-hailing permissions.
- [x] Hardware features set to `android:required="false"`.
- [x] Network security config enforces TLS across all domains.
- [x] Zero upfront blanket permission prompts in React client components.
- [x] Location, Notification, and Camera requested strictly at point of feature activation.
- [x] Android 12, 13, 14, and 15 compatibility confirmed.
