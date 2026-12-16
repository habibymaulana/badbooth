import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { deflateSync } from 'node:zlib';
import QRCode from 'qrcode';
import {
  configuration,
  createDeliveryService,
  verifyCapability,
  validatePNG,
  TTL,
  MAX_PNG,
} from '../server/delivery-core.js';
import { createHandler } from '../server/delivery-handler.js';
import { adapters } from '../server/delivery-adapters.js';
import { pngFile, shareFile } from '../src/delivery.js';

function makeChunk(type, payload) {
  const buf = Buffer.alloc(12 + payload.length);
  buf.writeUInt32BE(payload.length, 0);
  buf.write(type, 4, 4, 'ascii');
  payload.copy(buf, 8);
  let c = 0xffffffff;
  for (const b of buf.subarray(4, 8 + payload.length)) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  buf.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + payload.length);
  return buf;
}

function makeTestPNG(width = 4, height = 4) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const p = y * (width * 4 + 1) + 1 + x * 4;
      raw[p] = 217;
      raw[p + 1] = 255;
      raw[p + 2] = 112;
      raw[p + 3] = 255;
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0))]);
}

const png = makeTestPNG(4, 4);
const env = {
  DELIVERY_ENABLED: 'true',
  DELIVERY_LOCAL_MODE: 'true',
  DELIVERY_EMAIL_ENABLED: 'true',
  DELIVERY_ORIGIN: 'http://127.0.0.1:5173',
  DELIVERY_SIGNING_SECRET: 'a'.repeat(64),
  CRON_SECRET: 'c'.repeat(32),
  N8N_EMAIL_WEBHOOK_URL: 'http://localhost:5678/webhook/badbooth/send-email',
  N8N_LOG_WEBHOOK_URL: 'http://localhost:5678/webhook/badbooth/activity-log',
  N8N_WEBHOOK_SECRET: 'w'.repeat(32),
};

function setup(overrides = {}) {
  const files = new Map();
  let time = 1800000000000;
  const counts = new Map();
  const logs = [];
  const emails = [];
  const store = {
    async put(p, b) {
      files.set(p, Buffer.from(b));
    },
    async read(p) {
      return files.get(p) || null;
    },
    async exists(p) {
      return files.has(p);
    },
    async list() {
      return { blobs: [...files.keys()].map((pathname) => ({ pathname })), hasMore: false };
    },
    async remove(p) {
      files.delete(p);
    },
  };
  const limit = async (key, max) => {
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    return n <= max;
  };
  let emailError = null;
  const sendEmail = async (message) => {
    if (emailError) throw emailError;
    emails.push(message);
  };
  const logEvent = async (entry) => {
    logs.push(entry);
  };
  const deps = {
    env: { ...env, ...overrides },
    store,
    limit,
    sendEmail,
    logEvent,
    now: () => time,
  };
  return {
    deps,
    service: createDeliveryService(deps),
    files,
    logs,
    emails,
    setTime: (t) => {
      time = t;
    },
    failNextEmail: (err) => {
      emailError = err;
    },
  };
}

const create = (s) =>
  s.service.create(png, { ip: '127.0.0.1', mode: 'camera', consent: 'yes' });
const token = (s) => new URL(s.url).hash.slice('#access='.length);

async function call(handler, action, { method = 'POST', headers = {}, body = Buffer.alloc(0) } = {}) {
  const req = Readable.from([body]);
  req.query = { action };
  req.method = method;
  req.headers = { origin: env.DELIVERY_ORIGIN, ...headers };
  req.socket = { remoteAddress: '127.0.0.1' };
  const response = {
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(payload) {
      this.body = payload;
    },
  };
  await handler(req, response);
  return response;
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('local file sharing', () => {
  it('creates an exact PNG File without uploading', async () => {
    const file = pngFile(`data:image/png;base64,${png.toString('base64')}`, 'badbooth.png');
    assert.equal(file.type, 'image/png');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  });

  it('checks canShare before share and handles cancel or fallback download', async () => {
    const calls = [];
    const file = new File([png], 'badbooth.png', { type: 'image/png' });
    const nav = {
      canShare: (d) => {
        calls.push('check');
        assert.equal(d.files[0], file);
        return true;
      },
      share: async (d) => {
        calls.push('share');
        assert.equal(d.files[0], file);
      },
    };
    let downloads = 0;
    assert.equal(await shareFile(file, nav, () => downloads++), 'shared');
    assert.deepEqual(calls, ['check', 'share']);
    assert.equal(downloads, 0);

    assert.equal(
      await shareFile(
        file,
        {
          canShare: () => true,
          share: async () => {
            throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
          },
        },
        () => downloads++,
      ),
      'cancelled',
    );
    assert.equal(downloads, 0);

    assert.equal(await shareFile(file, {}, () => downloads++), 'downloaded');
    assert.equal(downloads, 1);
  });
});

describe('local private session lifecycle', () => {
  it('fails closed when required local settings are missing', async () => {
    for (const k of [
      'DELIVERY_ENABLED',
      'DELIVERY_LOCAL_MODE',
      'DELIVERY_ORIGIN',
      'DELIVERY_SIGNING_SECRET',
      'CRON_SECRET',
    ]) {
      const s = setup({ [k]: '' });
      assert.equal(configuration(s.deps.env).enabled, false);
      await assert.rejects(() => create(s), (e) => e.status === 503);
      assert.equal(s.files.size, 0);
    }
  });

  it('stores PNG, generates scoped capability tokens, and returns no PII in logs', async () => {
    const s = setup();
    const a = await create(s);
    const b = await create(s);
    assert.notEqual(a.url, b.url);
    assert.match(a.url, /^http:\/\/127\.0\.0\.1:5173\/gallery#access=/);
    const claims = verifyCapability(token(a), 'read', env.DELIVERY_SIGNING_SECRET, s.deps.now());
    assert.equal(claims.expiresAt - claims.createdAt, TTL);
    assert.deepEqual((await s.service.read(token(a))).data, png);

    await s.service.email(a.emailToken, 'Visitor@Example.Test', '127.0.0.1', true);
    assert.equal(s.emails.length, 1);
    assert.equal(s.emails[0].to, 'visitor@example.test');
    assert.equal(s.emails[0].url, a.url);
    assert.deepEqual(s.emails[0].artwork, png);
    assert.match(s.emails[0].filename, /^badbooth-[0-9a-f]{8}\.png$/);
    assert.deepEqual(
      s.logs.map((l) => l.event),
      ['session_created', 'session_created', 'email_sent'],
    );
    assert.equal(JSON.stringify(s.logs).includes('access='), false);
    assert.equal(JSON.stringify(s.logs).includes('visitor@example.test'), false);
  });

  it('rejects tampered tokens, wrong scopes, bad emails, and missing consent', async () => {
    const s = setup();
    const a = await create(s);
    for (const bad of ['guess', `${token(a)}x`, a.emailToken]) {
      await assert.rejects(() => s.service.read(bad), (e) => e.status === 404);
    }
    await assert.rejects(
      () => s.service.email(token(a), 'hello@example.com', '127.0.0.1', true),
      (e) => e.status === 404,
    );
    await assert.rejects(
      () => s.service.email(a.emailToken, 'hello@example.com', '127.0.0.1', false),
      (e) => e.status === 400,
    );
    for (const badEmail of ['x', 'bad\r\nBcc:evil@example.com', 'a@localhost', 'a..b@example.com']) {
      await assert.rejects(
        () => s.service.email(a.emailToken, badEmail, '127.0.0.1', true),
        (e) => e.status === 400,
      );
    }
    assert.equal(s.emails.length, 0);
  });

  it('denies access at exact expiry before cleanup and cleans expired local files', async () => {
    const s = setup();
    const a = await create(s);
    s.setTime(a.expiresAt - 1);
    assert.deepEqual((await s.service.read(token(a))).data, png);
    s.setTime(a.expiresAt);
    await assert.rejects(() => s.service.read(token(a)), (e) => e.status === 410);
    assert.equal(s.files.size, 1);
    assert.equal((await s.service.cleanup()).removed, 1);
    assert.equal(s.files.size, 0);
  });

  it('records email_failed when n8n delivery rejects', async () => {
    const s = setup();
    const a = await create(s);
    s.failNextEmail(new Error('n8n rejected'));
    await assert.rejects(() => s.service.email(a.emailToken, 'a@example.com', '127.0.0.1', true));
    assert.deepEqual(
      s.logs.map((l) => l.event),
      ['session_created', 'email_failed'],
    );
  });

  it('encodes exact returned gallery URL in QRCode segments', async () => {
    const s = setup();
    const a = await create(s);
    const qr = QRCode.create(a.url, { version: 15 });
    const contents = qr.segments
      .map((seg) => (typeof seg.data === 'string' ? seg.data : Buffer.from(seg.data).toString()))
      .join('');
    assert.equal(contents, a.url);
  });
});

describe('PNG validation', () => {
  it('accepts valid PNG and rejects malformed, appended, or CRC-corrupted payloads', () => {
    assert.deepEqual(validatePNG(png), { width: 4, height: 4, data: png });
    for (const bad of [
      Buffer.from('not a png'),
      Buffer.concat([png, Buffer.from('<script>bad</script>')]),
      png.subarray(0, 30),
      Buffer.alloc(MAX_PNG + 1),
    ]) {
      assert.throws(() => validatePNG(bad));
    }
    const corrupted = Buffer.from(png);
    corrupted[corrupted.length - 1] ^= 1;
    assert.throws(() => validatePNG(corrupted));
  });
});

describe('local adapters and HTTP boundary', () => {
  it('stores and cleans files on local filesystem and dispatches multipart FormData to n8n', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'badbooth-local-'));
    try {
      const local = adapters({ ...env, DELIVERY_LOCAL_DIR: dir });
      const p = `sessions/${Date.now() + 60000}/${'a'.repeat(32)}.png`;
      await local.store.put(p, png);
      assert.equal(await local.store.exists(p), true);
      assert.deepEqual(await local.store.read(p), png);
      assert.deepEqual((await local.store.list()).blobs.map((b) => b.pathname), [p]);
      await local.store.remove(p);
      assert.equal(await local.store.exists(p), false);

      const requests = [];
      globalThis.fetch = async (url, init) => {
        requests.push({ url, init });
        return new Response(JSON.stringify({ status: 'sent', provider: 'gmail' }), { status: 200 });
      };
      await local.sendEmail({
        to: 'visitor@example.test',
        url: 'http://127.0.0.1:5173/gallery#access=abc',
        expiresAt: 1800086400000,
        mode: 'camera',
        sessionId: 'abc123',
        idempotencyKey: 'idem-1',
        artwork: png,
        filename: 'badbooth-abc123.png',
      });
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, env.N8N_EMAIL_WEBHOOK_URL);
      assert.equal(requests[0].init.headers['X-Badbooth-Secret'], env.N8N_WEBHOOK_SECRET);
      assert.equal(requests[0].init.headers['Idempotency-Key'], 'idem-1');
      assert.equal(requests[0].init.body instanceof FormData, true);
      assert.equal(requests[0].init.body.get('to'), 'visitor@example.test');
      const filePart = requests[0].init.body.get('artwork');
      assert.equal(filePart.type, 'image/png');
      assert.equal(filePart.name, 'badbooth-abc123.png');

      globalThis.fetch = async () => {
        throw new Error('n8n offline');
      };
      await local.logEvent({ event: 'session_created', status: 'created' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces loopback same-origin, MIME checks, and cron auth over HTTP', async () => {
    const s = setup();
    const h = createHandler(s.deps);
    assert.equal(
      (await call(h, 'session', { headers: { origin: 'https://evil.test' } })).statusCode,
      403,
    );
    assert.equal((await call(h, 'session')).statusCode, 415);
    assert.equal((await call(h, 'cleanup', { method: 'GET' })).statusCode, 401);

    const created = await call(h, 'session', {
      headers: {
        origin: 'http://localhost:5173',
        'content-type': 'application/octet-stream',
        'x-artwork-type': 'image/png',
        'x-upload-consent': 'yes',
        'x-session-mode': 'camera',
      },
      body: png,
    });
    assert.equal(created.statusCode, 201);
    const body = JSON.parse(created.body);
    assert.match(body.url, /^http:\/\/localhost:5173\/gallery#access=/);

    const readToken = new URL(body.url).hash.slice('#access='.length);
    const art = await call(h, 'artwork', {
      headers: { origin: 'http://localhost:5173', authorization: `Bearer ${readToken}` },
    });
    assert.equal(art.statusCode, 200);
    assert.deepEqual(art.body, png);
    assert.equal(art.headers['content-type'], 'image/png');
    assert.match(art.headers['cache-control'], /no-store/);
  });
});
