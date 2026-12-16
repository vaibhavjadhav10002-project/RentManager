# Digital Tenant Register

A hotel-guest-style check-in register for PGs, built on top of your existing tenants, rooms and payments. **It is a record-keeping tool — not a police verification certificate.**

## Using it (owner)
**More → Tenant Register** (or the sidebar).
- **Check-in** button → one form: tenant name, mobile, permanent address, occupation, emergency contact, room + bed, check-in date, rent/deposit → **tenant consent** (read-out text + tenant types their name) → photo + ID proof. Photo/ID unlock only after consent is accepted.
- After saving you get the tenant's app login (mobile + temporary password) to copy / send on WhatsApp.
- List with search (name / mobile / room) and filters: **All · Active · Checked out · Incomplete** (missing consent, photo, ID, address or emergency contact — this also flags tenants you added before this feature).
- Tap a record to **edit** details, replace/delete documents, view **stay history** and the **activity log**, **check out** (date + reason) and **Download PDF** (full record; ID images are included only if you tick the box).
- Checked-out tenants stay in the register (filter "Checked out") — nothing is deleted. A returning person gets a new check-in; the earlier record remains.

## Identity documents
ID types: Aadhaar (masked), Voter ID, Driving licence, Passport, PAN, college/office ID, other. Only the **last 4 digits** (Aadhaar: exactly 4) are stored as text — the full number is never typed or stored in the register; it only exists inside the uploaded (masked) document.

## Security
- **New private bucket `tenant-register-docs`** (not public). Documents open only through 10-minute signed links; owners see only their own property's files (`owns_property_from_path`); tenants can read only their own folder.
- **Consent enforced in the database:** a CHECK constraint refuses any photo/ID path without `consent_given`, and the storage upload policy refuses uploads until a consent row exists.
- RLS on all new tables: owners manage their own properties only; tenants can only read their own register/stays; the activity log is append-only.
- Check-in/check-out history is maintained by a database trigger on `tenants`, so it stays correct whichever existing screen changes a tenant (approval, room change, leaving, left).

## Setup
Run `supabase/50_digital_tenant_register.sql` in the Supabase SQL Editor, redeploy. Existing tenants get a back-filled stay automatically.

## ⚠️ Existing issue found in your project (not changed by this feature)
The older **`tenant-documents`** bucket is **public** (migration 38 sets `public = true`) and the onboarding/join screens store `getPublicUrl()` links for photos and Aadhaar images. Anyone holding such a link can open the file. The Digital Register does not use that bucket. To fix the old data you would switch those screens to signed URLs and then make the bucket private — say the word and I'll do that migration carefully, because it touches the join/onboarding/approval screens. Also note `tenants.aadhaar_number` currently stores the **full 12-digit Aadhaar number** (onboarding wizard); under UIDAI rules private parties should not store it — consider moving to last-4 only.

## Limits
- Phone number is read-only in the record (it is the tenant's login); change it from the Tenants page.
- Room/bed changes made elsewhere are logged automatically; the register does not move rooms itself.
- Re-activating a checked-out tenant is not offered (it would distort the rent ledger); register a new check-in instead.
