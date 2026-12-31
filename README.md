# Staywise — PG management and growth

A responsive product prototype for a paying-guest business platform. The desktop workspace focuses on daily operations and growth; its small-screen layout uses a mobile navigation bar and includes a resident-facing portal view.

## Run locally

Requires Node.js 18 or later and MySQL 8.0+.

```powershell
Copy-Item .env.example .env
# Edit .env locally and enter your MySQL host, database (pgverse), user and password.
npm install
npm start
```

The app builds its selected Lucide React icons into a local browser bundle when starting; no icon CDN is required.

Create the `pgverse` database in MySQL if it does not already exist. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` in `.env`; credentials stay local and `.env` is excluded from version control and static file serving. Open `http://localhost:3000`. Startup applies the numbered SQL migrations in `migrations\`. Business data is stored in MySQL; a new account starts with empty properties, residents, enquiries and financial records.

The database contains normalized tables for organizations, properties, residents and stays, amenities, house rules, pricing options, notices, payment history, staff/property assignments, stay enquiries, leads, service requests and their timeline updates. `GET /api/health` checks the MySQL connection.

## What is included

- A public home page at `/` with searchable published stays, amenity shortcuts, property details, booking guidance and links to sign in or register. The Staywise logo on the sign-in page returns home. Its contact email is a clearly marked sample and must be replaced with a real support address before launch.
- Draft Privacy Policy and Terms of Service pages linked from the home footer. Tailor and review both documents, including contact details and retention practices, before launch.
- Data-driven owner overview and analytics for occupancy, paid rent, due rent, recorded expenses, net rent after expenses, monthly trends, property/tenant summaries, recent transactions, upcoming move-ins and open service requests.
- Platform administrator control center with searchable, paginated PG owner and listing directories; owner approval/rejection; activate/deactivate controls; safe PG archiving; platform status totals; and an auditable admin activity log. Archived PGs keep their resident and financial history.
- Tenant and staff dashboards built from their own active stay/payment/service-request records and assigned work queue.
- Property, resident, lead, finance, operations, growth, analytics and platform-admin navigation concepts.
- A resident portal view for rent, maintenance requests, notices and room details.
- Owner-editable property profiles and per-person rates per PG: daily/monthly, AC/Non-AC, with/without meals, with deposits, minimum stay and included-meal details.
- Owners can add, rename or remove shared amenity choices when saving a PG profile. Rename/removal updates the current PG's selection, while other PGs keep their existing selections as PG-only choices. Saved amenities stay selected in the list; the other-amenities field is for new entries. Name-matched icons appear on listings and resident room details; unrecognized names use a generic icon.
- Owner notice publishing, drafts, editing and deletion, scoped to a selected property and audience.
- Owner mess-menu planning by date, with daily/weekly views, week/month repeat, festival occasions and automatic in-app resident notices. These notices appear in the resident app; push notifications and email delivery are not configured.
- Resident meal opt-out requests for breakfast, lunch, evening snacks and dinner, with property-specific owner cutoff times and an owner request inbox filterable by date and meal. Requests are recorded in the owner Mess Menu workspace; push notifications and email delivery are not configured.
- Occupier-facing PG discovery, transparent rate comparison, move-in enquiries, published notices, payment history, local DEMO rent attempts, downloadable receipts and service requests.
- End-to-end service-request flow: residents submit and follow requests, owners triage and assign staff/set priority, staff share progress and resolution notes, and residents reply, reopen or confirm closure.
- Account access for PG owners, residents, invited staff and platform administrators, with owner verification and resident stay approval.
- Organization-scoped rent/deposit records and expenses, with owner transaction filters, payment status summaries and audited corrections for manual records.
- Responsive layouts for desktop, tablet and phone, including a mobile bottom navigation.

No payment gateway is configured. A clearly labelled DEMO rent flow is available only to loopback requests in local development; it records simulated successful, failed, pending or cancelled attempts, never transfers money, and cannot be used as a real collection method. DEMO collection is limited to the contracted rent for monthly stays. The existing billing model does not track previous balances, partial-payment balances, additional charges, discounts or late-fee rules; receipts and screens identify those limits instead of inventing amounts. Daily-plan payments remain owner-recorded. Paid DEMO transactions are immutable; owner corrections to manual records require a reason and are retained in a correction audit log. Completed payment receipts are generated as protected PDFs from persisted transaction and stay data.

Real payment processing, verified gateway callbacks/refunds, real-time messaging, push notifications, automated email delivery, imports, QR/campaign tracking and a production marketplace are not connected. Staff invitations are available in a local email preview for development; they are not sent externally. The account and role workflows are enforced by the API, but the platform still needs production email delivery, payment-provider integration and webhook verification, TLS deployment and audit monitoring before hosting real tenant data.

## Registration and sign-in

- Phone fields use a fixed `+91` prefix and accept 10 digits in the UI. A number is required for registration, enquiries and staff invitations; staff profile phone numbers can be cleared.
- **PG owners** select the owner account type to see owner-specific setup guidance and register with an organization name and email/password. A new owner is placed in a manual platform-review queue. They can create and edit private PG drafts, but cannot publish listings or invite staff until an administrator approves them.
- **Residents** self-register with an email/password, browse published PGs and send an account-linked stay request. A request is not a confirmed booking: the property owner must approve it and assign a room and bed before the resident portal is activated.
- **Staff** are invited by an approved PG owner from Staff management. The invitation is bound to the staff member's email and property, expires after 48 hours, and can be used once to set a password of 12–128 characters. Staff set their permanent password during activation, then sign in to a staff-only workspace. Local development shows a private email preview with the activation link; no email is sent until a delivery provider is configured.
- **Sign out** revokes the current server-side session. Sessions use an HTTP-only, same-site cookie and authenticated writes require a CSRF token.
- **Platform administrators** are provisioned by an operator, not through public registration. Use `npm run create-admin` on the server to create an administrator account.
- **Staff email preview** is available only to the inviting owner while the server process is running. The invitation token is stored as a hash; after a server restart, resend a pending invitation to generate a fresh local preview link.
- **Staff directory** supports search, responsibility/status filters, pagination, profile details, property access assignment, activation/deactivation and safe removal. The free-text responsibility is descriptive; all invited users retain the application's single `staff` authorization role.
- **Password recovery and change** are available to owners, staff, residents and administrators. Reset tokens are single-use, expire after one hour, are stored only as hashes, and revoke the user's active sessions. Users can change their password in the account dialog by confirming their current password; that keeps the current session and revokes other sessions. In local development, a reset link is shown in a loopback-only preview; no email is sent until an email provider is configured. Password reset is served at `/password-reset`.
- **Workspace navigation** records the active page in the URL so browser back/forward and page reloads restore the route, subject to the signed-in role's permissions.
- **End-to-end tests** use a separate local server on port 3101 by default and create/clean up only generated fixture rows in the configured loopback MySQL database. If that port is occupied, set `PLAYWRIGHT_PORT` to a free port before running `npm run test:e2e`; Chromium can be installed with `npx playwright install chromium`.
- If TLS terminates at a trusted reverse proxy, set `TRUST_PROXY=true` so same-origin checks recognize the forwarded HTTPS scheme. Only enable this when the app is reachable exclusively through that trusted proxy.
- Email verification and OTP are deferred; account creation currently trusts the email address supplied by the user.

## API

- `POST /api/auth/register` — create an owner or resident account; staff self-registration is disabled.
- `POST /api/auth/login` — email/password sign-in.
- `GET /api/auth/session` — current account and CSRF token, or `user: null`.
- `POST /api/auth/logout` — revoke the session.
- `GET /api/staff-invitations/:token` — validate an invitation link and return the invited staff/property details.
- `POST /api/staff-invitations/:token/activate` — set the invited staff member's password and atomically create the account.
- `GET /api/health`
- `GET /api/amenities` — shared amenity choices for owners.
- `GET /api/dashboard` — owner dashboard and analytics, scoped to the owner's organization; accepts validated `month`, `year`, `from`, `to` and owner-authorized `propertyId` filters.
- `GET /api/admin/dashboard` — platform-wide dashboard aggregates for administrators only; accepts `month` and `year`.
- `GET /api/residents` — owner stay roster from active/historical stay records.
- `GET /api/finance` — organization-scoped payment and expense summaries.
- `POST /api/stays/:id/payments` — record rent, deposit or other stay payment.
- `GET /api/owner/payments/:id` — owner-scoped transaction details and correction audit history.
- `GET /api/owner/payments/:id/receipt.pdf` — owner-authorized PDF receipt for a completed payment.
- `GET /api/occupier/payments` — signed-in resident's own payment history, including ended stays.
- `POST /api/occupier/payments` — local-loopback DEMO payment attempt with an idempotency key and simulated outcome.
- `POST /api/occupier/payments/:id/cancel` — cancel the resident's own pending DEMO attempt.
- `GET /api/occupier/payments/:id/receipt.pdf` — resident-authorized PDF receipt for their own completed payment.
- `POST /api/expenses` — record a property expense.
- `GET /api/properties` — owner properties, scoped to the signed-in organization.
- `POST /api/properties` — create a private PG draft with capacity.
- `GET /api/properties/:id`
- `PATCH /api/properties/:id` — update the property profile, capacity and public visibility.
- `GET /api/properties/:id/pricing`
- `PUT /api/properties/:id/pricing` — replace all four validated day/month and food/no-food options.
- `GET /api/properties/:id/notices`
- `POST /api/properties/:id/notices`
- `PATCH /api/notices/:id` — edit or publish/save a draft.
- `DELETE /api/notices/:id`
- `GET /api/public/properties` — published listings only; optional `q` and `city` query filters.
- `GET /api/public/properties/:slug` — public profile, available rates, public notices, amenities and house rules.
- `POST /api/stay-requests` — resident-only; validates the selected available rate and creates an account-linked request.
- `GET /api/stay-requests` — owner inbox, optionally filtered with `?propertyId=...`.
- `PATCH /api/stay-requests/:id` — update the enquiry stage; a request cannot move to `Booking` before approval.
- `PATCH /api/stay-requests/:id/approval` — owner approves/rejects a stay request; approval reserves capacity and requires an assigned room and bed.
- `GET /api/occupier/applications` — a resident's own stay requests and owner decisions.
- `GET /api/occupier/stay` — approved resident stay, next contracted rent period, applicable notices and service requests.
- `POST /api/occupier/service-requests` — create a resident request with category, subject, priority and optional room-entry permission.
- `GET /api/occupier/service-requests` — resident request history.
- `PATCH /api/occupier/service-requests/:id` — reply while staff are waiting, confirm resolution or request further help.
- `GET /api/staff?propertyId=...` — active staff profiles in the owner's organization, optionally scoped to a property.
- `GET /api/owner/staff-management` — list staff and invitations for the signed-in owner's organization.
- `GET /api/owner/staff/:id` — read an organization-scoped staff profile and assigned-work summary.
- `POST /api/owner/staff-invitations` — invite a staff member by name, email, optional phone, designation and property.
- `GET /api/owner/staff-invitations/:id/email-preview` — read the local invitation email preview, including its activation link.
- `POST /api/owner/staff-invitations/:id/resend` — issue a fresh single-use link and invalidate the previous one.
- `PATCH /api/owner/staff-invitations/:id/revoke` — revoke a pending invitation.
- `PATCH /api/owner/staff/:id` — activate or deactivate a staff account; deactivation revokes active sessions.
- `GET /api/admin/owner-registrations` — platform-admin owner review queue.
- `PATCH /api/admin/owner-registrations/:userId` — approve or reject an owner registration.
- `GET /api/owner/service-requests?propertyId=...&status=...` — owner request queue.
- `PATCH /api/owner/service-requests/:id` — assign/reassign staff, update priority or add an owner update. Staff assignment is restricted to staff linked to the request’s property.
- `GET /api/staff/service-requests` — assigned work queue for the signed-in staff account; staff IDs are derived from the session.
- `PATCH /api/staff/service-requests/:id` — assigned staff progress/status update; valid transitions are enforced by the API.
- `GET /api/leads`
- `POST /api/leads` — JSON: `{ "name": "...", "phone": "...", "propertyId": "...", "moveIn": "..." }`
- `PATCH /api/leads/:id` — JSON status: `New enquiry`, `Follow-up`, `Visit scheduled`, `Booking` or `Lost`

The stay enquiry API adds a lead for the owning organization but does not confirm availability until the owner approves and assigns a room/bed. Rates shown in resident pages are the owner-configured per-person charge; deposits are presented separately. Invoices, proration, partial-payment settlement, utilities, prior-balance ledgers and online payment collection remain future work. The local DEMO payment flow does not claim that money moved. Authentication, role authorization, organization scoping, CSRF checks, invitation hashing and authentication rate limiting are implemented for the current API. Before hosting real owner or tenant data, add email verification/OTP, administrator recovery, audit monitoring, backups, deployment secrets management, secure document storage, and a real payment provider with verified webhook processing. Do not expose identity documents or tenant contact details through public listing endpoints.

## Suggested product architecture

- **Web:** React or Next.js for the owner workspace, public PG pages and tenant portal.
- **Mobile:** React Native with Expo for resident/staff apps, push notifications and document capture; keep enquiry submission available on mobile web without an install.
- **Backend:** the current prototype uses Node.js, MySQL and explicit SQL migrations. Model `Organization → Membership → Property → Room/Bed` and scope every business record and query to the authorized organization/property before production.
- **Hosting:** deploy web and API separately, with managed MySQL, object storage for private documents, background workers for reminders and email/SMS/WhatsApp provider integrations.
- **Rollout:** ship property/bed inventory, residents, booking-to-move-in, rent ledger, dashboard, public PG page and lead funnel first. Add tenant tools, imports and campaign tracking next; launch marketplace, forecasting and pricing recommendations after a pilot validates demand.
