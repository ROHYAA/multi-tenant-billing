# ShopLedger Dashboard Redesign V3

## What changed

- Replaced the email greeting with the profile name from `GET /auth/me`; the dashboard falls back to a neutral greeting when the name is unavailable.
- Added four compact KPIs: Today's Sales, Monthly Revenue, Outstanding Amount, and Total Bills.
- Added a responsive 12-month collected-revenue chart with labeled value ticks and hover values.
- Reworked Recent Bills into compact rows showing invoice, customer, date, amount, status, and a duplicate-copy print action. The section has loading, error/retry, and empty states.
- Added permission-gated New Bill, Add Customer, and Add Product quick actions. The latter two reuse the existing forms.
- Kept payment-method totals when the revenue endpoint returns them. Recent payments and customer-level balances are omitted because there is no suitable aggregate/list endpoint for those dashboard sections.
- Updated the shared bar chart without adding a chart dependency or changing report calculations.

## API data and limits

| Dashboard data | Existing API | Meaning used in the UI |
| --- | --- | --- |
| Today's Sales | `GET /reports/revenue?from=&to=` | `totalRevenue`, based on confirmed payments and their `paidAt` timestamps in the requested range |
| Monthly Revenue and payment methods | `GET /reports/revenue?from=&to=` | Same confirmed-payment definition, from the start of the current month through now |
| Outstanding Amount | `GET /reports/outstanding` | `totalOutstanding` across open bills |
| Total Bills and Recent Bills | `GET /business-invoices?page=0&size=5&sort=createdAt,desc` | Paged `totalElements` plus the newest five bill records |
| Sales trend | `GET /reports/monthly?year=` for the current and previous calendar years | The trailing 12 monthly `collected` values |
| Profile greeting | `GET /auth/me` | Authenticated user's `name` |
| Reprint | `GET /business-invoices/{id}/download?copyType=DUPLICATE` | Existing duplicate PDF output |

The backend can aggregate a revenue total for arbitrary date ranges, but it does not expose daily or weekly buckets. The dashboard therefore shows a true 12-month series and does not offer 7-day or 30-day trend buttons. Adding those chart ranges cleanly would require a bucketed time-series response from the API. No API or database changes were made for V3.

The current report endpoint accepts instants rather than a shop-local date. The dashboard uses the browser's local calendar boundaries for today's and monthly KPI requests; a future API contract should define shop-timezone boundaries explicitly for shops whose configured timezone differs from their device timezone.

## Responsive layout

- Wide desktop: four KPIs across, with the chart and recent bills in a balanced two-column layout.
- Tablet and compact laptop: two KPI columns and stacked analytics panels.
- Phone: compact two-column KPIs, stacked panels, and touch-sized quick actions. At 360px and below, KPI contents stack inside each card to keep values readable.

## Validation

- `npm run build` — passed. Angular reports the existing initial bundle budget warning (763.28 kB versus 750 kB); the dashboard component style is within its 8 kB hard budget.
- `npm test -- --watch=false --browsers=ChromeHeadless` — passed, 6 of 6 existing tests.
- No Playwright/Cypress end-to-end setup is configured. The authenticated dashboard was not screenshot-tested at 1920, 1440, 1366, 1024, 768, 430, 375, or 320px; those manual viewport checks remain outstanding.
