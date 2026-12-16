import { mkdir, writeFile, readFile, stat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';

function hasN8nSecret(env) {
  return typeof env.N8N_WEBHOOK_SECRET === 'string' && env.N8N_WEBHOOK_SECRET.length >= 32;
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

export function adapters(env) {
  const store = localStore(env.DELIVERY_LOCAL_DIR || path.resolve(process.cwd(), '.local-delivery'));
  const limit = localRateLimiter();
  return {
    store,
    limit,
    async sendEmail(message) {
      if (env.N8N_EMAIL_WEBHOOK_URL && hasN8nSecret(env)) {
        return sendViaN8n(env, message);
      }
      throw Error('Email delivery provider is not configured');
    },
    async logEvent(entry) {
      if (!env.N8N_LOG_WEBHOOK_URL || !hasN8nSecret(env)) return;
      try {
        await postN8nWebhook(env.N8N_LOG_WEBHOOK_URL, env.N8N_WEBHOOK_SECRET, JSON.stringify(entry), {
          headers: { 'Content-Type': 'application/json' },
          timeoutMs: 2500,
        });
      } catch {
        /* Optional telemetry must not block delivery. */
      }
    },
  };
}
