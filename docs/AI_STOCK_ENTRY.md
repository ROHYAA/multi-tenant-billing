# AI Stock Entry

## Status

**Phases 3–5 are implemented (2026-12-28):** AI analysis, the review screen, stock receipts and stock reduction on sale. Tests pass on SQLite and MySQL 8. Not yet done: a test with real box photos, a manual run in a browser or on a phone, the Capacitor camera plugin (Phase 6). Nothing has been deployed and no real database migrated.

Decisions on approval:

- **Stock reduction on sale is in scope.** Bill finalization reduces stock and void restores it, as described under "Compatibility with existing modules". It is built with the stock tables, after the receipt workflow. Draft bills do not reserve stock.
- Multi-branch is out of scope; one shop per account.

## Phase 1 findings

### Product screen and API

- Angular's Products page is `frontend/src/app/features/products/product-list/`. Its existing Add Product action opens `ProductFormDialog`; the page uses the shared paged `DataTable` and reloads it after a successful dialog save.
- The Angular product contract in `frontend/src/app/features/products/product.model.ts` contains name, description, selling price, tax, HSN/SAC code, one optional IMEI, unit, and active state.
- Laravel exposes authenticated, `PRODUCT_MANAGE`-gated endpoints under `/api/v1/products`. `ProductController` validates requests and delegates writes to `ProductService`.
- `ProductService` scopes products through the `Product` Eloquent model. If an IMEI is supplied, it checks for an active duplicate IMEI; otherwise it rejects an exact duplicate product name. The current IMEI check is application-level and the database has no unique `(shop_id, imei)` constraint.

### Existing inventory model and schema

- The Laravel `products` table stores catalog/billing fields and an optional IMEI. It has no quantity, purchase price, supplier, brand, model, color, RAM, storage, or serial-number fields.
- `UsedPhoneService` is a per-device used-phone buy-in workflow. In a transaction it creates one product and one `used_phone_purchases` row with seller identity fields, proof attachment, ownership declaration, device identifiers, purchase/selling prices, and a voucher. That workflow must remain separate for sealed/new stock because its seller identity and legal declaration requirements do not match this use case.
- Billing uses product IDs and bill-item quantities. Any future stock ledger must define how stock is received, reserved/decremented on bill finalization, and restored on void without changing bill totals or payment calculations.

### Tenant security and persistence

- Laravel's `auth.jwt` middleware resolves the authenticated user and shop from the signed token and establishes `ShopContext`; the request does not need or accept a client-selected shop ID.
- `Product` uses `BelongsToShop`, which adds a shop global scope and assigns `shop_id` on creation. New AI usage and stock records should follow the same tenant ownership pattern.
- Laravel has a MySQL connection configuration, while automated feature tests default to SQLite. Tests should mock Gemini and run without a real provider key or quota use.
- Existing attachment uploads are permanent, restricted to PNG/JPEG, capped at 2 MB, and use the `TENANT_MANAGE` permission. AI packaging images should not reuse that flow: analyze the request's temporary uploads in memory or private temporary storage and clean up deterministically.
- The only current custom rate limiter found is for authentication. AI analysis needs its own configurable shop/user quota and request throttle.

### Capacitor

- The project has an Android Capacitor platform and `frontend/capacitor.config.ts`. There is no iOS project directory.
- `@capacitor/camera` is not currently a frontend dependency. Android manifest already declares image-capture package visibility; a Capacitor camera/gallery integration will still need the official plugin added and synchronized to Android. Desktop upload can use a standard file input/drop target.

## Recommended implementation design

### Inventory model decision

The current Product endpoint cannot persist the requested purchase price, quantity, supplier, model attributes, or a second serial identifier. Mapping all of these into `name`/`description` would lose structured data, and creating multiple same-name products is blocked by the current duplicate-name rule. The used-phone buy-in endpoint is not an appropriate substitute.

**Recommended path:** add a small, tenant-scoped inventory layer without changing billing math:

1. Keep `products` as the billable catalog item and add structured optional catalog attributes needed for matching (brand, model/model number, category, color, RAM, storage, variant, manufacturer, and barcode where it identifies the model).
2. Add stock receipt/movement records for quantity, purchase price, optional supplier, and actor/time audit. Do not overwrite the existing selling price with purchase cost.
3. Add per-unit identity records for IMEI/serial-tracked devices, with tenant-scoped unique constraints for IMEI and an agreed serial-number policy. Keep used-phone purchases and their existing legal requirements unchanged.
4. Integrate stock decrement/restore with existing bill finalization/void lifecycle only after confirming the desired behavior for insufficient stock and legacy products. Preserve current invoice and payment calculations.

This is an additive schema/API change required to make the requested manual inventory fields durable. A smaller catalog-only AI assistant could call the existing Product endpoint, but it would not satisfy quantity, purchase-cost, or supplier tracking; it is not recommended as “AI Stock Entry.”

### Service boundaries

- Add a Laravel Gemini client behind an interface/service so provider choice stays replaceable. Read key, model, timeout, image-size limit, per-shop daily cap, and maximum images from server configuration/environment only.
- Add an authenticated analysis endpoint, protected by `PRODUCT_MANAGE` and a shop/user throttle. It validates image MIME/size/count, sends only packaging images to Gemini, validates the structured response server-side, returns uncertainty/warnings, and creates no records.
- Keep analyze output as a draft in the Angular page. Every field remains editable, with provenance/confidence state. Prices, quantity, supplier, and condition are manual-only; the model must return missing/unreadable values as null.
- Add a separate confirm endpoint. It revalidates client-submitted fields, resolves the shop from `ShopContext`, detects existing model/IMEI/serial matches, writes the catalog/receipt/unit records in one transaction, and returns the created product. Similar-model matches warn; they never merge or overwrite automatically.
- Persist only minimal AI usage metadata (shop, actor, model, time, outcome, and usage counters if provided). Never persist image bytes or prompt contents by default.

## Planned phases

1. **Inspection and plan** — complete; no code changes.
2. **Contracts and data model** — complete and approved. Confirm stock semantics, duplicate behavior, response JSON, quota defaults, and serial-number rules. Check current official Gemini model/JSON-schema/free-tier availability before choosing a model.
3. **Laravel provider integration** — implemented (see "Phase 3 notes"). configuration, Gemini client, extraction service, schema validation, temporary image handling, rate/quota controls, and mocked unit/feature tests. No inventory writes from analyze.
4. **Angular upload/review** — implemented (see "Phase 4 notes"). Products entry action, multiple image previews/removal, camera/gallery/file selection, analysis/retry states, editable extracted fields, uncertainty display, and manual stock fields.
5. **Confirm and stock persistence** — additive migrations and transactional tenant-scoped service; duplicate checks; stock reduction on bill finalization and restore on void. Implemented (see "Phase 5 notes").
6. **Capacitor camera/gallery** — add and synchronize the official Capacitor Camera plugin for Android, retain desktop upload, and verify runtime permissions and cancellation/errors.
7. **Verification and release notes** — run Laravel feature tests with fake Gemini, Angular tests/build, security and tenant-isolation checks, then document deployment configuration. Do not deploy or run against production data without explicit approval.

## Approved Phase 1 direction

The user approved the Hybrid Inventory Model: quantity-based stock for ordinary goods, serialized units for IMEI/serial-tracked devices, receipts with cost/supplier/date, product variants, an auditable movement ledger, strict tenant isolation, and no mixing with Used Phones buy-in. The detailed schema and API contract below are the Phase 2 design now awaiting review. Gemini quota defaults remain deferred until the implementation phase checks the account's current official limits.

## Verification performed in Phase 1

Read the Products page/dialog and models, Laravel product controller/service/model, product and used-phone migrations, used-phone buy-in service/controller, tenant context/global scope, API route permissions, attachment handling, existing tenant-isolation tests, Laravel database configuration, and Capacitor Android setup. No test suite was run because this phase made no application code changes.

## Phase 2 — Hybrid inventory design (approval draft)

### Design decisions

- Existing `products` rows remain the IDs selected by bill lines. A sellable color/RAM/storage combination is one existing Product row plus one `product_variants` detail row. A `product_families` row groups those saleable variants by model. This keeps `bill_items.product_id` stable and avoids changing existing bill request IDs.
- A missing `product_variants` row means **legacy untracked**. Existing products are not silently assigned zero stock or pulled into stock enforcement. New receipt-based stock requires an explicit `QUANTITY` or `SERIALIZED` tracking mode.
- `products.price` remains the selling price. Purchase cost is stored only on the receipt line, so receipts for the same variant can have different unit costs without overwriting one another.
- AI analysis returns a draft only. The browser keeps editable draft values; no image or product is saved by the analyze endpoint. The final receipt request is the explicit user-confirmed write.
- Supplier is a receipt-time text snapshot in V1 (name plus optional invoice number); no supplier directory currently exists. This avoids introducing a separate supplier subsystem.
- The stock ledger is append-only. Correcting received stock means voiding an unconsumed receipt with compensating movements or making a reasoned adjustment; received rows are not deleted or silently rewritten.

### Proposed MySQL tables

Existing `products`, `bills`, and `used_phone_purchases` remain in place. New tenant-owned rows carry `shop_id`, timestamps, and actor audit fields following the Laravel conventions.

| Table | Important fields | Constraints and purpose |
| --- | --- | --- |
| `product_families` | `id`, `shop_id`, `display_name`, `brand`, `model_name`, `model_number`, `category`, `manufacturer`, `specifications JSON` | One shop-owned model grouping. Similar names are indexed for warnings, not globally unique. |
| `product_variants` | `id`, `shop_id`, `product_id`, nullable `family_id`, `sku`, `ram`, `storage`, `colour`, `variant_label`, `barcode`, `specifications JSON`, `tracking_mode`, `unit_of_measure` | One-to-one with an existing billable Product (`UNIQUE(shop_id, product_id)`). One row represents one sellable variant. `tracking_mode` is `QUANTITY` or `SERIALIZED`; absence means legacy untracked. |
| `stock_receipts` | `id`, `shop_id`, `receipt_number`, `supplier_name`, `supplier_invoice_number`, `purchase_date`, `received_at`, `status`, `idempotency_key`, `request_hash` | `UNIQUE(shop_id, receipt_number)` and `UNIQUE(shop_id, idempotency_key)`. Header captures supplier and invoice/date snapshots. A stored request hash distinguishes safe retries from conflicting reuse. Confirmed receipt rows are not edited in place. |
| `stock_receipt_lines` | `id`, `shop_id`, `receipt_id`, `product_variant_id`, `quantity_received DECIMAL(12,2)`, `purchase_unit_cost DECIMAL(12,2)`, `line_cost_snapshot DECIMAL(14,2)` | Receipt-scoped SKU and cost layer. Different receipts for the same variant retain separate costs. Composite FKs enforce same-shop receipt and variant references. |
| `inventory_balances` | `id`, `shop_id`, `product_variant_id`, `quantity_on_hand DECIMAL(12,2)`, `updated_at` | `UNIQUE(shop_id, product_variant_id)`. Transactionally maintained projection for fast reads; movements remain the audit source of truth. No draft-bill reservation in V1. |
| `inventory_units` | `id`, `shop_id`, `product_variant_id`, `receipt_line_id`, `status`, `received_at` | One row per serialized physical unit. Quantity line count must equal the number of units received. Identifiers live in the tenant registry below. |
| `tenant_inventory_identifiers` | `id`, `shop_id`, `identifier_type`, `normalized_value`, nullable `product_id`, `used_phone_purchase_id`, `inventory_unit_id` | `UNIQUE(shop_id, identifier_type, normalized_value)`. A MySQL CHECK requires exactly one owner column. Composite FKs bind each owner to the same shop. Coordinates uniqueness across legacy Product IMEIs, Used Phone identifiers, and new boxed units without making those purchase workflows the same entity. |
| `stock_movements` | `id`, `shop_id`, `product_variant_id`, nullable `receipt_line_id`, `inventory_unit_id`, future `bill_item_id`, `movement_type`, signed `quantity_delta DECIMAL(12,2)`, `unit_cost_snapshot`, `reversal_of_id`, `reason`, `created_by`, `created_at` | Append-only audit ledger. Receipt, sale, reversal, return, damage/loss, and manual adjustment are explicit types. Same-shop composite FKs; correction points to the movement it reverses. |
| `ai_stock_analyses` | UUID `id`, `shop_id`, `user_id`, `model_name`, `status`, `image_count`, `input_bytes`, optional provider usage counters, `expires_at`, `consumed_at`, `created_at` | Minimal request/quota audit only. No images, prompt text, or full AI response stored. Tenant/user ownership checked at confirmation. |
| `stock_receipt_analyses` | `shop_id`, `receipt_id`, `analysis_id` | Tenant-scoped join table recording which one-time analyses were consumed by a confirmed receipt. Composite FKs prevent linking another shop's analysis. |

`product_variants` is deliberately an extension of an existing Product, not a new billable ID. For example, separate RAM/storage/color options have separate Product IDs/prices and share a `product_families` row. Existing Products without this extension keep today's response and billing behavior.

All new foreign-key relations should include `shop_id` on both sides. Add redundant `UNIQUE(shop_id, id)` indexes to existing referenced tables where MySQL needs them for composite foreign keys. The exact deployed MySQL version must be checked before relying on enforced CHECK constraints.

### Entity relationship diagram

```mermaid
erDiagram
    SHOPS ||--o{ PRODUCT_FAMILIES : owns
    SHOPS ||--o{ PRODUCT_VARIANTS : owns
    PRODUCT_FAMILIES ||--o{ PRODUCT_VARIANTS : groups
    PRODUCTS ||--o| PRODUCT_VARIANTS : billable_product_extension
    SHOPS ||--o{ STOCK_RECEIPTS : owns
    STOCK_RECEIPTS ||--|{ STOCK_RECEIPT_LINES : contains
    PRODUCT_VARIANTS ||--o{ STOCK_RECEIPT_LINES : received_as
    PRODUCT_VARIANTS ||--o| INVENTORY_BALANCES : projects
    STOCK_RECEIPT_LINES ||--o{ INVENTORY_UNITS : creates_serial_units
    PRODUCT_VARIANTS ||--o{ INVENTORY_UNITS : identifies_variant
    PRODUCT_VARIANTS ||--o{ STOCK_MOVEMENTS : records
    STOCK_RECEIPT_LINES ||--o{ STOCK_MOVEMENTS : receipt_cost_layer
    INVENTORY_UNITS ||--o{ STOCK_MOVEMENTS : unit_history
    STOCK_RECEIPTS ||--o{ STOCK_RECEIPT_ANALYSES : records
    AI_STOCK_ANALYSES ||--o| STOCK_RECEIPT_ANALYSES : consumed_once
    PRODUCTS ||--o{ TENANT_INVENTORY_IDENTIFIERS : legacy_product_owner
    USED_PHONE_PURCHASES ||--o{ TENANT_INVENTORY_IDENTIFIERS : legacy_used_phone_owner
    INVENTORY_UNITS ||--o{ TENANT_INVENTORY_IDENTIFIERS : boxed_stock_owner
```

Every edge into a tenant-owned table is additionally constrained by the matching `shop_id`; it is omitted from the picture for readability. `STOCK_MOVEMENTS` will gain a composite same-shop reference to `BILL_ITEMS` when the later billing-integration phase is approved.

### Inventory lifecycle and movement rules

1. **Analyze** — validate image count, MIME, and byte size; call Gemini; validate the response. This phase writes only minimal `ai_stock_analyses` usage metadata. Product, receipt, quantity, and units remain a client-side editable draft.
2. **Review** — user edits every field and manually enters selling price, purchase cost, quantity, supplier, purchase date, and identifiers. Similar family/variant matches are warnings. The server never auto-merges a match.
3. **Confirm receipt** — one DB transaction creates/selects the family, creates/selects the existing Product and its variant extension, creates receipt header/lines, validates identifiers, creates serialized units if applicable, appends receipt movements, updates balance rows under `SELECT ... FOR UPDATE`, and consumes the analysis IDs. Any failure rolls the entire transaction back.
4. **Quantity variant receipt** — positive quantity is required; `units[]` is forbidden; append one `RECEIPT` movement for the received quantity.
5. **Serialized variant receipt** — quantity must be a positive integer; exactly one unit object is required per received unit. Each unit must contain at least one unique IMEI or serial value. Append one `RECEIPT` movement of `+1` per unit. Unreadable identifiers must be entered or corrected before this receipt can be confirmed.
6. **Identifier uniqueness** — normalize whitespace/case and IMEI punctuation; IMEIs and serials are unique per tenant and identifier type across new units and existing Product/Used Phone identifiers. A duplicate from another shop is allowed. DB uniqueness is authoritative; preflight checks only improve messages.
7. **Receipt corrections** — an unconsumed receipt can be voided by appending inverse movements and changing units to a non-stock void status. If any quantity/unit has already been consumed, reject whole-receipt void and require a separately audited adjustment/return flow. Never hard-delete a confirmed receipt or movement.
8. **Stock status** — serialized units begin `IN_STOCK`; later bill integration may transition them to `SOLD`; explicit returns can transition them back only through a return movement. `DAMAGED` and `LOST` require reasoned negative movements. `RESERVED` is deferred until draft-bill reservation semantics are approved.
9. **Cost layers** — receipt lines retain their original unit cost. The product selling price remains separate. FIFO allocation can associate later sale movements to receipt lines; no costing calculation is introduced into billing totals.
10. **Idempotency and rollback** — client supplies a UUID idempotency key. Repeating the same payload returns the original receipt; reusing the key with a different payload returns conflict. Transaction rollback must leave no product/variant/receipt/unit/movement/balance partial state.

### API contract

All routes are under `/api/v1`, use existing `ApiResponse`, require `auth.jwt` and `PRODUCT_MANAGE`, and resolve `shop_id` from `ShopContext`. No request accepts a shop/tenant ID.

#### `POST /ai-stock/analyze`

`multipart/form-data`: `images[]` (one or more JPG/JPEG/PNG/WEBP; bounded by server configuration). The endpoint uses request-temporary bytes or private temporary files cleaned in `finally`; it does not call `AttachmentService` or persist photos. It does not create/update Product, receipt, balance, unit, or movement records.

Success `data` shape:

```json
{
  "analysisId": "uuid",
  "product": {
    "brand": null,
    "model": null,
    "modelNumber": null,
    "category": null,
    "manufacturer": null,
    "ram": null,
    "storage": null,
    "colour": null,
    "variantLabel": null,
    "barcode": null,
    "serialNumbers": [],
    "imei1": null,
    "imei2": null,
    "description": null
  },
  "confidence": {},
  "fieldsRequiringVerification": [],
  "warnings": []
}
```

`confidence` is a field-name-to-number map when the configured Gemini response can support it. Missing/unreadable values remain null/empty and are listed as warnings/verification requirements; the server validates types and allowed lengths before responding. No price, cost, quantity, supplier, or purchase date is AI-supplied.

#### `POST /stock-receipts`

This is the explicit human-confirmed write endpoint used by AI Stock Entry and future manual receiving. A non-null `analysisId` must belong to this shop and current user, be successful/unconsumed, and be within its configured expiry. All fields are validated again; the AI response itself is never trusted as confirmation.

```json
{
  "idempotencyKey": "uuid",
  "analysisIds": ["uuid"],
  "supplierName": "manually entered or selected text",
  "supplierInvoiceNumber": "optional supplier invoice reference",
  "purchaseDate": "YYYY-MM-DD",
  "items": [
    {
      "existingProductId": null,
      "product": {
        "name": "manually reviewed billable name",
        "description": null,
        "sellingPrice": 0,
        "taxPercentage": 0,
        "hsnSacCode": null,
        "unitOfMeasure": "pcs"
      },
      "family": {
        "familyId": null,
        "displayName": "manually reviewed model family",
        "brand": null,
        "model": null,
        "modelNumber": null,
        "category": null,
        "manufacturer": null
      },
      "variant": {
        "trackingMode": "SERIALIZED",
        "ram": null,
        "storage": null,
        "colour": null,
        "variantLabel": null,
        "barcode": null,
        "specifications": {}
      },
      "quantity": 1,
      "purchaseUnitCost": 0,
      "units": [
        { "imei1": null, "imei2": null, "serialNumber": null }
      ]
    }
  ]
}
```

For an existing `existingProductId`, the server verifies shop ownership and resolves its variant; product/family data is not overwritten. For a new item, the server creates a Product row and family/variant extension in the transaction. A `QUANTITY` item sends no `units`; a `SERIALIZED` item sends exactly `quantity` unit objects. New product `sellingPrice` maps to existing `products.price`; receipt `purchaseUnitCost` never does.

Success returns the created receipt and line IDs, selected/created Product IDs, receipt status, quantities, and resulting on-hand totals. Existing Product responses may add optional `family`, `variant`, and `inventory` objects; existing properties and request contracts remain unchanged. New read routes are `GET /stock-receipts/{id}`, `GET /products/{id}/inventory`, and `GET /products/{id}/stock-movements` (all shop-scoped, `PRODUCT_MANAGE`). Receipt voiding is `POST /stock-receipts/{id}/void` and follows the reversal rules above.

Expected error behavior: `422` validation (including quantity/unit mismatch), `409` duplicate identifier, similar-product decision, or idempotency conflict, `403` permission/write lock, `404` cross-shop or missing resource (avoid existence leaks), `429` rate/daily quota, and sanitized `503` provider outage/quota/config errors. Provider key, raw provider body, and image bytes are never returned.

#### Provider and quota configuration (contract only)

Proposed environment keys are `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT`, `GEMINI_MAX_IMAGE_SIZE`, `AI_STOCK_MAX_IMAGES`, `AI_STOCK_DAILY_SHOP_LIMIT`, and `AI_STOCK_RATE_PER_MINUTE`. Exact defaults and current free-tier model availability are deferred to the provider implementation phase and must be checked against official Gemini documentation at that time. Shared-cache throttling protects bursts; `ai_stock_analyses` provides auditable daily usage. Free access is quota-limited, not unlimited.

### Migration and rollout strategy

1. **Preflight only:** inventory current MySQL version, table engines, table sizes, duplicate product IMEIs, duplicate used-phone IMEI1/IMEI2/serial values, and `Product.imei` values that mirror a linked UsedPhonePurchase. Produce a conflict report; do not silently resolve or delete source data.
2. **Tenant-safe keys:** add `UNIQUE(shop_id, id)` to referenced existing tables (`products`, `used_phone_purchases`, and `bill_items` when preparing future billing linkage). Add indexes online where the deployed MySQL version/size permits; test lock duration on a copy.
3. **Catalog extension:** create `product_families` and `product_variants` with composite tenant FKs. Backfill no variant rows by default, preserving legacy-untracked behavior. Do not infer stock counts from existing products or used-phone purchases.
4. **Receipts and balances:** create `stock_receipts`, `stock_receipt_lines`, and `inventory_balances`; do not create balance rows for old products. Empty new tables are safe for old API code.
5. **Units and identifier registry:** create `inventory_units` and `tenant_inventory_identifiers`, then backfill existing product IMEIs and used-phone identifiers. For a used phone whose IMEI1 also appears on its linked Product, register one identifier owner (the UsedPhonePurchase) rather than inserting a duplicate. Abort and report any true same-tenant duplicate before enforcing unique keys.
6. **Ledger and AI usage:** create append-only `stock_movements`, minimal `ai_stock_analyses`, and `stock_receipt_analyses`, with same-shop composite FKs and indexes on `(shop_id, product_variant_id, created_at)`/receipt references.
7. **Rollout:** deploy additive schema first, then backend endpoints behind permission/config, then Angular and Capacitor. Monitor tenant-scoped movement/balance reconciliation before enabling any future bill deduction. Production migrations/backfills require explicit release approval.

Once real receipts exist, rollback must be a forward corrective migration or an explicitly audited data export/restore. Dropping ledger tables is not an acceptable production rollback. Development/test `down()` can remove empty tables; it must refuse destructive rollback when stock data exists.

### Tenant isolation strategy

- `auth.jwt` resolves the actor/shop and sets `ShopContext`. AI and stock controllers use `ShopContext::requireShopId()` or tenant-scoped services; no body/path `shopId` is accepted.
- Every new Eloquent model uses `BelongsToShop`. Queries remain scoped; admin bypass is not exposed on shop stock routes.
- Every direct relation stores `shop_id` and uses composite `(shop_id, parent_id)` foreign keys, preventing cross-shop receipt/product/unit references even if a wrong numeric ID is submitted.
- Identifier uniqueness is `(shop_id, identifier_type, normalized_value)`, so one shop cannot register an IMEI twice across any supported owner source, while different shops can independently sell the same model/identifier namespace if policy requires.
- Analyze IDs are checked against both `shop_id` and `user_id`; confirm and read endpoints check ownership before returning data. Cross-shop references return the normal not-found response.
- Image bytes are private request data, never a public attachment. Model/API responses omit provider internals. Rate keys include shop and actor; global IP throttles also protect unauthenticated network abuse.

### Compatibility with existing modules

- **Products:** current product IDs, fields, create/edit/deactivate endpoints, table, and price meaning remain valid. New structured variant/stock data is optional/additive. Legacy product rows remain untracked until explicitly received through the new workflow. Existing `ProductService` remains the common catalog writer, called within the receipt transaction after server-side validation.
- **Bills:** no bill totals, tax, discount, payment, or invoice calculation changes in this design. `bill_items.product_id` continues to reference the existing Product ID. A later approved phase can add a nullable `inventory_unit_id` for serialized sale selection, then call an InventoryService inside `BillService::finalize()`'s existing DB transaction. Quantity variants can lock/decrement the balance; serialized variants can lock/mark one exact unit sold. If insufficient stock, finalization returns conflict and the entire finalization transaction rolls back. Draft bills do not reserve stock in the first integration unless separately approved.
- **Voids and payments:** later bill integration appends exact reversal movements and restores units in `BillService::voidInvoice()`'s existing transaction for eligible non-paid bills. Existing prohibition on voiding paid invoices and all payment rules remain unchanged. Paid refunds do not automatically restock; a separate audited return flow is required.
- **Used Phones:** `UsedPhoneService`, `used_phone_purchases`, seller proof, ownership declaration, voucher, and sold/release lifecycle remain untouched. AI boxed stock never creates a UsedPhonePurchase or sets `products.used_phone_purchase_id`. The tenant identifier registry only coordinates duplicate identifiers and preserves source ownership; it does not merge the two receipt workflows.

### Test plan for implementation phases

| Area | Cases |
| --- | --- |
| Migrations | Run fresh MySQL and SQLite test migrations; verify composite same-shop FKs, unique constraints, JSON fields, and the supported MySQL CHECK behavior. Preflight reports linked Used Phone/Product IMEI mirrors correctly and aborts on real duplicates. |
| Analysis validation | JPG/JPEG/PNG/WEBP accepted; invalid MIME, oversized file, empty images, and over-limit count rejected; temporary files cleaned after success, invalid response, timeout, and exception. |
| Gemini contract | Mock valid structured output, null/missing fields, uncertain values, malformed JSON, schema/type violations, unreadable image, 429/quota, bad key, timeout, and provider 5xx. No real quota in automated tests. |
| Analyze safety | Auth/permission required, tenant context applied, rate/daily limits per shop, AI call does not insert Product/family/variant/receipt/line/unit/movement/balance, provider details/key never leak. |
| Tenant isolation | Shop A cannot analyze/confirm/read Shop B analysis, Product, receipt, unit, movement, or identifiers. Composite FKs reject cross-shop parent IDs. Same identifier is allowed in another tenant. |
| Confirm validation | Manual corrections persisted only after confirm; negative price/cost, invalid date, malformed specs, non-positive quantity, serialized count mismatch, serialized unit without identifier, or identifiers duplicated within one request are rejected. |
| Duplicate handling | Duplicate IMEI/serial against another new unit, active/legacy Product, or UsedPhonePurchase conflicts within the same shop. Similar family/model returns a warning/candidate and never auto-merges. Same IMEI in another shop succeeds. |
| Transaction/rollback | Inject failure at family, Product, receipt, line, unit, identifier, movement, balance, and analysis-consume steps; assert no partial state. Concurrent receipt tests prove one IMEI winner and correct locked quantity balance. |
| Idempotency and cost | Same idempotency key+payload returns one receipt; same key+different payload conflicts. Two receipts of the same variant with different unit costs retain both costs and do not alter `products.price`. |
| Lifecycle | Receipt creates positive movement and balance; allowed receipt void appends a reversal; consumed receipt void is rejected; adjustments require reason. Future bill tests cover quantity decrement, exact serialized unit sale, insufficient stock rollback, void reversal, and no change to bill/payment amounts. |
| Compatibility | Existing Product CRUD, billing calculations and finalization, payment flows, and Used Phone purchase/mark-sold/void-release feature tests continue passing without AI credentials. |

No application implementation, migration, database write, or test execution was performed in Phase 2. This design is ready for review; Phase 3 implementation should begin only after approval.

## Phase 3 notes (implemented 2026-12-28)

**Added:** `POST /api/v1/ai-stock/analyze`, `AiStockController`, `AiStockAnalysisService`, `Services/Ai/` (provider interface and Gemini client), and the `ai_stock_analyses` table.

**Differences from the Phase 2 design:**

- Validation errors return `400` / `VAL_6001`, the existing API convention, not `422`.
- Error codes: `AI_4290` per-minute limit, `AI_4291` daily shop limit, `AI_5031` not configured or provider failure.
- `description` is capped at 500 characters. Over-long values are returned as null, never cut.
- IMEI, serial and barcode fields are always listed for verification.

**Defaults:** model `gemini-3.5-flash-lite`, 4 images of up to 3 MB each, 5 requests per minute per user, 50 per shop per day (failed provider calls count), 60-minute analysis expiry. All are environment settings; see `backend-laravel/.env.example`.

**Before using a real key:**

- The request format (`inline_data`, `responseMimeType`, `responseJsonSchema`) was confirmed against the real API on 2027-01-02 with `gemini-3.5-flash-lite` and a generated test label. Real box photos are still to be tried.
- On the free tier Google uses submitted content to improve its products. Use a paid key if that is not acceptable.
- Set PHP `upload_max_filesize` to at least 3M and `post_max_size` to at least 13M.
- Run `php artisan migrate` to create `ai_stock_analyses`.

## Phase 4 notes (implemented 2026-12-28)

**Added:** `/products/ai-entry` (`frontend/src/app/features/products/ai-stock-entry/`) and an "AI Stock Entry" button on Products.

- Shown only where `environment.aiStockEntry` is true: the `laravel` and `capacitor*` configurations. The default and `production` configurations hide it, because the Java API has no endpoint.
- Up to 4 photos by camera or file picker. Photos over 3 MB are shrunk to JPEG in the browser.
- Unsure values are marked until edited. A second analysis does not overwrite edited fields.
- Serialized items take one row (IMEI 1, IMEI 2, serial) per unit; the row count is the quantity.
- Saving was added in Phase 5. Phase 4 shipped with it disabled, as it needed `POST /stock-receipts` from Phase 5, which must add the request payload, unit validation and duplicate warnings. Send `analysisId` from the draft then.
- Camera uses the file input's `capture` attribute. The Capacitor Camera plugin remains Phase 6.

## Phase 5 notes (implemented 2026-12-28)

**Behaviour to know**

- A product is stock-tracked only after its first receipt. From then on it cannot be sold beyond what was received, so **receive existing shelf stock first** (or all of it at once).
- Stock is reduced at bill finalization and restored on void. Drafts reserve nothing. Lines typed as free text reduce nothing.
- A line with an edited price sends `stockProductId`, so it still reduces stock and keeps the edited price.
- Serialized lines need the unit chosen on the bill screen (`inventoryUnitId`), quantity 1. The unit's IMEI is printed; serial-only units add `(S/N …)` to the description.
- IMEIs on new units must be 15 digits with a valid check digit.
- A receipt can be voided only while nothing from it has been sold. This frees its IMEIs for re-entry.

**Differences from the Phase 2 design**

- `inventory_identifiers` holds only received units. Live product IMEIs and in-stock used phones are checked in code under a shop row lock, with no backfill. A permanent cross-source registry would have blocked the existing rule that a sold phone can be bought back.
- `ai_stock_analyses.stock_receipt_id` replaces the `stock_receipt_analyses` join table.
- Product families are reused when brand and model match exactly. Products and variants are never merged automatically.
- Insufficient stock and duplicate IMEI return `409` / `RES_4002`; other rule failures return `400`.

**Not built**

- FIFO cost allocation and cost/profit reports.

## Stock corrections and customer returns (implemented 2026-12-30)

- **Products → Stock & history:** damage, loss, count correction, and the movement history. Every change needs a reason and applies once per `idempotencyKey`.
- Serialized items: damage or loss removes a chosen unit; a correction puts a damaged or lost unit back. New units still come in only through receipts.
- **Bills → Customer return:** up to the quantity still with the customer, as resellable or damaged. A damaged return records `RETURN` then `DAMAGE`.
- A return **moves stock only**. The bill, its totals and payments are unchanged; there is no refund function.
- Voiding a bill after a return restores only what was not already returned. Stock can never go below zero.
- Lines that did not reduce stock (untracked, used phones, free text) cannot be returned here.

## Receipts, opening stock and low-stock alerts (implemented 2027-01-02)

- **Products → Receipts:** newest first, with lines and cost, and **Cancel receipt** (same rules as the void API).
- **Products → Opening stock:** shelf counts for many untracked products in one receipt (supplier "Opening stock"), up to 50 per save. Quantity-tracked only; IMEI items go through AI Stock Entry. A blank cost is stored as 0.
- **Low stock:** a product is low at or below its alert level, set in **Stock & history**, else `LOW_STOCK_DEFAULT` (5). Shown on the dashboard and as "(low)" in the Products stock column.

