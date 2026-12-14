-- 0005: ready_at timestamp on orders, order_storage inventory table, and unclaimed threshold setting.

ALTER TABLE orders ADD COLUMN ready_at TEXT;

UPDATE orders
SET ready_at = updated_at
WHERE status = 'ready' AND ready_at IS NULL;

CREATE TABLE order_storage (
    order_id        INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    location        TEXT    NOT NULL DEFAULT '',
    contact_notes   TEXT    NOT NULL DEFAULT '',
    disposition     TEXT    NOT NULL DEFAULT 'stored'
                            CHECK (disposition IN ('stored', 'donated', 'liquidated', 'discarded')),
    disposed_reason TEXT    NOT NULL DEFAULT '',
    disposed_by     INTEGER REFERENCES users(id),
    disposed_at     TEXT,
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX order_storage_disposition_idx ON order_storage (disposition, updated_at DESC);

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('unclaimed_days_threshold', '30');
