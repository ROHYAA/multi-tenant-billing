# ShopLedger Responsive UI/UX Audit

Audit scope: Angular application routes, shared shell and components, feature screens, global styles, and Capacitor configuration. The current frontend uses Angular 20, Angular Material, and Tailwind CSS v4 utilities. There is no standalone Tailwind configuration file. The active frontend API environment can target the Java API or Laravel API; this audit changes presentation only.

## Route and screen inventory

| Route / screen | Current implementation | Responsive assessment | Priority |
| --- | --- | --- | --- |
| `/login` | Tenant sign-in | Shared centered card; verify narrow viewport and keyboard behavior | High |
| `/signup` | Shop and owner registration | Shared auth layout; long forms need predictable single-column flow | High |
| `/admin/login` | Separate platform admin sign-in | Separate auth flow; should share visual tokens and small-screen spacing | Medium |
| `/dashboard` | Revenue, outstanding, chart, recent bills, New Bill | Grid collapses; improve hierarchy and constrain wide-screen content | High |
| `/customers` | Search, paginated table, add/edit dialogs | Table scrolls horizontally; dialogs and action targets need mobile fit | High |
| `/customers/:id` | Customer details and ledger | Verify data wrapping, ledger actions, and compact layout | High |
| `/products` | Search, paginated table, add/edit dialog | Table scrolls; dialogs need compact fields and stable footer | High |
| `/used-phones` | Inventory list and actions | Table/list and action menus need narrow-screen review | Medium |
| `/used-phones/new` | Used phone purchase form | Multi-field form should stack at small widths | Medium |
| `/bills` | Status filter, history, reprint/share actions | Table scrolls; preserve accessible action controls | High |
| `/bills/new` | Customer, item entry, cart, totals, payment, save/print/share | Core workflow; mobile item editor and total/action visibility need the most attention | Critical |
| `/payments` | Open bills and record-payment dialog | Table and payment dialog need mobile-safe actions | High |
| `/reports` | Date filters, summaries and charts | Verify chart and filter reflow | Medium |
| `/employees` | Staff table and add/edit dialog | Table scrolls; forms/dialogs need responsive constraints | Medium |
| `/shop-settings` | Business and invoice settings | Long settings form needs sensible section spacing and narrow layout | High |
| `/admin/tenants` | Platform tenant approval/management table | Wide table is scrollable; action buttons need touch-friendly wrapping | Medium |
| `/forbidden`, not-found, server-error, coming-soon | Shared status/placeholder pages | Ensure centered content does not overflow narrow viewports | Low |

## Features not present as separate screens

- Forgot-password and password-reset routes are not registered.
- Shop detail, approval detail, bank-detail, and invoice-configuration screens are not separate routes. Shop settings and platform tenant actions are the existing surfaces.
- There is no standalone services-management route. Products are the current catalog surface.
- Reports are present as one reports page; no distinct customer/payment report routes were found.

## Shared component findings

- The shell already uses a side navigation on desktop and an overlay drawer below 768px. Main content currently uses fixed padding steps and does not have a shared maximum readable width.
- The top bar has a desktop search input that is not backed by route-aware search behavior. Keep it visually secondary and prevent it from compressing account actions.
- Data tables already provide horizontal scrolling and keyboard focus. Preserve the scroll region and improve small-screen headers, row sizing, and paginator wrapping.
- Customer and product dialogs have dedicated responsive styles from earlier changes. Align them with shared dialog tokens and verify consistent footer wrapping.
- Shared page-header, empty-state, loading, confirmation, chart, and auth components are available and should carry the common design rules.
- Angular Material owns controls and dialogs; Tailwind utilities provide layout. Keep both roles and avoid adding a UI dependency.

## Prioritized implementation plan

1. Establish shared color, surface, border, radius, spacing, focus, and control tokens in global styles.
2. Improve shell width, safe-area spacing, mobile drawer behavior, top-bar compression, and touch targets.
3. Standardize page headers, tables, filters, empty/error states, and dialogs.
4. Refine authentication, dashboard, customer/product/settings/staff forms, and report layouts using existing data and routes.
5. Prioritize the new-bill workflow: make item entry and cart readable at 320–430px, keep totals and actions clear, and preserve calculations, payloads, and payment behavior.
6. Check Capacitor safe areas, keyboard scrolling, dialogs, and print behavior without changing business logic.
7. Run Angular build and available unit tests. Browser viewport checks will be reported separately if browser automation is unavailable.

## Validation matrix

Requested viewports: 1920px+, 1440px, 1366px, 1024px, 768px, 430px, 375px, and 320px. Check horizontal overflow, dialogs, navigation, tables, form actions, billing controls, and print/share controls. Automated build and unit test results do not substitute for visual inspection.

## Implementation and validation update

Completed shared responsive work:

- Added ShopLedger surface, border, status, radius, shadow, and focus tokens. Added reduced-motion support and a 320px minimum layout width.
- Constrained application content on wide screens, applied responsive and native safe-area padding, and made the mobile drawer close after navigation.
- Improved top-bar compression, sidebar touch targets, page-header wrapping, table headers/pagination, dialog sizing, and narrow auth-card spacing.
- Made bill item entry and cart rows reflow on mobile, emphasized the total, and preserved existing calculation, request, payment, and print/share logic.
- Added keyboard focus and scroll semantics to the monthly report table. Applied responsive tab overflow handling to reports and shop settings.
- Fixed the confirmation dialog’s 320px minimum width so it can fit a 320px viewport.

Validation completed:

- `npm run build`: passed. Angular reports the initial bundle is 760.82 kB, 10.82 kB above the configured 750 kB warning budget.
- `npm run build:capacitor`: passed with the same bundle warning.
- `npx ng build --configuration=laravel`: passed.
- `npm test -- --watch=false --browsers=ChromeHeadless`: passed, 6/6 tests.
- Updated the existing default API environment expectation to this workspace’s local Java API port, 8082.
- No end-to-end test script or browser automation package is present. Logged-in pages were not visually inspected at all eight requested widths, and no before/after screenshots were captured. The browser verification matrix remains pending.

Remaining screens and product features:

- The route inventory above covers every current route, and shared improvements apply across those routed screens. Screen-specific manual visual checks for dashboard, customer detail, used-phone purchase, payments, reports, staff, settings, and admin tenant pages remain pending.
- Forgot/reset password, separate shop detail/approval settings, and a distinct services screen are not implemented routes; no functionality was invented for them.
