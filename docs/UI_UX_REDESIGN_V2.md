# ShopLedger UI/UX Redesign V2

## Route audit

The project uses Angular 20, Angular Material and Tailwind v4. The routes below are the existing product scope. No new business screens or data are introduced by this redesign.

| Route | Screen | Existing behavior to preserve |
| --- | --- | --- |
| `/login`, `/signup`, `/admin/login` | Tenant and platform authentication | Existing auth services, validation and guards |
| `/dashboard` | Shop overview | Backend revenue/outstanding reports, recent bills and New Bill route |
| `/customers`, `/customers/:id` | Customer list and customer ledger | Search, paging, customer dialogs, permissions and payment recording |
| `/products` | Product catalog | Search, paging, create/edit and activate/deactivate |
| `/used-phones`, `/used-phones/new` | Used phone inventory and purchase | Search/status filters, ID proof and photo requirements, voucher output |
| `/bills`, `/bills/new` | Bill list and POS creation | Existing totals, tax, discounts, payment, save, print, share and WhatsApp |
| `/payments` | Open bills/payment collection | Existing payment dialogs and payment state |
| `/reports` | Revenue, outstanding and monthly reports | Existing backend reports, date range and CSV export |
| `/shop-settings` | Business, bank, invoice, regional and print settings | Existing settings fields, uploads and save behavior |
| `/employees` | Shop staff management | Existing employee dialogs, roles and permissions |
| `/admin/tenants` | Platform tenant approvals | Existing admin auth, tenant status actions and guards |
| `/forbidden` and fallback/error/coming-soon pages | Shared system states | Existing routes and messages |

Forgot/reset password and separate shop detail, shop bank, service catalog, and customer/payment report routes do not exist in the current route table.

## V2 findings and planned work

- The desktop top bar currently shows an unconnected search input and a disabled notification button. Remove those nonfunctional controls; retain the working theme toggle and account actions.
- The sidebar is fixed-width on desktop and the mobile drawer closes after navigation. Add a desktop collapse mode while retaining the drawer at phone widths.
- Dashboard currently displays only report data the APIs provide. Keep that data; do not invent a daily-sales or total-bills KPI.
- Shared data tables scroll on narrow screens. Add mobile record cards with important fields and actions while preserving desktop tables and pagination.
- New Bill currently stacks every section. Reflow it to a desktop editor plus summary and keep a one-column, touch-friendly flow on mobile.
- Product/customer dialogs should keep one content scroller and an accessible footer. The V2 product field groups will retain all current fields, including IMEI and HSN/SAC.
- Pending-approval state should use a compact warning banner and keep the write-lock explanation visible.
- The app shell should expose one vertical scroll container only when its content overflows. Dialogs should lock background shell/sidebar scroll and expose a single modal content scroller.

## Validation status

Angular production and Laravel-targeted builds passed after the V2 changes. The Capacitor build also passed. Six existing Angular unit tests passed. Production/Capacitor initial bundle is 764 kB, about 14 kB above the configured 750 kB warning budget. This project has no configured end-to-end script or browser automation dependency; no all-route viewport screenshots have been claimed. The production, Laravel-targeted and Capacitor builds and the unit suite were rerun after this V2 work. Manual visual checks at 1920, 1440, 1366, 1024, 768, 430, 375 and 320px remain required.
