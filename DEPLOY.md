# DEPLOY.md — BlogExpo Production Deployment Runbook

Production operations guide for **BlogExpo** (Next.js 16 App Router on Vercel + PostgreSQL 17 on Supabase + Resend + Razorpay Subscriptions).

> **Zero secrets policy:** Never commit API keys, database URLs, passphrases, or webhook secrets to this file or any repository file. Reference secret names only; manage values in Vercel Environment Variables and GitHub Actions Secrets.

---

## 1. Current Production Topology

| Component | Provider & Region | Identifier / Endpoint | Current Plan / Status |
| --- | --- | --- | --- |
| Web & API Runtime | Vercel (`bom1` Mumbai, Fluid Compute, Node `26.x`, 300s default timeout) | Project `blogexpo` (`prj_w5gmLjls4EAqlSVUvvXE20OzMwNV`), `https://blogexpo.vercel.app` | Hobby (`ssoProtection: prod_deployment_urls_and_all_previews`, **no Log Drains**) |
| Database | Supabase (`ap-south-1` Mumbai, PostgreSQL `17.12.0.012`) | Project `blogexpo` (`yusutiqrqanpzbqmnode`) | Free (`tier_free` — **no managed daily backups**, pauses after 7 days inactivity) |
| Email | Resend HTTPS API | Sender configured via `EMAIL_FROM` | Active (update `EMAIL_FROM` to a verified domain before scaling past `onboarding@resend.dev`) |
| Billing / Memberships | Razorpay Subscriptions | Webhook `https://blogexpo.vercel.app/api/webhooks/razorpay` | Test Mode keys set (switch to Live Mode keys + recreate plans/webhook for launch) |
| CI / Smoke / Backups | GitHub Actions | `ci.yml`, `post-deploy-smoke.yml`, `db-backup.yml` | Automated on push/PR, per Vercel deploy, and nightly (`02:00 UTC`) |

**Database security baseline:** RLS is enabled on all 30 `public` tables with zero permissive policies (fail-closed against Supabase Data API exposure). All app access flows server-side through Drizzle with parameterized queries and `site_id` scoping.

**Known legacy cleanup item:** `public.stripe_webhook_events` exists in Supabase from before the Razorpay migration (`0010_cuddly_loki.sql`). It holds `0` rows and is safe to leave in place until dropped in a dedicated contract migration.

---

## 2. Environment Checklist

All server variables are Zod-validated at runtime in [src/env.ts](./src/env.ts). Never expose private values with a `NEXT_PUBLIC_` prefix.

### Core Required (Production & Preview)

| Variable | Type | Prod | Preview | Notes |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Secret | Set | Set | Supabase Transaction Pooler (`:6543` / `pooler.supabase.com`). [src/db/index.ts](./src/db/index.ts) disables prepared statements (`prepare: false`) and forces `ssl: "require"` automatically when needed. |
| `BETTER_AUTH_SECRET` | Secret | Set | Set | Min 32 random chars (`openssl rand -base64 32`). Rotate invalidates all sessions. |
| `APP_URL` | Config | Set | **Gap** | Canonical HTTPS origin (e.g., `https://blogexpo.vercel.app`). Set for Preview if testing OAuth/links on previews. |
| `BETTER_AUTH_URL` | Config | Set | **Gap** | Matches `APP_URL`. Must match the origin used by callbacks/redirects. |
| `ROOT_DOMAIN` | Config | Set | **Gap** | Hostname without scheme (e.g., `blogexpo.vercel.app` or custom wildcard domain `blogexpo.app`). |
| `CRON_SECRET` | Secret | Set | Set | Min 16 random chars. Required by `POST /api/internal/newsletter/process` (returns `401` on mismatch, `503` if unset). |

### Paired Optional Groups (set every variable in a group together, or leave all blank)

| Feature | Variables | Prod Status | Launch Requirement |
| --- | --- | --- | --- |
| Transactional Email & Newsletter | `RESEND_API_KEY`, `EMAIL_FROM` (optional `EMAIL_VERIFICATION_REQUIRED`) | Set | Verify sending domain in Resend (SPF/DKIM/DMARC) and replace sandbox sender before public launch. `EMAIL_VERIFICATION_REQUIRED` defaults to `true` when Resend is set. |
| Paid Memberships (India + Intl) | `RAZORPAY_KEY_ID` (`rzp_*`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Set (Test) | Swap to Live Mode keys, configure live webhook URL + `subscription.*` events, and recreate plans before charging users. |
| Media Uploads (S3 / R2 / MinIO) | `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL` (+ optional `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `MEDIA_MAX_UPLOAD_BYTES`, `SITE_STORAGE_LIMIT_BYTES`) | **Unset** | Required for image uploads. Enable bucket versioning / lifecycle rules for media durability. |
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **Unset** | Register `<APP_URL>/api/auth/callback/google` in Google Cloud Console before enabling. |
| Custom Domains & Auto SSL (Vercel) | `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, optional `CUSTOM_DOMAIN_CNAME_TARGET` | Partial (`PROJECT_ID`/`TEAM_ID` only) | Without `VERCEL_API_TOKEN`, custom domains fall back cleanly to `manual` SSL provisioning. |
| Custom Domains (Cloudflare SaaS) | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` | **Unset** | Alternative to Vercel Domains API. |

### GitHub Actions Secrets & Variables

| Name | Scope | Purpose |
| --- | --- | --- |
| `BACKUP_DATABASE_URL` | Secret | Supabase **Direct (`:5432`) or Session Pooler** URI (do **not** use `:6543` transaction pooler for `pg_dump`). |
| `BACKUP_PASSPHRASE` | Secret | Strong random passphrase (`openssl rand -base64 48`) used for AES-256-CBC PBKDF2 encryption before artifact upload. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Secret | Optional. Enables `post-deploy-smoke.yml` to test SSO-protected Preview URLs and unique Production deployment URLs before promotion. |
| `PRODUCTION_URL` | Variable | Optional override for smoke test target (defaults to `https://blogexpo.vercel.app`). |
| `POST_DEPLOY_TENANT_URL` | Variable | Optional public tenant URL (e.g., `https://demo.yourdomain.com`) to smoke-test subdomain SEO/RSS/OG endpoints. |

### Environment Pre-Deploy Checklist

- [ ] Every changed variable passes `src/env.ts` Zod rules (paired groups complete, no trailing whitespace).
- [ ] Zero `NEXT_PUBLIC_` variables hold secrets (note: Supabase integration auto-syncs `NEXT_PUBLIC_SUPABASE_*` public/publishable keys; never expose `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`).
- [ ] Custom root domain + wildcard DNS (`*.yourdomain.com` → Vercel) attached when enabling multi-tenant subdomains beyond `blogexpo.vercel.app`.
- [ ] Preview environment has `APP_URL`, `BETTER_AUTH_URL`, and `ROOT_DOMAIN` configured if testing auth/emails on previews.

---

## 3. Safe Database Migrations

Schema changes are managed strictly via versioned SQL files under [drizzle/](./drizzle/) generated by `drizzle-kit generate`. **Never run `drizzle-kit push` against staging or production.**

### Zero-Downtime Workflow (Expand → Migrate → Contract)

1. **Expand (backward-compatible):**
   - Add new tables, nullable columns, columns with safe defaults, or new indexes.
   - Do **not** rename/drop columns or tighten `NOT NULL` constraints in the same release as app code that reads/writes the old shape.
   - For large existing tables, create indexes manually with `CREATE INDEX CONCURRENTLY` outside a transaction block.
2. **RLS Lockdown (mandatory on Supabase):**
   - Every new table in `public` **must** run `ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;` with zero public policies so the Supabase Data API fails closed.
3. **Take a pre-migration backup** (or verify today's `db-backup.yml` run succeeded).
4. **Apply migration using a Direct or Session Pooler connection** (not `:6543` transaction pooler):
   ```bash
   # Local / CI
   DATABASE_URL="postgresql://..." pnpm db:migrate

   # Production (explicitly set direct/session Supabase URL in shell; never echo it)
   DATABASE_URL="$SUPABASE_DIRECT_URL" pnpm db:migrate
   ```
   Or apply the exact SQL file via Supabase SQL Editor / MCP `apply_migration` and verify with `list_migrations` + `get_advisors(type="security")`.
5. **Deploy app code** using the new schema (and confirm `post-deploy-smoke.yml` passes).
6. **Backfill & Contract (separate later deploy):**
   - Backfill data in bounded batches.
   - Add `NOT NULL` / drop old columns or obsolete tables (like `public.stripe_webhook_events`) only after **zero** running deployments reference them.

### Migration Safety Rules

- Review every generated SQL file in `drizzle/00XX_*.sql` before committing.
- Set a lock timeout when running DDL against busy tables:
  ```sql
  SET lock_timeout = '5s';
  SET statement_timeout = '60s';
  ```
- Re-run Supabase security advisor after every migration to confirm zero tables in `public` have RLS disabled.
- Never seed demo data into production (`pnpm db:seed` is for local/CI only).

---

## 4. Automated Backups & Tested Restore

### Backup Coverage by Tier

| Layer | Supabase Free (Current) | Supabase Pro (+ PITR) | BlogExpo GitHub Actions Backup (`db-backup.yml`) |
| --- | --- | --- | --- |
| Automated Daily DB Backups | None | 7 days managed (Pro) / 14d (Team) / 30d (Enterprise) | Nightly `02:00 UTC` (`pg_dump -Fc`, AES-256 encrypted, 30-day artifact retention) |
| Point-in-Time Recovery (PITR) | None | Optional paid add-on (replaces daily snapshots, RPO ~seconds) | Not applicable (daily RPO = 24h) |
| Automated Restore Verification | None | Manual dashboard restore | **Runs every CI build** (`ci.yml`) + **every nightly backup** (`db-backup.yml`) |
| S3 / R2 Uploaded Media Bytes | Not included in DB backups | Not included in DB backups | Enable bucket versioning + cross-region replication on your S3/R2 provider |

> **Upgrade recommendation:** Move Supabase to **Pro** before onboarding paying publishers so managed daily snapshots run independently of GitHub Actions (and consider PITR once revenue justifies ~minute RPO).

### Targets

- **RPO (Recovery Point Objective):** `24h` with nightly `db-backup.yml` / Supabase Pro daily backups (down to seconds with PITR).
- **RTO (Recovery Time Objective):** `< 30 minutes` for full database restore + smoke verification.

### Setting Up Nightly Encrypted Backups

1. Copy the Supabase **Direct** or **Session Pooler** URI (port `5432`, not `:6543`).
2. Add two GitHub Repository Secrets (**Settings → Secrets and variables → Actions**):
   - `BACKUP_DATABASE_URL`: Supabase direct/session connection string.
   - `BACKUP_PASSPHRASE`: random 48+ character passphrase (store a copy in your password manager — losing it makes encrypted backups unrecoverable).
3. Workflow [.github/workflows/db-backup.yml](./.github/workflows/db-backup.yml) fails closed if `BACKUP_DATABASE_URL` is set without `BACKUP_PASSPHRASE`, runs `pg_dump --format=custom` via [scripts/verify-backup-restore.sh](./scripts/verify-backup-restore.sh), restores into an ephemeral `postgres:17-alpine` container, diffs **every** `public` table row count, encrypts the archive (`AES-256-CBC` + `PBKDF2`, 200,000 iterations), deletes the plaintext dump, writes `.sha256`, and uploads the encrypted artifact (30-day retention).
4. Trigger one manual run (`workflow_dispatch`) immediately after adding the secrets to confirm green status.

### Tested Restore Verification

- **Automated CI Drill:** Every push/PR runs [scripts/verify-backup-restore.sh](./scripts/verify-backup-restore.sh) inside [.github/workflows/ci.yml](./.github/workflows/ci.yml) against a migrated + double-seeded PostgreSQL 17 database (`blogexpo_test` → `pg_dump -Fc` → `pg_restore` into `blogexpo_restore_test` → exact per-table row count diff across all `public` tables).
- **How to run a manual restore from an encrypted backup artifact:**

```bash
# 1. Download blogexpo-db-backup-<run_id> artifact from GitHub Actions, then verify checksum:
sha256sum -c blogexpo-YYYYMMDDTHHMMSSZ.dump.enc.sha256

# 2. Decrypt locally (passphrase read from env/prompt, never echoed into shell history):
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in blogexpo-YYYYMMDDTHHMMSSZ.dump.enc \
  -out blogexpo-restore.dump

# 3. Restore into a FRESH staging/recovery database first (never overwrite prod directly):
pg_restore --no-owner --no-acl --exit-on-error \
  --dbname="$RECOVERY_DATABASE_URL" \
  blogexpo-restore.dump

# 4. Verify schema + row counts + RLS state before cutting traffic over:
psql "$RECOVERY_DATABASE_URL" -c "\dt public.*"
psql "$RECOVERY_DATABASE_URL" -c "SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;"

# 5. Delete plaintext dump immediately after recovery drill:
rm -f blogexpo-restore.dump
```

- **Quarterly game day:** Once per quarter, restore the latest encrypted artifact into a temporary Supabase branch or local Postgres 17 container, point a staging deploy at it, and run `POST_DEPLOY_BASE_URL=<staging> pnpm test:smoke:live`.

---

## 5. Error Monitoring & Logs

### Current Baseline (Active Today)

- **Redacted server error logging:** [src/lib/http.ts](./src/lib/http.ts) logs `[api:error] <ErrorName>: <message>` and [src/db/index.ts](./src/db/index.ts) logs `[db:health] <ErrorName> (<code>): <message>`, scrubbing `postgres://` and `postgresql://` connection strings before emitting output.
- **Database health probe:** `GET /api/health` returns `200` (`{"status":"ok","checks":{"database":"ok"},"timestamp":"..."}`) with `Cache-Control: no-store`, or `503` if PostgreSQL fails `SELECT 1`.
- **Supabase diagnostics:** `pg_stat_statements` is enabled in `extensions`; check **Logs Explorer** and **Advisors** in Supabase Dashboard for slow queries, locks, connection exhaustion, and security lints.
- **Vercel runtime logs (Hobby limit):** Vercel retains runtime logs for **1 hour only**, and **Log Drains are disabled** on Hobby (`drains: []`).

### Inspecting Live Logs

```bash
# Vercel CLI (install globally or use npx vercel@latest)
vercel logs https://blogexpo.vercel.app --since 1h
vercel logs --deployment <deployment-url> -q level:error
```

### Recommended Production Upgrades

1. **Error tracking (recommended before GA):** Add Sentry (`@sentry/nextjs`) after approving the new dependency per `CLAUDE.md` §3.6, configured with `beforeSend` scrubbing for cookies, `authorization` headers, emails, and `DATABASE_URL`. Configure alerts on new unhandled issues, error spike (>1% of requests over 5 min), and `/api/webhooks/razorpay` `5xx`.
2. **Durable logs (requires Vercel Pro):** Enable a **Log Drain** to Axiom, Better Stack, or OpenObserve (30–90 day retention, saved queries for `[api:error]`, `[db:health]`, `429` spikes, and `403` CSRF blocks).
3. **Never log:** Passwords, session cookies, Better Auth tokens, `CRON_SECRET`, Razorpay signatures/secrets, presigned S3 URLs, raw comment/post bodies, or database credentials.

---

## 6. Uptime Alerts & Keep-Warm

Do **not** rely solely on GitHub Actions cron for uptime alerts (scheduled workflows can lag 5–30 minutes and auto-disable after 60 days without commits). Use a dedicated external monitor (e.g., **Better Stack** or **UptimeRobot** free tier):

| Monitor | URL | Method & Interval | Expected Response | Alert Threshold |
| --- | --- | --- | --- | --- |
| Primary Health + DB | `https://blogexpo.vercel.app/api/health` | `GET`, every `1–5 min` | `200`, JSON contains `"status":"ok"` and `"database":"ok"` | 2 consecutive failures |
| Landing Page & TLS | `https://blogexpo.vercel.app/` | `GET`, every `5 min` | `200`, body contains `BlogExpo` | 2 consecutive failures or TLS expiry `< 14 days` |
| Tenant Subdomain (once live) | `https://demo.<ROOT_DOMAIN>/` | `GET`, every `5 min` | `200` | 2 consecutive failures |

**Additional operational alerts:**
- **Supabase Free inactivity pause:** The 5-minute `/api/health` monitor executes `SELECT 1`, preventing the 7-day inactivity pause while also catching DB outages within minutes.
- **Newsletter cron failures:** Monitor your external scheduler (Vercel Schedules / QStash / cron-job.org) calling `POST /api/internal/newsletter/process` with `Authorization: Bearer <CRON_SECRET>` for non-`200` responses.
- **Razorpay webhook failures:** Enable email/Slack failure alerts inside Razorpay Dashboard → Webhooks.
- **Resend deliverability:** Configure Resend webhooks/alerts for bounce rate `> 2%` or spam complaints `> 0.1%`.
- **Alert routing:** Send incidents to email + mobile push/Slack; include the incident URL and rollback link from §8 in alert notes.

---

## 7. Post-Deploy Smoke Tests

End-to-end live verification lives in [e2e/post-deploy-smoke.spec.ts](./e2e/post-deploy-smoke.spec.ts) with dedicated config [playwright.post-deploy.config.ts](./playwright.post-deploy.config.ts) (no local `webServer`).

### What It Verifies (non-destructive, zero DB pollution)

1. `GET /api/health` returns `200`, `Cache-Control: no-store`, `status: "ok"`, `checks.database: "ok"`.
2. `GET /` returns `200`, zero console errors, zero `>= 400` responses, and enforces strict `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`, and `Strict-Transport-Security` (HTTPS).
3. `/sign-in`, `/sign-up`, `/forgot-password`, `/verify-email`, and `/sign-in/two-factor` render accessible forms with zero console errors.
4. `GET /api/sites` (unauthenticated) returns `401`; `POST /api/sites` with foreign `Origin` returns `403` (CSRF); `POST /api/internal/newsletter/process` without bearer token returns `401` (strict prod mode) or `401`/`503` (non-prod).
5. Unknown path renders a safe not-found page with zero leaked stack traces, env names, or `postgres://` URIs.
6. Optional tenant check (`POST_DEPLOY_TENANT_URL`): verifies tenant home, `/robots.txt`, `/sitemap.xml`, `/rss.xml`, and `/og` PNG.

### Automated Execution

- [.github/workflows/post-deploy-smoke.yml](./.github/workflows/post-deploy-smoke.yml) triggers automatically on Vercel's GitHub commit **`status`** event (`context: "Vercel"`, `state: "success"` on `master`/`main`), supports Vercel's `repository_dispatch` (`vercel.deployment.ready`) event, and supports manual `workflow_dispatch`.
- **Production:** Tests `https://blogexpo.vercel.app` (or `vars.PRODUCTION_URL`) with `POST_DEPLOY_EXPECT_STRICT_PROD=1`. With `repository_dispatch` + `VERCEL_AUTOMATION_BYPASS_SECRET`, tests the deployment's unique URL directly.
- **Previews:** Skips cleanly on default commit-status events because SSO protection gates preview URLs; enable `repository_dispatch` + `VERCEL_AUTOMATION_BYPASS_SECRET` to smoke-test preview URLs.
- **Upgrading to pre-promotion gating:** In Vercel **Settings → Build and Deployment → Deployment Checks**, switch to Vercel's `repository_dispatch` (`vercel.deployment.ready`) event with `vercel/repository-dispatch/actions/status@v1` and require the smoke status check before auto-assigning production domains.

### Manual Invocation

```bash
POST_DEPLOY_BASE_URL=https://blogexpo.vercel.app \
POST_DEPLOY_EXPECT_STRICT_PROD=1 \
pnpm test:smoke:live
```

Add `POST_DEPLOY_TENANT_URL=https://demo.<ROOT_DOMAIN>` once custom wildcard routing is live, and `VERCEL_AUTOMATION_BYPASS_SECRET=<secret>` when targeting protected preview URLs.

---

## 8. Rollback Plan

### Decision Tree

| Symptom | Likely Cause | Action | Target Recovery |
| --- | --- | --- | --- |
| `5xx` spike, broken UI, CSP block, or failed smoke test after deploy (no schema break) | App regression | **Instant Vercel rollback** to previous `READY` production deployment | `< 2 minutes` |
| `/api/health` returns `503` or `Invalid server environment variables` in logs | Bad env var or DB credential | Restore previous env var in Vercel Dashboard → redeploy/rollback | `< 5 minutes` |
| App queries failing with missing column/table after migration | Schema/code mismatch | Roll app forward with hotfix (preferred) or revert **expand/contract** step; never drop populated tables | `< 15 minutes` |
| Accidental destructive write / corrupt data | Logic bug or bad SQL | Restore encrypted backup (or Supabase Pro/PITR) into a **new** recovery DB, verify counts, then switch `DATABASE_URL` | `< 30 minutes` |
| Payment webhook errors or double-billing concern | Razorpay handler bug | Disable webhook temporarily in Razorpay Dashboard (events retry safely for 24h), rollback app, re-enable — `payment_webhook_events` guarantees idempotency | `< 10 minutes` |

### Step-by-Step App Rollback (Vercel)

```bash
# 1. Inspect recent READY production deployments (note the previous known-good ID/URL):
vercel ls --prod

# 2. Check rollback status and roll back instantaneously (no rebuild):
vercel rollback status
vercel rollback <previous-deployment-url-or-id>

# 3. Immediately re-run live smoke tests via CLI or GitHub Actions workflow_dispatch:
POST_DEPLOY_BASE_URL=https://blogexpo.vercel.app POST_DEPLOY_EXPECT_STRICT_PROD=1 pnpm test:smoke:live
```

> **Critical Vercel gotcha:** `vercel rollback` pauses automatic domain assignment for future Git pushes until you explicitly re-promote a fixed production deployment with `vercel promote <new-deployment-url-or-id>`.

### Post-Rollback Verification Checklist

- [ ] `GET /api/health` returns `200` with `"database":"ok"`.
- [ ] `pnpm test:smoke:live` passes completely.
- [ ] `vercel logs --since 15m -q level:error` shows zero recurring errors.
- [ ] Check `payment_webhook_events` and `newsletter_deliveries` for any stalled/pending items that need replay.
- [ ] Record timeline, root cause, affected users/sites, and preventive regression test before re-enabling auto-promotion.

---

## 9. Go-Live Sign-Off Checklist

- [ ] Add `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` in GitHub Secrets and confirm a manual `db-backup.yml` run passes.
- [ ] Upgrade Supabase to **Pro** (7-day managed daily backups, no inactivity pausing) before accepting paying subscribers.
- [ ] Configure external uptime monitor (Better Stack / UptimeRobot) on `https://blogexpo.vercel.app/api/health` and `/`.
- [ ] Verify custom sending domain in Resend and update `EMAIL_FROM`.
- [ ] Switch Razorpay from Test Mode to Live Mode keys, live plans, and live webhook URL + failure alerts.
- [ ] Attach custom wildcard domain (`*.yourdomain.com`), set `APP_URL`, `BETTER_AUTH_URL`, `ROOT_DOMAIN`, `POST_DEPLOY_TENANT_URL`, and `VERCEL_API_TOKEN` if offering automated custom domain SSL.
- [ ] Configure `S3_*` credentials with bucket versioning for media uploads.
- [ ] Add error monitoring (Sentry) and durable log retention (Vercel Pro Log Drain) when traffic scales.
- [ ] Set `VERCEL_AUTOMATION_BYPASS_SECRET` in GitHub Secrets to smoke-test preview deployments.
- [ ] Schedule a separate contract migration to drop unused `public.stripe_webhook_events`.
