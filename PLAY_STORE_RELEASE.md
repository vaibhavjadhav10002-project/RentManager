# Google Play release guide (Rentivo)

Everything below is already done in code unless marked **YOU**.

## What was changed for Play compliance
| Requirement | Status |
|---|---|
| Target API 36 (Android 16) — mandatory for new apps since 31 Aug 2026 | Done: Capacitor 8, `targetSdk/compileSdk 36`, `minSdk 24`, AGP 8.13, Gradle 8.14.3 |
| No self-updating / APK install outside Play | Done: `ApkInstallerPlugin` + `REQUEST_INSTALL_PACKAGES` removed; update prompt only runs if that plugin exists (never in this build) |
| Android App Bundle (.aab) | Done: CI builds a signed `.aab` (artifact `android-release-aab`) |
| Privacy policy URL | Done: `/privacy` (public) |
| Terms of Service | Done: `/terms` |
| Account deletion (in-app + web) | Done: Settings → Danger Zone (owner), profile menu (tenant), `/delete-account` page, `POST /api/account/delete` |
| Data backup of auth tokens | `allowBackup="false"` |
| Android 13+ notification permission | `POST_NOTIFICATIONS` declared |
| Edge-to-edge (forced on API 35+) | Headers/bottom nav use Capacitor 8's `--safe-area-inset-*` with `env()` fallback |

## YOU must do before building
1. **Install Node 22+ and Android Studio Otter (2025.2.1)+, JDK 21.**
2. `npm install` (this rewrites `package-lock.json` for Capacitor 8 — **commit the new lock file**, CI uses `npm ci`).
3. `npx cap migrate` (answers yes) — it re-applies the exact official Gradle values; then `npx cap sync android`.
4. Vercel env vars: `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_COMPANY_NAME` (shown on the legal pages; also in `.env.local.example`).
5. Vercel env var `SUPABASE_SERVICE_ROLE_KEY` must be set (account deletion uses it, server-side only).
6. GitHub secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `CAPACITOR_SERVER_URL` (must be your real https domain, not the placeholder).
7. **Push notifications:** create a Firebase project → add Android app `com.rentivo.app` → download `google-services.json` → put it at `android/app/google-services.json` (it is intentionally not in the repo). Without it Android push will not work.
8. Icon, splash and Play graphics are already regenerated in orange (`play-store-assets/` has the 512 icon and 1024×500 feature graphic). Take 2–8 phone screenshots from the real app for the listing.

## Play Console checklist (YOU)
- Create app → **Use Play App Signing** → upload the `.aab` from the CI artifact `android-release-aab`.
- Store listing: name, short description (80 chars), full description, 512×512 icon, 1024×500 feature graphic, ≥2 phone screenshots (take from the new UI).
- **Privacy policy URL:** `https://<your-domain>/privacy`
- **Account deletion URL (Data safety → Data deletion):** `https://<your-domain>/delete-account`
- App access: give Play reviewers a working **owner login** and a **tenant login** (Play Console → App content → App access), because there is no public sign-up.
- Content rating questionnaire, Target audience (18+), Ads = No, Government app = No, Financial features: declare "No loans / not a payments provider" (UPI links open the user's own UPI app).
- Data safety form — declare collected (all encrypted in transit, deletable on request, not sold):
  Personal info (name, email, phone), Financial info (payment records; online payments are processed by Cashfree — card/UPI/bank details are entered on Cashfree's page and not stored by the app; declare Cashfree as a service provider/third party that receives payment-related data), Photos (user-uploaded docs), Device or other IDs (push token), App activity/diagnostics. Sharing: none for ads; processors (Supabase, Vercel, Firebase) are service providers.
- Run an **Internal testing** release first and install it on a real phone (Android 14/15/16) before production.

## Suggested listing text
**Short:** Manage PG rent, tenants, dues, notices and complaints in one app.

**Full:** Rentivo helps PG and hostel owners run their property from their phone. Track monthly rent and deposits, see who is overdue, record payments, share receipts, manage rooms and beds, log expenses, post notices, handle complaints and visitors, and see profit reports at a glance. Tenants get their own login to view dues, pay through their UPI app, raise complaints and read notices. Multiple properties supported.

## Known caveat
The app is a Capacitor shell around your hosted site (`server.url`). It adds native push, camera, share and splash, which is what you should highlight in the listing; a pure website wrapper can be rejected for "minimum functionality".
Account deletion for owners also purges their `tenant-documents` and `automatic-backups` files. Notice attachments are stored under random names, so they are not purged automatically.
Minification is left **off** (`minifyEnabled = false`) on purpose: it cannot be safely verified without a device test. Enable it later after testing push/camera.
