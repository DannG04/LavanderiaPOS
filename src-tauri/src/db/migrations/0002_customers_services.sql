-- 0002: customers and services catalogs.
-- Money is stored in integer cents; timestamps are ISO-8601 UTC.

CREATE TABLE customers (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    phone       TEXT    NOT NULL DEFAULT '',
    notes       TEXT    NOT NULL DEFAULT '',
    active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX customers_name_idx ON customers (name COLLATE NOCASE);
CREATE INDEX customers_phone_idx ON customers (phone);

CREATE TABLE services (
    id           INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL,
    pricing_type TEXT    NOT NULL CHECK (pricing_type IN ('kg', 'piece')),
    price_cents  INTEGER NOT NULL CHECK (price_cents > 0),
    active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX services_name_active_unique
    ON services (name COLLATE NOCASE)
    WHERE active = 1;
