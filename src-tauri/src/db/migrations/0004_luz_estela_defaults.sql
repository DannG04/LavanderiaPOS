-- 0004: Lavandería "Luz Estela" default business settings for tickets.
-- Preserves any custom values already saved by the administrator.

UPDATE settings
SET value = 'Lavandería "Luz Estela"',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE key = 'business_name' AND value = 'Lavandería';

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('business_phone', '951 248-75-99'),
    ('ticket_footer', 'Recolección y entregas a domicilio · Gracias por su preferencia');
