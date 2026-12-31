import { put, get, head, list, del } from '@vercel/blob';
import { mkdir, writeFile, readFile, stat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

const SCHEMA_SQL = `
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
`;

const CHECK_RATE_LIMIT_SQL = `
INSERT INTO delivery_rate_limits (bucket_key, hits, reset_at)
VALUES ($1, 1, NOW() + ($2::integer * INTERVAL '1 second'))
ON CONFLICT (bucket_key) DO UPDATE
SET hits = CASE
      WHEN delivery_rate_limits.reset_at <= NOW() THEN 1
      ELSE delivery_rate_limits.hits + 1
    END,
    reset_at = CASE
      WHEN delivery_rate_limits.reset_at <= NOW() THEN NOW() + ($2::integer * INTERVAL '1 second')
      ELSE delivery_rate_limits.reset_at
    END
RETURNING hits
`;

const INSERT_LOG_SQL = `
INSERT INTO activity_logs (
  "timestamp", event, status, mode, session_id, recipient_domain, expires_at, removed, examined
)
VALUES (
  $1::timestamptz, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''), NULLIF($7, '')::timestamptz, $8::integer, $9::integer
)
ON CONFLICT ("timestamp", event, COALESCE(session_id, '')) DO NOTHING
`;

function hasN8nSecret(env) {
  return typeof env.N8N_WEBHOOK_SECRET === 'string' && env.N8N_WEBHOOK_SECRET.length >= 32;
}

function isAllowedN8nUrl(raw, allowLocalHttp) {
  try {
    const u = new URL(raw);
    return (
      (u.protocol === 'https:' || (allowLocalHttp && u.protocol === 'http:')) &&
      !u.search &&
      !u.hash &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}

async function postN8nWebhook(url, secret, body, { idempotencyKey, headers = {}, timeoutMs = 15000 } = {}) {
  const reqHeaders = {
    'X-Badbooth-Secret': secret,
    ...headers,
  };
  if (idempotencyKey) reqHeaders['Idempotency-Key'] = idempotencyKey;
  return fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: reqHeaders,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

async function sendViaN8n(
  env,
  { to, url, expiresAt, mode = 'camera', sessionId = '', idempotencyKey, artwork, filename },
) {
  const timeoutMs = Number(env.N8N_EMAIL_TIMEOUT_MS) > 0 ? Number(env.N8N_EMAIL_TIMEOUT_MS) : 15000;
  const expiresIso = new Date(expiresAt).toISOString();
  let body;
  let headers = {};

  if (artwork && artwork.length > 0) {
    const form = new FormData();
    form.append('to', to);
    form.append('gallery_url', url);
    form.append('expires_at', expiresIso);
    form.append('expires_at_ms', String(expiresAt));
    form.append('mode', mode);
    form.append('session_id', sessionId);
    form.append('idempotency_key', idempotencyKey || '');
    form.append(
      'artwork',
      new Blob([artwork], { type: 'image/png' }),
      filename || `badbooth-${sessionId.slice(0, 8) || 'strip'}.png`,
    );
    body = form;
  } else {
    headers = { 'Content-Type': 'application/json' };
    body = JSON.stringify({
      to,
      gallery_url: url,
      expires_at: expiresIso,
      expires_at_ms: expiresAt,
      mode,
      session_id: sessionId,
      idempotency_key: idempotencyKey,
    });
  }

  const response = await postN8nWebhook(env.N8N_EMAIL_WEBHOOK_URL, env.N8N_WEBHOOK_SECRET, body, {
    idempotencyKey,
    headers,
    timeoutMs,
  });
  if (!response.ok) {
    throw Error(`Email workflow rejected the request (${response.status})`);
  }
  const raw = await response.json();
  const data = Array.isArray(raw) && raw.length === 1 ? raw[0] : raw;
  if (data?.status !== 'sent' && data?.accepted !== true) {
    throw Error('Email workflow did not confirm delivery');
  }
}

async function sendViaResend(env, { to, url, expiresAt, idempotencyKey, artwork, filename }) {
  const expiresIso = new Date(expiresAt).toISOString();
  const payload = {
    from: env.RESEND_FROM,
    to: [to],
    subject: 'Your badbooth. photostrip is ready',
    text: `Your private badbooth. artwork is ready:\n\n${url}\n\nThis link expires at ${expiresIso}. Anyone with the link can view it. Download a copy before it expires. Only the finished artwork was uploaded. Storage deletion runs after expiry on the configured cleanup schedule.`,
    html: `<div style="margin:0;padding:32px 16px;background:#F7F6F2;font-family:Arial,Helvetica,sans-serif;color:#171717;"><div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #DDDBD5;"><div style="background:#171717;padding:32px 24px;text-align:center;"><h1 style="color:#F7F6F2;font-size:32px;font-weight:900;margin:0;letter-spacing:-1.5px;">badbooth<span style="color:#D9FF70;">.</span></h1><p style="color:#DDDBD5;font-size:10px;letter-spacing:2px;text-transform:uppercase;margin:10px 0 0;">A LITTLE BAD. ALL YOU.</p></div><div style="padding:32px 28px;text-align:center;"><p style="font-size:10px;letter-spacing:1.8px;text-transform:uppercase;color:#77746E;margin:0 0 10px;">PRIVATE GALLERY / 24-HOUR ACCESS</p><h2 style="font-size:26px;line-height:1.2;margin:0 0 14px;color:#171717;letter-spacing:-0.8px;">Four photos. One iconic strip.</h2><p style="font-size:14px;color:#524f49;line-height:1.7;margin:0 0 24px;">Your finished 720 &times; 2400 PNG photostrip is ready. Open the private gallery link below to view and download your PNG before it expires.</p><a href="${url}" style="display:inline-block;background:#D9FF70;color:#171717;padding:14px 26px;border-radius:999px;text-decoration:none;font-size:13px;font-weight:bold;">Open Private Artwork</a><p style="font-size:11px;color:#77746E;line-height:1.7;margin:24px 0 0;">Expires: ${expiresIso}.<br/>Anyone with this link can view it. Save a copy before expiry.</p></div></div></div>`,
    ...(artwork && artwork.length > 0
      ? {
          attachments: [
            {
              filename: filename || 'badbooth-strip.png',
              content: Buffer.from(artwork).toString('base64'),
            },
          ],
        }
      : {}),
  };

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Email provider rejected the request');
  const data = await response.json();
  if (!data?.id) throw Error('Email provider did not accept the request');
}

export function createPostgresLogStore(env, customPool) {
  const connectionString = env.DATABASE_URL_POOLED || env.DATABASE_URL || env.POSTGRES_URL || '';
  const localMode = env.DELIVERY_LOCAL_MODE === 'true' && !env.VERCEL;
  const hasPgConfig = !!(connectionString || (localMode && env.PGDATABASE));
  if (!customPool && !hasPgConfig) return null;

  const databaseName = (() => {
    if (env.PGDATABASE) return env.PGDATABASE;
    if (connectionString) {
      try {
        return new URL(connectionString).pathname.replace(/^\//, '') || 'badbooth';
      } catch {
        return 'badbooth';
      }
    }
    return 'badbooth';
  })();

  const pool =
    customPool ||
    new Pool(
      connectionString
        ? {
            connectionString,
            max: 5,
            connectionTimeoutMillis: 8000,
            idleTimeoutMillis: 10000,
          }
        : {
            host: env.PGHOST || '127.0.0.1',
            port: Number(env.PGPORT) || 5432,
            database: env.PGDATABASE,
            user: env.PGUSER || 'apple',
            password: env.PGPASSWORD || undefined,
            max: 5,
            connectionTimeoutMillis: 8000,
            idleTimeoutMillis: 10000,
          },
    );

  let schemaPromise = null;
  const ensureSchema = () => {
    if (!schemaPromise) {
      schemaPromise = pool.query(SCHEMA_SQL).catch((error) => {
        schemaPromise = null;
        throw error;
      });
    }
    return schemaPromise;
  };

  return {
    async insert(entry) {
      await ensureSchema();
      const rawMode = typeof entry.mode === 'string' && entry.mode.trim() ? entry.mode.trim() : 'local';
      const normalizedMode = rawMode.startsWith('badbooth:') ? rawMode : `badbooth:${rawMode}`;
      const params = [
        entry.timestamp || new Date().toISOString(),
        entry.event,
        entry.status,
        normalizedMode,
        entry.sessionId ?? entry.session_id ?? '',
        entry.recipientDomain ?? entry.recipient_domain ?? '',
        entry.expiresAt ?? entry.expires_at ?? '',
        typeof entry.removed === 'number' ? entry.removed : null,
        typeof entry.examined === 'number' ? entry.examined : null,
      ];
      await pool.query(INSERT_LOG_SQL, params);
    },
    async list({ event = null, limit = 100 } = {}) {
      await ensureSchema();
      const rowsSql = event
        ? `SELECT id::text AS id, "timestamp", event, status, mode, session_id, recipient_domain, expires_at, removed, examined
           FROM activity_logs WHERE event = $1 ORDER BY "timestamp" DESC, id DESC LIMIT $2`
        : `SELECT id::text AS id, "timestamp", event, status, mode, session_id, recipient_domain, expires_at, removed, examined
           FROM activity_logs ORDER BY "timestamp" DESC, id DESC LIMIT $1`;
      const rowsParams = event ? [event, limit] : [limit];
      const [rowsResult, countsResult] = await Promise.all([
        pool.query(rowsSql, rowsParams),
        pool.query('SELECT event, COUNT(*)::int AS count FROM activity_logs GROUP BY event'),
      ]);
      const counts = {
        session_created: 0,
        email_sent: 0,
        email_failed: 0,
        cleanup_completed: 0,
      };
      let total = 0;
      for (const row of countsResult.rows) {
        const count = Number(row.count) || 0;
        counts[row.event] = count;
        total += count;
      }
      return {
        database: databaseName,
        table: 'public.activity_logs',
        total,
        counts,
        rows: rowsResult.rows.map((r) => ({
          id: String(r.id),
          timestamp: r.timestamp instanceof Date ? r.timestamp.toISOString() : String(r.timestamp),
          event: r.event,
          status: r.status,
          mode: r.mode || '',
          session_id: r.session_id || '',
          recipient_domain: r.recipient_domain || '',
          expires_at:
            r.expires_at instanceof Date
              ? r.expires_at.toISOString()
              : r.expires_at
                ? String(r.expires_at)
                : '',
          removed: r.removed ?? null,
          examined: r.examined ?? null,
        })),
      };
    },
    async checkRateLimit(key, max, seconds) {
      await ensureSchema();
      const windowSeconds = Math.max(1, Math.trunc(Number(seconds) || 60));
      const result = await pool.query(CHECK_RATE_LIMIT_SQL, [
        `badbooth-delivery:${key}`,
        windowSeconds,
      ]);
      const hits = Number(result.rows[0]?.hits);
      if (!Number.isInteger(hits) || hits < 1) {
        throw Error('Invalid Postgres rate limit response');
      }
      return hits <= max;
    },
    async pruneRateLimits() {
      await ensureSchema();
      await pool.query('DELETE FROM delivery_rate_limits WHERE reset_at <= NOW()');
    },
  };
}

export function localStore(rootDir) {
  const base = path.resolve(rootDir);
  const resolveSessionPath = (pathname) => {
    if (!/^sessions\/\d{13}\/[0-9a-f]{32}\.png$/.test(pathname)) {
      throw Error('Invalid session storage path');
    }
    const target = path.resolve(base, pathname);
    if (!target.startsWith(base + path.sep)) {
      throw Error('Invalid storage target');
    }
    return target;
  };
  return {
    async put(pathname, data) {
      const target = resolveSessionPath(pathname);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    },
    async read(pathname) {
      try {
        return await readFile(resolveSessionPath(pathname));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async exists(pathname) {
      try {
        await stat(resolveSessionPath(pathname));
        return true;
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    },
    async list() {
      const sessionsDir = path.join(base, 'sessions');
      const blobs = [];
      let dirs = [];
      try {
        dirs = await readdir(sessionsDir, { withFileTypes: true });
      } catch (error) {
        if (error.code === 'ENOENT') return { blobs: [], hasMore: false };
        throw error;
      }
      for (const dir of dirs) {
        if (!dir.isDirectory()) continue;
        const files = await readdir(path.join(sessionsDir, dir.name), { withFileTypes: true });
        for (const f of files) {
          if (f.isFile()) blobs.push({ pathname: `sessions/${dir.name}/${f.name}` });
        }
      }
      return { blobs, hasMore: false };
    },
    async remove(pathname) {
      try {
        await unlink(resolveSessionPath(pathname));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    },
  };
}

export function localRateLimiter() {
  const buckets = new Map();
  return async (key, max, seconds) => {
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + seconds * 1000 });
      return true;
    }
    entry.count++;
    return entry.count <= max;
  };
}

export function adapters(env, { pgPool } = {}) {
  const localMode = env.DELIVERY_LOCAL_MODE === 'true' && !env.VERCEL;
  const blobAuth = env.BLOB_READ_WRITE_TOKEN
    ? { token: env.BLOB_READ_WRITE_TOKEN }
    : env.BLOB_STORE_ID
      ? {
          storeId: env.BLOB_STORE_ID,
          ...(env.VERCEL_OIDC_TOKEN ? { oidcToken: env.VERCEL_OIDC_TOKEN } : {}),
        }
      : {};

  const store = localMode
    ? localStore(env.DELIVERY_LOCAL_DIR || path.resolve(process.cwd(), '.local-delivery'))
    : {
        put: (p, data) =>
          put(p, data, {
            access: 'private',
            ...blobAuth,
            contentType: 'image/png',
            addRandomSuffix: false,
            allowOverwrite: false,
            cacheControlMaxAge: 60,
          }),
        async read(p) {
          const response = await get(p, {
            access: 'private',
            ...blobAuth,
            useCache: false,
          });
          if (!response || response.statusCode !== 200 || !response.stream) return null;
          return Buffer.from(await new Response(response.stream).arrayBuffer());
        },
        async exists(p) {
          try {
            await head(p, { ...blobAuth });
            return true;
          } catch (error) {
            if (error.status === 404 || error.name === 'BlobNotFoundError') return false;
            throw error;
          }
        },
        list: (options) => list({ ...options, ...blobAuth }),
        remove: (p) => del(p, { ...blobAuth }),
      };

  const redisUrl = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  const pgLogs = createPostgresLogStore(env, pgPool);
  const limit = localMode
    ? localRateLimiter()
    : redisUrl && redisToken
      ? async (key, max, seconds) => {
          // Atomic increment + expiry shared across Vercel Functions. Fail closed on outage.
          const script =
            "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n";
          const response = await fetch(redisUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${redisToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(['EVAL', script, 1, `badbooth-delivery:${key}`, seconds]),
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw Error(`Rate limit service unavailable (${response.status})`);
          const data = await response.json();
          if (data.error || !Number.isInteger(data.result)) {
            throw Error(`Invalid rate limit response (${data.error || 'bad_result'})`);
          }
          return data.result <= max;
        }
      : pgLogs
        ? (key, max, seconds) => pgLogs.checkRateLimit(key, max, seconds)
        : async () => {
            throw Error('Rate limit store is not configured');
          };

  return {
    store,
    limit,
    async sendEmail(message) {
      if (isAllowedN8nUrl(env.N8N_EMAIL_WEBHOOK_URL, localMode) && hasN8nSecret(env)) {
        return sendViaN8n(env, message);
      }
      if (env.RESEND_API_KEY && env.RESEND_FROM) {
        return sendViaResend(env, message);
      }
      throw Error('Email delivery provider is not configured');
    },
    async logEvent(entry) {
      if (pgLogs) {
        try {
          await pgLogs.insert(entry);
          if (entry?.event === 'cleanup_completed') {
            await pgLogs.pruneRateLimits();
          }
        } catch {
          /* SQL telemetry must not block delivery. */
        }
      }
      if (!isAllowedN8nUrl(env.N8N_LOG_WEBHOOK_URL, localMode) || !hasN8nSecret(env)) return;
      try {
        await postN8nWebhook(env.N8N_LOG_WEBHOOK_URL, env.N8N_WEBHOOK_SECRET, JSON.stringify(entry), {
          headers: { 'Content-Type': 'application/json' },
          timeoutMs: 2500,
        });
      } catch {
        /* Optional telemetry must not block delivery. */
      }
    },
    ...(pgLogs ? { readLogs: (query) => pgLogs.list(query) } : {}),
  };
}
