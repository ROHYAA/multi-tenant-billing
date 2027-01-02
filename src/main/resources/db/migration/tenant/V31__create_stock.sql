-- Stock tracking. A product is tracked only once it has a product_stock row (its first receipt).
CREATE TABLE product_stock (
    id            BIGSERIAL     PRIMARY KEY,
    product_id    BIGINT        NOT NULL UNIQUE REFERENCES products(id),
    tracking_mode VARCHAR(12)   NOT NULL,
    quantity      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    brand         VARCHAR(100),
    model         VARCHAR(150),
    ram           VARCHAR(30),
    storage       VARCHAR(30),
    colour        VARCHAR(50),
    variant_label VARCHAR(100),
    barcode       VARCHAR(50)
);

CREATE TABLE stock_receipts (
    id                      BIGSERIAL    PRIMARY KEY,
    supplier_name           VARCHAR(255),
    supplier_invoice_number VARCHAR(100),
    purchase_date           DATE         NOT NULL,
    idempotency_key         VARCHAR(36)  NOT NULL UNIQUE,
    request_hash            VARCHAR(64)  NOT NULL,
    created_by              BIGINT,
    created_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE stock_receipt_lines (
    id         BIGSERIAL     PRIMARY KEY,
    receipt_id BIGINT        NOT NULL REFERENCES stock_receipts(id),
    product_id BIGINT        NOT NULL REFERENCES products(id),
    quantity   NUMERIC(12,2) NOT NULL,
    unit_cost  NUMERIC(12,2) NOT NULL
);

CREATE TABLE stock_units (
    id              BIGSERIAL    PRIMARY KEY,
    product_id      BIGINT       NOT NULL REFERENCES products(id),
    receipt_line_id BIGINT       NOT NULL REFERENCES stock_receipt_lines(id),
    status          VARCHAR(12)  NOT NULL,
    imei1           VARCHAR(15),
    imei2           VARCHAR(15),
    serial_number   VARCHAR(100)
);
CREATE INDEX idx_stock_units_product ON stock_units(product_id, status);

-- One row per IMEI or serial, so the same number can never be received twice.
CREATE TABLE stock_identifiers (
    id              BIGSERIAL    PRIMARY KEY,
    unit_id         BIGINT       NOT NULL REFERENCES stock_units(id),
    identifier_type VARCHAR(6)   NOT NULL,
    identifier      VARCHAR(100) NOT NULL,
    UNIQUE (identifier_type, identifier)
);

-- Append-only ledger.
CREATE TABLE stock_movements (
    id             BIGSERIAL     PRIMARY KEY,
    product_id     BIGINT        NOT NULL REFERENCES products(id),
    movement_type  VARCHAR(16)   NOT NULL,
    quantity_delta NUMERIC(12,2) NOT NULL,
    unit_id        BIGINT        REFERENCES stock_units(id),
    bill_id        BIGINT,
    bill_item_id   BIGINT,
    reversal_of_id BIGINT        UNIQUE REFERENCES stock_movements(id),
    created_by     BIGINT,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_stock_movements_product ON stock_movements(product_id, id);
CREATE INDEX idx_stock_movements_bill ON stock_movements(bill_id);

ALTER TABLE bill_items ADD COLUMN stock_unit_id BIGINT REFERENCES stock_units(id);
