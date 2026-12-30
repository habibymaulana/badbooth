import { test, expect } from '@playwright/test';
import { Readable } from 'node:stream';
import { createHandler } from '../server/delivery-handler.js';

const origin = 'http://127.0.0.1:5198';

async function reachResultWithSyntheticStream(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 924;
        const x = c.getContext('2d');
        x.fillStyle = '#dd8040';
        x.fillRect(0, 0, 400, 924);
        x.fillStyle = '#2080d0';
        x.fillRect(400, 0, 400, 924);
        return c.captureStream(10);
      },
    });
  });

  await page.goto(origin);
  await page.getByRole('button', { name: 'Enter badbooth' }).click();
  await page.getByRole('button', { name: 'Start shooting' }).click();
  await page.getByRole('button', { name: 'Let’s shoot' }).click();
  await page.getByRole('button', { name: 'Enable camera' }).click();

  for (let i = 1; i <= 4; i++) {
    await page.getByRole('button', { name: `Take photo ${i}` }).click();
    await expect(page.getByRole('button', { name: 'Confirm photo' })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Confirm photo' }).click();
  }
  await expect(page).toHaveURL(/edit/);
  await page.getByRole('button', { name: 'Preview my strip' }).click();
  await expect(page).toHaveURL(/result/);
  await expect(page.getByRole('button', { name: 'Share Photo' })).toBeEnabled({ timeout: 10000 });
}

test('unconfigured local delivery shows Share Photo fallback without placeholder links', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await reachResultWithSyntheticStream(page);

  await page.locator('.cloud-delivery summary').click();
  await expect(
    page.getByText('Local links, QR codes, and n8n email delivery are not configured.'),
  ).toBeVisible();
  await expect(page.locator('.delivery-qr')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create 24-hour local link' })).toHaveCount(0);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (d) => {
        window.__checkedFile = d.files[0];
        return true;
      },
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d) => {
        window.__shared = {
          sameFile: window.__checkedFile === d.files[0],
          type: d.files[0].type,
          active: navigator.userActivation.isActive,
          size: d.files[0].size,
        };
      },
    });
  });

  await page.getByRole('button', { name: 'Share Photo' }).click();
  await expect(page.getByText('Photo passed to your share app.')).toBeVisible();
  const shared = await page.evaluate(() => window.__shared);
  expect(shared.sameFile).toBe(true);
  expect(shared.type).toBe('image/png');
  expect(shared.active).toBe(true);
  expect(shared.size).toBeGreaterThan(1000);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Cancelled', 'AbortError')),
    });
  });
  await page.getByRole('button', { name: 'Share Photo' }).click();
  await expect(page.getByText('Sharing cancelled.')).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
  });
  const dlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share Photo' }).click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toMatch(/^badbooth-ink-.*\.png$/);
  expect(errors).toEqual([]);
});

test('local delivery flow: QR, private gallery, n8n email mock, expiry, and cleanup', async ({
  browser,
}) => {
  const files = new Map();
  const sentEmails = [];
  let now = Date.now();
  const env = {
    DELIVERY_ENABLED: 'true',
    DELIVERY_LOCAL_MODE: 'true',
    DELIVERY_EMAIL_ENABLED: 'true',
    DELIVERY_ORIGIN: origin,
    DELIVERY_SIGNING_SECRET: 's'.repeat(64),
    CRON_SECRET: 'c'.repeat(32),
    N8N_EMAIL_WEBHOOK_URL: 'http://localhost:5678/webhook/badbooth/send-email',
    N8N_WEBHOOK_SECRET: 'w'.repeat(32),
  };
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
  const handler = createHandler({
    env,
    store,
    limit: async () => true,
    sendEmail: async (msg) => sentEmails.push(msg),
    now: () => now,
  });

  async function attachDeliveryRoutes(context) {
    await context.route('**/api/delivery/*', async (route) => {
      const req = route.request();
      const action = new URL(req.url()).pathname.split('/').at(-1);
      const nodeReq = Readable.from([req.postDataBuffer() || Buffer.alloc(0)]);
      nodeReq.query = { action };
      nodeReq.method = req.method();
      nodeReq.headers = req.headers();
      nodeReq.socket = { remoteAddress: '127.0.0.1' };
      const nodeRes = {
        headers: {},
        setHeader(k, v) {
          this.headers[k.toLowerCase()] = String(v);
        },
        end(body) {
          this.body = body;
        },
      };
      await handler(nodeReq, nodeRes);
      await route.fulfill({
        status: nodeRes.statusCode,
        headers: nodeRes.headers,
        body: nodeRes.body,
      });
    });
  }

  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await attachDeliveryRoutes(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    await reachResultWithSyntheticStream(page);
    await page.locator('.cloud-delivery summary').click();
    const createBtn = page.getByRole('button', { name: 'Create 24-hour local link' });
    await expect(createBtn).toBeDisabled();
    await page
      .getByLabel('I agree to save this finished PNG locally for 24-hour link and email delivery.')
      .check();
    await createBtn.click();

    await expect(page.locator('.delivery-qr')).toBeVisible();
    expect(files.size).toBe(1);
    const link = await page.getByRole('link', { name: 'Open private artwork' }).getAttribute('href');
    expect(link).toMatch(new RegExp(`^${origin}/gallery#access=`));

    await page.getByLabel('Email address').fill('visitor@example.test');
    const sendBtn = page.getByRole('button', { name: 'Email strip & link' });
    await expect(sendBtn).toBeDisabled();
    await page
      .getByLabel('Send this PNG strip and private link to the address above.')
      .check();
    await sendBtn.click();
    await expect(
      page.getByText('Email accepted for delivery via n8n. Please check your inbox.'),
    ).toBeVisible();
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe('visitor@example.test');
    expect(sentEmails[0].url).toBe(link);
    expect(sentEmails[0].artwork).toEqual([...files.values()][0]);

    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }

    const secondContext = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await attachDeliveryRoutes(secondContext);
    const gallery = await secondContext.newPage();
    gallery.on('pageerror', (e) => errors.push(e.message));
    await gallery.goto(link);
    await expect(
      gallery.getByRole('img', { name: 'Finished private session artwork' }),
    ).toBeVisible();

    now += 24 * 60 * 60 * 1000;
    await gallery.reload();
    await expect(gallery.getByRole('alert')).toContainText('This private session has expired.');

    const cleanupReq = Readable.from([]);
    cleanupReq.method = 'GET';
    cleanupReq.query = { action: 'cleanup' };
    cleanupReq.headers = { authorization: `Bearer ${env.CRON_SECRET}` };
    const cleanupRes = {
      setHeader() {},
      end(body) {
        this.body = body;
      },
    };
    await handler(cleanupReq, cleanupRes);
    expect(cleanupRes.statusCode).toBe(200);
    expect(files.size).toBe(0);

    const logsContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await logsContext.route('**/api/delivery/logs*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          database: 'badbooth',
          table: 'public.activity_logs',
          total: 2,
          counts: { session_created: 1, email_sent: 1, email_failed: 0, cleanup_completed: 0 },
          rows: [
            {
              id: '2',
              timestamp: '2026-12-10T04:18:43.828Z',
              event: 'email_sent',
              status: 'sent',
              mode: 'badbooth:camera',
              session_id: '77e7043fd179d2def75bb640ba863179',
              recipient_domain: 'gmail.com',
              expires_at: '2026-12-11T04:18:05.546Z',
              removed: null,
              examined: null,
            },
            {
              id: '1',
              timestamp: '2026-11-26T04:14:53.136Z',
              event: 'session_created',
              status: 'created',
              mode: 'badbooth:camera',
              session_id: '398019298b1283634f85d5118d97e9e7',
              recipient_domain: '',
              expires_at: '2026-11-27T04:14:53.136Z',
              removed: null,
              examined: null,
            },
          ],
        }),
      });
    });
    const logsPage = await logsContext.newPage();
    logsPage.on('pageerror', (e) => errors.push(e.message));
    await logsPage.goto(`${origin}/logs`);
    await expect(logsPage.getByRole('heading', { name: 'Activity logs.' })).toBeVisible();
    await expect(logsPage.getByText('398019298b1283634f85d5118d97e9e7')).toBeVisible();
    for (const width of [1440, 768, 390, 320]) {
      await logsPage.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() => logsPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    }
    await logsContext.close();

    expect(errors).toEqual([]);
    await secondContext.close();
  } finally {
    await context.close();
  }
});
