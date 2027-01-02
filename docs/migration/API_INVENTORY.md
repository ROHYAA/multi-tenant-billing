# API Inventory — ShopLedger (`/api/v1`)

> Sections A–E describe the original Spring Boot API (Phase 0 audit). The Laravel API (`backend-laravel/`) keeps that contract, and **section F** lists what Laravel has added since. Changelog at the bottom.

All controllers use `api.version=v1`. JSON success envelope:

```json
{ "success": true, "message": "...", "data": {}, "timestamp": "..." }
```

Error envelope:

```json
{ "success": false, "message": "...", "errorCode": "AUTH_1xxx", "fieldErrors": {}, "timestamp": "..." }
```

Pagination (`PageResponse`): `content`, `page`, `size`, `totalElements`, `totalPages`, `first`, `last`, `empty`, `hasNext`, `hasPrevious`.

Spring pageable query params: `page`, `size`, `sort` (e.g. `createdAt,desc`).

PDF endpoints return raw bytes, **not** the envelope.

Tenant is **never** taken from the request body for data access. Login requires `tenantSlug` only to choose which shop schema to authenticate against.

Authority strings: tenant permissions are `PERMISSION_{NAME}`; platform admin is `SUPER_ADMIN`.

---

## A. Used by the Angular 20 app (must stay compatible)

### Auth — `AuthController` `/auth`

| Method | Path | Auth | Angular caller | Notes |
|---|---|---|---|---|
| POST | `/auth/signup` | Public | `AuthService.signup` | Creates shop `PENDING_APPROVAL`, schema, OWNER user, sets cookies. Body: name, email, password (see `SignupRequest`). |
| POST | `/auth/login` | Public | `AuthService.login` | Body: `{ email, password, tenantSlug }`. Cookies only; no tokens in `data`. |
| POST | `/auth/refresh` | Public (cookie) | `AuthService.refreshSession` | Refresh cookie path-scoped. Body may include `tenantSlug`. |
| POST | `/auth/logout` | Authenticated (or cookie clear) | `AuthService.logout` | Revokes refresh; clears cookies. |
| GET | `/auth/me` | Tenant JWT | `AuthService.bootstrapSession` | Flatter `UserProfileResponse` (not login shape). |

Cookie names: `access_token`, `refresh_token`. CORS credentials required for browser.

### Admin auth — `AdminAuthController` `/admin/auth`

| Method | Path | Auth | Angular |
|---|---|---|---|
| POST | `/admin/auth/login` | Public | `AdminAuthService.login` |
| POST | `/admin/auth/refresh` | Public (admin refresh cookie) | (interceptor excluded) |
| POST | `/admin/auth/logout` | `SUPER_ADMIN` | `AdminAuthService.logout` |
| GET | `/admin/auth/me` | `SUPER_ADMIN` | `AdminAuthService.checkSession` |

Separate cookies/paths from tenant auth (`CookieConstants.ADMIN_REFRESH_PATH`).

### Admin tenants — `AdminTenantController` `/admin/tenants`

Class-level `SUPER_ADMIN`.

| Method | Path | Angular |
|---|---|---|
| GET | `/admin/tenants` | list (`status` optional) |
| POST | `/admin/tenants/{id}/approve` | `{ planName, subscriptionExpiresAt }` |
| POST | `/admin/tenants/{id}/reactivate` | same body as approve |
| PUT | `/admin/tenants/{id}/status` | `{ status, reason }` |

Present in API, **not** called by current Angular admin page: GET `/{id}`, GET `/{id}/users`, DELETE `/{id}`.

### Customers — `CustomerController` `/customers`

| Method | Path | Permission | Angular |
|---|---|---|---|
| POST | `/customers` | CUSTOMER_MANAGE | create |
| GET | `/customers` | CUSTOMER_MANAGE | list/search pageable |
| GET | `/customers/walkin` | **BILLING_MANAGE** | default POS customer |
| GET | `/customers/{id}` | CUSTOMER_MANAGE | detail |
| PUT | `/customers/{id}` | CUSTOMER_MANAGE | update |
| DELETE | `/customers/{id}` | CUSTOMER_MANAGE | soft delete (walk-in protected) |

### Products — `ProductController` `/products`

| Method | Path | Permission | Angular |
|---|---|---|---|
| POST | `/products` | PRODUCT_MANAGE | create |
| GET | `/products` | PRODUCT_MANAGE | list |
| GET | `/products/active` | **BILLING_MANAGE** | POS catalog |
| GET | `/products/{id}` | PRODUCT_MANAGE | (service has it; list UI may not) |
| PUT | `/products/{id}` | PRODUCT_MANAGE | update |
| DELETE | `/products/{id}` | PRODUCT_MANAGE | deactivate |
| POST | `/products/{id}/reactivate` | PRODUCT_MANAGE | reactivate |

### Bills — `BillController` `/business-invoices`

Class-level `BILLING_MANAGE`. Path kept as `business-invoices` after table rename to `bills`.

| Method | Path | Angular | Behavior |
|---|---|---|---|
| POST | `/business-invoices` | create | DRAFT; server totals; invoice number from `number_series` |
| GET | `/business-invoices` | list, dashboard, customer summary | filters: `customerId`, `status` |
| POST | `/{id}/finalize` | create-bill chain | DRAFT→OPEN; due date +30 days |
| POST | `/business-payments/{id}` | create-bill chain | see payments |
| GET | `/{id}/download` | print | PDF blob; query `copyType` ORIGINAL\|DUPLICATE\|TRIPLICATE |

Not used by Angular today: GET `/{id}`, POST `/{id}/items`, DELETE `/{id}/items/{itemId}`, POST `/{id}/send`, POST `/{id}/void`, GET `/{id}/preview`.

Create body (`CreateBillRequest`):

```json
{
  "customerId": 1,
  "currency": "INR",
  "notes": null,
  "discountAmount": 0,
  "items": [
    { "productId": 10, "quantity": 2 },
    { "productId": null, "description": "Service", "quantity": 1, "unitPrice": 100, "taxPercentage": 18 }
  ]
}
```

If `productId` is set, server overwrites description/price/tax from the catalog.

### Payments — `PaymentController` `/business-payments`

Class-level `BILLING_MANAGE`.

| Method | Path | Angular |
|---|---|---|
| POST | `/{invoiceId}` | record against one bill |
| GET | `/invoice/{invoiceId}` | payment list |
| GET | `/invoice/{invoiceId}/outstanding` | outstanding number |
| POST | `/customer/{customerId}` | FIFO allocation |
| GET | `/customer/{customerId}/outstanding` | FIFO preview + customer detail |
| PATCH | `/{paymentId}/confirm` | confirm CREDIT PENDING |

Record body: `{ amount, method, notes?, paidAt? }`.  
Methods: `CASH|CARD|UPI|NETBANKING|BANK_TRANSFER|CREDIT`.

### Reports — `ReportController` `/reports`

Class-level `BILLING_MANAGE`.

| Method | Path | Angular |
|---|---|---|
| GET | `/reports/revenue?from&to` | ISO instants |
| GET | `/reports/outstanding` | OPEN bills |
| GET | `/reports/monthly?year` | 12 rows |

### Shop settings — `ShopSettingsController` `/shop-settings`

| Method | Path | Authz | Angular |
|---|---|---|---|
| GET | `/shop-settings` | any authenticated tenant user | get |
| PUT | `/shop-settings` | TENANT_MANAGE | partial update |

Fields: see `shop-settings.model.ts` / `DATABASE_MAPPING.md`. `businessType` current enum: `RETAIL|WHOLESALE|SERVICE|RESTAURANT|PHARMACY|OTHER`.

### Bill templates — `BillTemplateController` `/bill-templates`

| Method | Path | Angular |
|---|---|---|
| GET | `/bill-templates` | settings page |

Public catalog; no write API.

### Attachments — `AttachmentController` `/attachments`

| Method | Path | Authz | Angular |
|---|---|---|---|
| POST | `/attachments?purpose=` | TENANT_MANAGE, multipart `file` | logo/signature upload |
| GET | `/{id}/file` | authenticated tenant (no TENANT_MANAGE) | `<img src>` |

Purpose: `LOGO|SIGNATURE|STAMP|QR_CODE|OTHER`. GET metadata and DELETE exist; settings UI uses upload + file URL.

---

## B. Backend exists; Angular does not call (preserve or document as unused)

### Auth extras

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/tenants` | **Not public** in `SecurityConfig` | Email → tenant list; anti-enumeration 200. Unused. |
| POST | `/auth/forgot-password` | Public | `{ tenantSlug, email }` always 200 |
| POST | `/auth/reset-password` | Public | token + new password |

### Tenant self-service — `ShopController` `/tenant`

| Method | Path | Authz |
|---|---|---|
| GET | `/tenant` | authenticated |
| PUT | `/tenant` | TENANT_MANAGE |
| GET | `/tenant/schema` | TENANT_MANAGE |
| GET | `/tenant/status` | authenticated |
| POST | `/tenant/deactivate` | TENANT_MANAGE + OWNER role check in service |
| POST | `/tenant/reactivate` | TENANT_MANAGE |

### Users / roles / permissions

`UserController` `/users`, `RoleController` `/roles`, `PermissionController` `/permissions` — full CRUD + role assignment. Angular has no screens. Still required if OWNER/ADMIN/EMPLOYEE RBAC stays server-side (signup seeds roles).

### Bills unused verbs

Add/remove line items on DRAFT, send email+PDF, void, preview PDF, get-by-id. POS UI skips item-edit APIs because it creates a complete bill in one POST.

### Admin unused

GET tenant detail, list tenant users, DELETE tenant (soft, schema **not** dropped).  
`AuditLogController` `/admin/audit-logs` (filters, statistics).  
`AdminUserController` `DELETE /admin/users/tenant/{tenantId}/user/{userId}`.

### Health

`GET /health` public.

---

## C. Legacy SaaS billing (compiled; tables dropped; Angular unused)

Do **not** rebuild these for ShopLedger unless product requires SaaS subscriptions again.

| Controller | Base path |
|---|---|
| `legacy...PlanController` | `/plans` |
| `legacy...AdminMetricsController` | `/admin/metrics` |
| `legacy...DashboardController` | `/dashboard` |
| `legacy...InvoiceController` | `/invoices` (platform) |
| `legacy...PaymentController` | `/payments` (platform) |
| `legacy...SubscriptionController` | `/subscriptions` |
| `legacy...UsageController` | `/usage` |
| `legacy...RazorpayWebhookController` | `/webhooks/razorpay` |

Collision risk: `/dashboard` vs Angular dashboard (Angular uses reports + bills, not this controller). `/payments` vs `/business-payments`.

---

## D. Error codes (sample — `ErrorCode` enum)

Families: `AUTH_1xxx`, `TNT_2xxx`, `TKN_3xxx`, `RES_4xxx`, `PAY_5xxx`, `VAL_6xxx`, `SUB_7xxx`, `GEN_9001`.

Filter-generated codes (not always the enum): `TENANT_PENDING_APPROVAL`, `TOKEN_REVOKED`, `UNAUTHORIZED`.

Laravel should keep `errorCode` strings the Angular snackbars / `ApiError` already surface.

---

## E. Compatibility contract for Laravel (Phase 2+)

Must keep unless a breaking-change log is approved:

1. Prefix `/api/v1`
2. Envelope + `PageResponse` field names (camelCase JSON)
3. Cookie names and refresh path
4. Path names `/business-invoices` and `/business-payments` (not `/bills`)
5. Permission names and `PERMISSION_` prefix in Spring Security (Laravel gates can map internally but JWT/session authorities Angular stores are **unprefixed** names like `BILLING_MANAGE` from `/auth/me`)
6. Confirm Angular `current-user.model.ts` permission strings vs JWT — UI checks `permissions.includes('BILLING_MANAGE')` **without** `PERMISSION_`
7. Instant timestamps as ISO-8601
8. Enum strings uppercase as today
9. Blob PDF `Content-Disposition` attachment vs inline for download/preview
10. Multipart attachment `purpose` query param

Document every deviation in a Phase 2 `BREAKING_API_CHANGES.md` (not created in Phase 0).

---

## F. Laravel additions (current API, not in the Java app)

All routes below need a tenant JWT (cookie or `Authorization: Bearer`) and are scoped to the caller's shop (`shop_id` from the token, never from the request). Writes are blocked while the shop is not ACTIVE.

### Used phones — `UsedPhoneController` `/used-phones` (permission `PRODUCT_MANAGE`)

| Method | Path | Notes |
|---|---|---|
| GET | `/used-phones/imei-check?imei=` | History for one IMEI: `{ imei, validImei, inStock, purchases[], sales[] }`. Used by the Buy form as you type. |
| POST | `/used-phones/photos?purpose=` | Multipart `file` (PNG/JPEG ≤ 2 MB). `purpose`: `ID_PROOF` · `SELLER_PHOTO` · `PHONE_PHOTO` · `SELLER_SIGNATURE`. Returns `{ id, url, … }`. Separate from `/attachments` so staff (not only admins) can capture ID proof. |
| GET | `/used-phones` | Paged list (`page`, `size`). Filters: `status=IN_STOCK|SOLD`, `search` (voucher, seller, mobile, brand, model, IMEI). Newest first. |
| POST | `/used-phones` | Buy-in. Creates voucher `PUR-0001…`, a product in stock, and the purchase record. Body below. |
| GET | `/used-phones/{id}` | One purchase, including photo URLs, `soldInvoiceNumber`, `buyerName`, `buyerMobile`. |
| GET | `/used-phones/{id}/voucher` | A4 purchase-voucher PDF (attachment, `PUR-xxxx.pdf`, `Content-Length` set). |
| GET | `/used-phones/{id}/voucher/preview` | Same PDF, `inline`. |

**POST body.** Required: `sellerName`, `sellerMobile` (10-digit Indian; `+91`/`0` prefixes accepted), `sellerIdType` (`AADHAAR|PAN|DRIVING_LICENCE|VOTER_ID|PASSPORT|OTHER`), `sellerIdNumber`, `idProofAttachmentId`, `brand`, `model`, `imei1`, `declarationAccepted: true`, `purchasePrice`.
Optional: `sellerAddress`, `sellerPhotoAttachmentId`, `phonePhotoAttachmentId`, `sellerSignatureAttachmentId`, `color`, `storage`, `imei2`, `serialNumber`, `conditionGrade` (`LIKE_NEW|GOOD|FAIR|POOR`), `batteryHealth` (1–100), `accessories[]`, `hasOriginalBill`, `ceirChecked`, `sellingPrice` (defaults to the purchase price), `taxPercentage` (0–28), `paymentMethod` (`CASH|UPI|BANK_TRANSFER|CARD`), `notes`.

**Rules (all return HTTP 400 with a message):**
- IMEI must be 15 digits with a valid Luhn check digit. IMEI 2 must differ from IMEI 1.
- ID number is validated per type. **Aadhaar is stored masked** (`XXXX XXXX 1234`).
- An IMEI that is already in stock (in the register or as an active product) cannot be bought again. A phone that was **sold** can be bought back, and gets a new voucher.
- Purchase records have no delete endpoint. Photos linked to a purchase cannot be deleted via `/attachments/{id}` (400).

### Bills — changes on `/business-invoices`

- `items[].imei` accepted on create. The response includes `items[].imei` and **`customerPhone`** (added 2026-10-25 for "Send on WhatsApp").
- **Used-phone lines** are matched by `productId`, or by `imei` when the price was edited and the line is sent as free text:
  - **On create and finalize:** the customer must be a named customer with a mobile number (not walk-in), the quantity must be 1, and the phone must not already be sold. Otherwise 400.
  - **On finalize:** the purchase becomes `SOLD`, gets `soldBillId` and the buyer, and its product is deactivated.
  - **On void:** the phone returns to stock and its product is reactivated.
- **PDF (`/download`, `/preview`):**
  - Redesigned tax invoice with real font metrics and a drawn ₹ symbol. A4 bills continue onto further pages, repeating the header row.
  - 58/80 mm thermal receipts are trimmed to their content.
  - `Content-Length` is always sent. Identical images are embedded once (Android's print spooler garbled duplicates).

### Products — changes on `/products`

- `imei` field (14–16 digits) on create, update and response. The response also includes `usedPhonePurchaseId` (null for normal products).
- IMEI uniqueness is checked against **active** products only, so a sold (inactive) phone can be bought in again.
- `POST /products/{id}/reactivate` returns 400 for a used phone that is already sold.

### Other Laravel endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/business-types` | Public catalog `{ code, label, legacy }` (Phase 4). |
| GET/POST/PUT/DELETE | `/users`, `/users/{id}`, `/users/{id}/role`, `/users/{id}/status`, `/users/me` | Employee management. Only `EMPLOYEE` users can be created. |
| POST | `/attachments?purpose=` | Purposes now also accept the four used-phone photo purposes. |

### Client notes (Android app)

- The Capacitor app sends `X-ShopLedger-Client: capacitor` and uses Bearer tokens (see `PHASE_7_CAPACITOR.md`).
- The app verifies that every PDF download is complete (`%PDF` header and `%%EOF` trailer) and retries twice.

---

### AI stock entry — `AiStockController` `/ai-stock` (permission `PRODUCT_MANAGE`)

| Method | Path | Notes |
|---|---|---|
| POST | `/ai-stock/analyze` | `multipart/form-data`, `images[]`: 1–4 JPEG/PNG/WEBP, 3 MB each. Returns a draft; creates no product or stock. |

`data`: `analysisId`, `product` (`brand`, `model`, `modelNumber`, `category`, `manufacturer`, `ram`, `storage`, `colour`, `variantLabel`, `barcode`, `imei1`, `imei2`, `description`, `serialNumbers[]`), `confidence` (field → 0–1), `fieldsRequiringVerification[]`, `warnings[]`. Missing values are null.

Errors: `400` `VAL_6001` bad upload; `403` permission or write-blocked shop; `429` `AI_4290` per-minute, `AI_4291` daily limit; `503` `AI_5031` not configured or provider failure.

### Stock — `StockController` (Laravel only)

| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | `/stock-receipts` | PRODUCT_MANAGE | Receive stock. `201`; a retry with the same `idempotencyKey` and body returns `200`. |
| GET | `/stock-receipts/{id}` | PRODUCT_MANAGE | |
| POST | `/stock-receipts/{id}/void` | PRODUCT_MANAGE | Only while nothing from it is sold. |
| GET | `/products/{id}/units` | BILLING_MANAGE | In-stock IMEI/serial units. |
| GET | `/products/{id}/stock-movements` | PRODUCT_MANAGE | Latest 200; each has `unit` (IMEI or serial) for numbered items. |

Request body for `/stock-receipts`: see [AI_STOCK_ENTRY.md](../AI_STOCK_ENTRY.md) "API contract".

**Corrections and returns**

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/products/{id}/stock` | PRODUCT_MANAGE | On hand, units and movements. |
| POST | `/products/{id}/stock-adjustments` | PRODUCT_MANAGE | `idempotencyKey`, `type` (`ADJUSTMENT`, `DAMAGE`, `LOSS`), `quantity` or `unitId`, `reason`. |
| POST | `/business-invoices/{id}/returns` | BILLING_MANAGE | `idempotencyKey`, `itemId`, `quantity`, `condition` (`RESELLABLE`, `DAMAGED`), `reason`. Stock only, no refund. |

**Receipts list and low stock**

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/stock-receipts` | PRODUCT_MANAGE | Paged (`page`, `size`), newest first; lines include `productName`. |
| GET | `/stock/low` | PRODUCT_MANAGE | Tracked, active products at or below their alert level. |
| PUT | `/products/{id}/reorder-level` | PRODUCT_MANAGE | `reorderLevel`: number, or null for the shop default. |

Product `inventory` also has `reorderLevel` and `lowStock`.

Bill responses add `items[].stockTracked` and `items[].returnedQuantity`.

**Changes to existing endpoints**

- Product responses add `inventory`: `{trackingMode, onHand}`, or null when untracked.
- Bill lines accept `stockProductId` and `inventoryUnitId`; bill responses add `items[].inventoryUnitId`.
- Finalize reduces stock and returns `409` if there is not enough; void restores it.
- Product and used-phone creation reject an IMEI that is in stock as a boxed unit.

## Changelog

| Date | Change |
|---|---|
| 2026-10-29 | Added section F (Laravel additions). |
| 2026-10-25 | Bill responses include `customerPhone` (for "Send on WhatsApp"). |
| 2026-10-21 | Used-phone buy/sell API (`/used-phones/*`), used-phone rules on bill create/finalize/void, product `usedPhonePurchaseId`, attachment delete guard, voucher PDF, redesigned invoice PDF, `Content-Length` on PDFs. |
| 2026-10-14 | Phase 0 audit of the Java API (sections A–E). |
| 2026-12-28 | `POST /ai-stock/analyze` (AI stock entry, Phase 3). Laravel only. |
| 2026-12-28 | Stock receipts, units and movements; stock reduction on finalize, restore on void; product `inventory`. Laravel only. |
| 2026-12-30 | Stock adjustments, customer returns, `/products/{id}/stock`. Laravel only. |
| 2027-01-02 | Receipt list, low-stock list and alert level. Laravel only. |
| 2027-01-02 | Invoice PDF: UPI QR code (amount only while unpaid), short bills fit one page. Adds `bacon/bacon-qr-code`. Laravel only. |
| 2027-01-02 | `phoneFeatures` added to `/auth/me` and the login/signup `tenant` object. False hides IMEI and used-phone screens (screens only; the APIs are not blocked). True for `MOBILE_ELECTRONICS`, shops with no type, and shops with used-phone records. Laravel only. |
| 2027-01-02 | Java A4 invoice PDF (`CASH_MEMO_V1`): bank details beside the UPI QR and signature, short bills fit one page, no QR amount once paid, no QR on draft or void bills. |
| 2027-01-02 | **Java API:** `POST /stock-receipts`, `GET /products/{id}/stock` and `/units`, `inventory` on products, `inventoryUnitId`/`stockProductId` on bill lines; finalize reduces stock and void restores it. Uploaded files are stored in the database (`V30`, `V31`). |
