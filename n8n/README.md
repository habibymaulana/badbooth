# n8n Workflow (1 Unified Flow) for badbooth.

Single unified local-only workflow (`Automate Badbooth delivery, cleanup, and logging`) designed for local Docker n8n (`http://localhost:5678`), local PostgreSQL (`badbooth.activity_logs`), and local `badbooth.` (`http://127.0.0.1:5173`). Unlike `like-a-booth`, `badbooth.` runs strictly locally (local `.local-delivery/` PNG session store, in-memory rate limits, and local PostgreSQL activity logs, with no Vercel Blob, Upstash Redis, Resend, or Google Sheets dependencies). No secrets are embedded in `badbooth-automation.json`.

## 4 branches inside 1 workflow

1. **Email Delivery (`POST /webhook/badbooth/send-email`)** — Validates the multipart/JSON payload, checks if the finished PNG strip (`artwork`) is attached, sends a branded HTML email via **Gmail** with both the PNG strip attachment and 24-hour local gallery link, and responds `200` / `400` / `502`.
2. **Activity Log (`POST /webhook/badbooth/activity-log`)** — Validates non-PII lifecycle events (`session_created`, `email_sent`, `email_failed`, `cleanup_completed`) tagged with `mode = badbooth:camera` / `badbooth:local` and inserts into local **PostgreSQL** (`badbooth` → `public.activity_logs`) with deduplication (`ON CONFLICT DO NOTHING`).
3. **Hourly Cleanup (`Schedule Every Hour`)** — Runs every hour at `:10` and calls `http://host.docker.internal:5173/api/delivery/cleanup` with Bearer `CRON_SECRET` to delete expired local session PNGs from `.local-delivery/`.
4. **Built-in Error Alert (`On Workflow Error`)** — Fires via Error Trigger on unhandled failures and sends an alert email with direct workflow and execution links.

## Local setup (`npm run dev:local`)

1. Initialize the PostgreSQL database (`badbooth`) and table (`activity_logs`):
   ```sh
   createdb -U apple badbooth
   psql -U apple -d badbooth -f /Users/apple/Badbooth/server/schema.sql
   ```
2. `/Users/apple/Badbooth/.env.local` (gitignored; template in `delivery.local.env.example`) configures `DELIVERY_ENABLED=true`, `DELIVERY_LOCAL_MODE=true`, `DELIVERY_EMAIL_ENABLED=true`, `DELIVERY_ORIGIN=http://127.0.0.1:5173`, `DATABASE_URL=postgres://apple@127.0.0.1:5432/badbooth`, local n8n webhook URLs, and freshly generated secrets (`DELIVERY_SIGNING_SECRET`, `CRON_SECRET`, `N8N_WEBHOOK_SECRET`).
3. In n8n UI (`http://localhost:5678`), import or open **Automate Badbooth delivery, cleanup, and logging**:
   - Confirm **Gmail account** (`gmailOAuth2`) is selected on `Send Gallery Email (PNG + Link)`, `Send Gallery Email (Link Only)`, `Notify Cleanup Backlog`, and `Send Error Alert Email`.
   - Create/select **Postgres** credential (`postgres`, e.g. `Badbooth Postgres`) on `Insert Activity Row`:
     - **Host**: `host.docker.internal`
     - **Database**: `badbooth`
     - **User**: `apple`
     - **Password**: *(kosong)*
     - **SSL**: `Disable`
     - **Port**: `5432`
   - Create **Header Auth** (`httpHeaderAuth`): Name = `X-Badbooth-Secret`, Value = `<N8N_WEBHOOK_SECRET from .env.local>`, attach to `Webhook: send-email` and `Webhook: activity-log`.
   - Attach Bearer auth (`Authorization: Bearer <CRON_SECRET from .env.local>`) on `Call Local Cleanup`.
   - In **Workflow Settings → Error Workflow**, select `Automate Badbooth delivery, cleanup, and logging` (after publishing) so unhandled execution errors trigger `On Workflow Error`.
   - Click **Publish**.
4. Start Badbooth locally (port `5173`, separate from `like-a-booth` on `5174`):
   ```sh
   cd /Users/apple/Badbooth
   npm run dev:local
   ```
   - Open the studio at `http://127.0.0.1:5173`
   - Open the SQL Activity Logs table in browser for quick review/screenshots at `http://127.0.0.1:5173/logs`
   - Or inspect directly via `psql`:
     ```sh
     psql -U apple -d badbooth -c "SELECT id, timestamp, event, status, mode, session_id, recipient_domain, expires_at, removed, examined FROM activity_logs ORDER BY timestamp DESC;"
     ```
