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

Create the `pgverse` database in MySQL if it does not already exist. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` in `.env`; credentials stay local and `.env` is excluded from version control and static file serving. Open `http://localhost:3000`. Startup applies the numbered SQL migrations in `migrations\`. Business data is stored in MySQL; a new account starts with empty properties, residents, enquiries and financial records.

The database contains normalized tables for organizations, properties, residents and stays, amenities, house rules, pricing options, notices, payment history, staff/property assignments, stay enquiries, leads, service requests and their timeline updates. `GET /api/health` checks the MySQL connection.

## What is included

- Owner overview for occupancy, collections, tasks, property performance and recent activity.
- Property, resident, lead, finance, operations, growth, analytics and platform-admin navigation concepts.
- A resident portal view for rent, maintenance requests, notices and room details.
- Owner-editable property profiles and four per-person rates per PG: day-wise/monthly, each with/without food, with deposits, minimum stay and included-meal details.
- Owner notice publishing, drafts, editing and deletion, scoped to a selected property and audience.
- Occupier-facing PG discovery, transparent rate comparison, move-in enquiries, published notices, payment history and service requests.
- End-to-end service-request flow: residents submit and follow requests, owners triage and assign staff/set priority, staff share progress and resolution notes, and residents reply, reopen or confirm closure.
- Account access for PG owners, residents, invited staff and platform administrators, with owner verification and resident stay approval.
- Organization-scoped rent/deposit payment and expense records, feeding the owner dashboard and analytics from MySQL.
- Responsive layouts for desktop, tablet and phone, including a mobile bottom navigation.

Online payment processing, real-time messaging, OTP/email delivery, imports, QR/campaign tracking and a production marketplace are not connected. Owners record payments and expenses in the workspace; online collection is not enabled. The account and role workflows are enforced by the API, but the platform still needs production operations such as verified email delivery, TLS deployment and audit monitoring before hosting real tenant data.

## Registration and sign-in

- **PG owners** register with an organization name and email/password. A new owner is placed in a manual platform-review queue. They can create and edit private PG drafts, but cannot publish listings or invite staff until an administrator approves them.
- **Residents** self-register with an email/password, browse published PGs and send an account-linked stay request. A request is not a confirmed booking: the property owner must approve it and assign a room and bed before the resident portal is activated.
- **Staff** use the staff invitation code created by an approved owner for a specific PG. Codes are one-time and expire after 48 hours.
- **Sign out** revokes the current server-side session. Sessions use an HTTP-only, same-site cookie and authenticated writes require a CSRF token.
- **Platform administrators** are provisioned by an operator, not through public registration. Use `npm run create-admin` on the server to create an administrator account.
- If TLS terminates at a trusted reverse proxy, set `TRUST_PROXY=true` so same-origin checks recognize the forwarded HTTPS scheme. Only enable this when the app is reachable exclusively through that trusted proxy.
- Email verification and OTP are deferred; account creation currently trusts the email address supplied by the user.

## API

- `POST /api/auth/register` — create an owner, resident, or invited staff account.
- `POST /api/auth/login` — email/password sign-in.
- `GET /api/auth/session` — current account and CSRF token, or `user: null`.
- `POST /api/auth/logout` — revoke the session.
- `GET /api/health`
- `GET /api/dashboard` — owner workspace, scoped to the owner's organization.
- `GET /api/residents` — owner stay roster from active/historical stay records.
- `GET /api/finance` — organization-scoped payment and expense summaries.
- `POST /api/stays/:id/payments` — record rent, deposit or other stay payment.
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
- `GET /api/occupier/stay` — approved resident stay, applicable notices and payment history.
- `POST /api/occupier/service-requests` — create a resident request with category, subject, priority and optional room-entry permission.
- `GET /api/occupier/service-requests` — resident request history.
- `PATCH /api/occupier/service-requests/:id` — reply while staff are waiting, confirm resolution or request further help.
- `GET /api/staff?propertyId=...` — active staff profiles in the owner's organization, optionally scoped to a property.
- `POST /api/owner/staff-invitations` — create a one-time staff code for one of the owner's properties.
- `GET /api/admin/owner-registrations` — platform-admin owner review queue.
- `PATCH /api/admin/owner-registrations/:userId` — approve or reject an owner registration.
- `GET /api/owner/service-requests?propertyId=...&status=...` — owner request queue.
- `PATCH /api/owner/service-requests/:id` — assign/reassign staff, update priority or add an owner update. Staff assignment is restricted to staff linked to the request’s property.
- `GET /api/staff/service-requests` — assigned work queue for the signed-in staff account; staff IDs are derived from the session.
- `PATCH /api/staff/service-requests/:id` — assigned staff progress/status update; valid transitions are enforced by the API.
- `GET /api/leads`
- `POST /api/leads` — JSON: `{ "name": "...", "phone": "...", "propertyId": "...", "moveIn": "..." }`
- `PATCH /api/leads/:id` — JSON status: `New enquiry`, `Follow-up`, `Visit scheduled`, `Booking` or `Lost`

The stay enquiry API adds a lead for the owning organization but does not confirm availability until the owner approves and assigns a room/bed. Rates shown in resident pages are the owner-configured per-person charge; deposits are presented separately, while invoices, proration, utilities and online payment collection remain future work. Authentication, role authorization, organization scoping, CSRF checks, invitation hashing and authentication rate limiting are implemented for the current API. Before hosting real owner or tenant data, add email verification/OTP, administrator recovery, audit logging/monitoring, backups, deployment secrets management, secure document storage, and payment-provider webhook verification. Do not expose identity documents or tenant contact details through public listing endpoints.

## Suggested product architecture

- **Web:** React or Next.js for the owner workspace, public PG pages and tenant portal.
- **Mobile:** React Native with Expo for resident/staff apps, push notifications and document capture; keep enquiry submission available on mobile web without an install.
- **Backend:** the current prototype uses Node.js, MySQL and explicit SQL migrations. Model `Organization → Membership → Property → Room/Bed` and scope every business record and query to the authorized organization/property before production.
- **Hosting:** deploy web and API separately, with managed MySQL, object storage for private documents, background workers for reminders and email/SMS/WhatsApp provider integrations.
- **Rollout:** ship property/bed inventory, residents, booking-to-move-in, rent ledger, dashboard, public PG page and lead funnel first. Add tenant tools, imports and campaign tracking next; launch marketplace, forecasting and pricing recommendations after a pilot validates demand.
