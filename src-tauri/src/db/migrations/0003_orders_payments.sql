-- 0003: orders, order_items, and payments.
-- Money is stored in integer cents, weight in integer grams, timestamps in ISO-8601 UTC.

CREATE TABLE orders (
    id          INTEGER PRIMARY KEY,
    folio       TEXT    NOT NULL COLLATE NOCASE UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    status      TEXT    NOT NULL DEFAULT 'received'
                        CHECK (status IN ('received', 'in_progress', 'ready', 'delivered')),
    total_cents INTEGER NOT NULL CHECK (total_cents > 0),
    due_at      TEXT,
    notes       TEXT    NOT NULL DEFAULT '',
    created_by  INTEGER NOT NULL REFERENCES users(id),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX orders_customer_id_idx ON orders (customer_id);
CREATE INDEX orders_status_created_idx ON orders (status, created_at DESC);

CREATE TABLE order_items (
    id                INTEGER PRIMARY KEY,
    order_id          INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    service_id        INTEGER NOT NULL REFERENCES services(id),
    service_name      TEXT    NOT NULL,
    pricing_type      TEXT    NOT NULL CHECK (pricing_type IN ('kg', 'piece')),
    quantity_or_grams INTEGER NOT NULL CHECK (quantity_or_grams > 0),
    unit_price_cents  INTEGER NOT NULL CHECK (unit_price_cents > 0),
    subtotal_cents    INTEGER NOT NULL CHECK (subtotal_cents > 0)
);

CREATE INDEX order_items_order_id_idx ON order_items (order_id);

CREATE TABLE payments (
    id           INTEGER PRIMARY KEY,
    order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    method       TEXT    NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    created_by   INTEGER NOT NULL REFERENCES users(id),
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX payments_order_id_idx ON payments (order_id);
