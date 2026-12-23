# PWX Global Direct Android MDM Agent

Zero Google Cloud quota. Works on every Android 8+ device (Pixel, Samsung, Lenovo, Motorola, etc.) via standard Android Device Owner QR provisioning.

## Quick Build (No Android Studio Needed)
1. Push this folder to a **GitHub repo** (keep the repo public or host the APK on a public HTTPS URL).
2. Open **Actions → Build PWX Global MDM Agent APK** (runs automatically on push to `main`).
3. GitHub automatically publishes the built APK to **Releases → `latest`** and prints:
   - **`VERSION_CODE`** (auto-increments on every build!)
   - **`PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM`**
4. Paste the Release APK HTTPS URL and checksum into **PWX Global MDM → Direct Android MDM (No Quota)** to generate your live enrollment QR code.

## Never Re-Enroll Again (Live Policy Sync + Silent OTA Agent Updates)
- **All Policy Changes Sync Automatically**: Restrictions, password rules, wallpaper, kiosk mode (and clearing kiosk), blocked apps (hide + unhide), and newly added silent APK URLs apply automatically on every 15-minute check-in (or instantly via **Sync**) — no re-enrollment ever.
- **Silent OTA Self-Updates for New Agent Code**:
  1. Generate a signing keystore **once** on any computer:
     `keytool -genkeypair -v -keystore pwx-release.jks -alias pwx -keyalg RSA -keysize 2048 -validity 10000`
  2. Base64-encode it (`base64 -w0 pwx-release.jks`) and save 4 GitHub repo secrets: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
  3. Every future GitHub build keeps the **exact same signature** and bumps `VERSION_CODE` automatically.
  4. Paste the new Release APK HTTPS URL + `VERSION_CODE` into **Silent Agent OTA Update** in PWX Global MDM — every enrolled phone silently updates itself in the background with zero prompts and zero re-enrollment.

## Enroll Any Android Device as Device Owner
- **QR Code (Android 8–15)**: Factory-reset the phone, tap the Welcome screen **6 times** to open the QR scanner, and scan your PWX Global QR code.
- **Or via ADB (no factory reset, if no accounts are signed in yet)**:
  `adb install -r app-release.apk`
  `adb shell dpm set-device-owner com.pwxglobal.mdmagent/.PwxDeviceAdminReceiver`
- Includes Android 12+ `GET_PROVISIONING_MODE` (`PROVISIONING_MODE_FULLY_MANAGED_DEVICE`) and `ADMIN_POLICY_COMPLIANCE` handlers with `testOnly="false"`, so full **Device Owner** provisioning completes cleanly.
- Receives `server_url` and `checkin_token` automatically from your PWX Global MDM enrollment QR code (no secrets stored in this repo).
