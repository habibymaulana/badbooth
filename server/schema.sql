-- Local PostgreSQL schema and initial log migration for badbooth.
CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  "timestamp" TIMESTAMPTZ NOT NULL,
  event TEXT NOT NULL,
  status TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT '',
  session_id TEXT,
  recipient_domain TEXT,
  expires_at TIMESTAMPTZ,
  removed INTEGER,
  examined INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS activity_logs_dedup_idx
  ON activity_logs ("timestamp", event, COALESCE(session_id, ''));

CREATE INDEX IF NOT EXISTS activity_logs_timestamp_idx
  ON activity_logs ("timestamp" DESC);

CREATE TABLE IF NOT EXISTS delivery_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS delivery_rate_limits_reset_idx
  ON delivery_rate_limits (reset_at);

INSERT INTO activity_logs (
  "timestamp", event, status, mode, session_id, recipient_domain, expires_at, removed, examined
)
VALUES
  ('2026-11-26T04:14:53.136Z'::timestamptz, 'session_created', 'created', 'badbooth:camera', '398019298b1283634f85d5118d97e9e7', NULL, '2026-11-27T04:14:53.136Z'::timestamptz, NULL, NULL),
  ('2026-11-26T04:15:14.392Z'::timestamptz, 'email_sent', 'sent', 'badbooth:camera', '398019298b1283634f85d5118d97e9e7', 'gmail.com', '2026-11-27T04:14:53.136Z'::timestamptz, NULL, NULL),
  ('2026-12-10T04:18:05.546Z'::timestamptz, 'session_created', 'created', 'badbooth:camera', '77e7043fd179d2def75bb640ba863179', NULL, '2026-12-11T04:18:05.546Z'::timestamptz, NULL, NULL),
  ('2026-12-10T04:18:25.158Z'::timestamptz, 'email_sent', 'sent', 'badbooth:camera', '77e7043fd179d2def75bb640ba863179', 'gmail.com', '2026-12-11T04:18:05.546Z'::timestamptz, NULL, NULL),
  ('2026-12-10T04:18:43.828Z'::timestamptz, 'email_sent', 'sent', 'badbooth:camera', '77e7043fd179d2def75bb640ba863179', 'gmail.com', '2026-12-11T04:18:05.546Z'::timestamptz, NULL, NULL)
ON CONFLICT DO NOTHING;
