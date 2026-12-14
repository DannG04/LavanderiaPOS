-- 0006: cash register sessions, movements, and daily closings.
-- Money is stored in integer cents, timestamps in ISO-8601 UTC.

CREATE TABLE cash_closings (
    id                   INTEGER PRIMARY KEY,
    period_start_at      TEXT    NOT NULL,
    opening_cents        INTEGER NOT NULL CHECK (opening_cents >= 0),
    cash_sales_cents     INTEGER NOT NULL CHECK (cash_sales_cents >= 0),
    card_sales_cents     INTEGER NOT NULL CHECK (card_sales_cents >= 0),
    transfer_sales_cents INTEGER NOT NULL CHECK (transfer_sales_cents >= 0),
    cash_in_cents        INTEGER NOT NULL CHECK (cash_in_cents >= 0),
    cash_out_cents       INTEGER NOT NULL CHECK (cash_out_cents >= 0),
    expected_cents       INTEGER NOT NULL,
    counted_cents        INTEGER NOT NULL CHECK (counted_cents >= 0),
    difference_cents     INTEGER NOT NULL,
    drawer_open_count    INTEGER NOT NULL DEFAULT 0 CHECK (drawer_open_count >= 0),
    notes                TEXT    NOT NULL DEFAULT '',
    opened_by            INTEGER NOT NULL REFERENCES users(id),
    closed_by            INTEGER NOT NULL REFERENCES users(id),
    closed_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX cash_closings_closed_at_idx ON cash_closings (closed_at DESC, id DESC);

CREATE TABLE cash_movements (
    id            INTEGER PRIMARY KEY,
    type          TEXT    NOT NULL CHECK (type IN ('opening', 'in', 'out', 'drawer_open')),
    amount_cents  INTEGER NOT NULL CHECK (amount_cents >= 0),
    reason        TEXT    NOT NULL DEFAULT '',
    closing_id    INTEGER REFERENCES cash_closings(id),
    created_by    INTEGER NOT NULL REFERENCES users(id),
    authorized_by INTEGER REFERENCES users(id),
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX cash_movements_open_idx ON cash_movements (closing_id, created_at, id);
CREATE INDEX cash_movements_created_at_idx ON cash_movements (created_at DESC, id DESC);

-- Guarantee at most one unclosed shift opening exists at any time.
CREATE UNIQUE INDEX cash_movements_single_open_shift_idx
    ON cash_movements (type)
    WHERE type = 'opening' AND closing_id IS NULL;

ALTER TABLE payments ADD COLUMN closing_id INTEGER REFERENCES cash_closings(id);
CREATE INDEX payments_closing_id_idx ON payments (closing_id);
