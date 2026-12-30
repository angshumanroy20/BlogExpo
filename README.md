# BlogExpo

Multi-tenant blogging platform for independent writers and small teams — designed to be faster, simpler, and safer than a typical WordPress site.

- Product specification, roles, user journeys, MVP scope, and targets: [SPEC.md](./SPEC.md)
- Engineering rules and security guardrails: [CLAUDE.md](./CLAUDE.md)

## Tech Stack (Installed Versions)

| Layer | Package | Version |
| --- | --- | --- |
| Framework | `next` (App Router, Cache Components) | `16.5.3` |
| UI Runtime | `react` / `react-dom` | `19.3.1` |
| Language | `typescript` (strict mode) | `6.0.3` |
| Styling | `tailwindcss` / `@tailwindcss/postcss` | `4.3.5` |
| UI Components | `shadcn` (`base-nova` preset, `@base-ui/react`, `class-variance-authority`, `cn`, `lucide-react`) | `4.24.1` |
| Database / ORM | PostgreSQL (`postgres:17-alpine`) + `drizzle-orm` / `drizzle-kit` / `postgres` | `0.45.4` / `0.31.11` / `4.4.0` |
| Validation | `zod` | `4.6.7` |
| Editor | `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-table` | `3.35.3` |
| Auth & Teams | `better-auth` / `@better-auth/drizzle-adapter` | `1.7.32` |
| Linting | `eslint` / `eslint-config-next` | `9.39.5` / `16.5.3` |
| Unit Tests | `vitest` / `@vitejs/plugin-react` / `jsdom` | `5.1.2` / `6.4.0` / `31.3.0` |
| E2E Tests | `@playwright/test` | `1.66.1` |

> **Why `eslint@9.39.5` and `typescript@6.0.3`?** `eslint-config-next@16.5.3` bundles plugins whose peer ranges currently cap ESLint at `^9` and TypeScript at `<6.1.0`. Upgrade them once `eslint-config-next` widens its peer ranges.

## Prerequisites

- **Node.js** `>=22.12.0`
- **pnpm** `10.x` (via `corepack enable` or standalone install)
- **Docker** (with Docker Compose) for local PostgreSQL

## Local Setup

1. **Install dependencies:**

   ```bash
   pnpm install
   ```

2. **Create your local environment file:**

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   Replace `CHANGE_ME_LOCAL_ONLY` in `.env` with a local-only database password in both `POSTGRES_PASSWORD` and `DATABASE_URL`. Never commit `.env` or any `.env*` file (except `.env.example`).

3. **Start local PostgreSQL via Docker Compose:**

   ```bash
   docker compose up -d
   docker compose ps
   ```

   Postgres listens on `127.0.0.1:5432` by default (configurable via `POSTGRES_PORT` in `.env`) and stores data in the `blogexpo_postgres_data` volume.

4. **Apply database migrations:**

   ```bash
   pnpm db:migrate
   ```

5. **Run the development server:**

   ```bash
   pnpm dev
   ```

   Open `http://localhost:3000`.

6. **Verify the health check route:**

   ```bash
   curl -i http://localhost:3000/api/health
   ```

   - Returns `200` with `{"status":"ok","checks":{"database":"ok"},"timestamp":"..."}` when PostgreSQL is reachable.
   - Returns `503` with `{"status":"degraded","checks":{"database":"unavailable"},"timestamp":"..."}` when PostgreSQL is unavailable (no internal error details leaked).
   - Always includes `Cache-Control: no-store`.

## Available Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Start Next.js development server |
| `pnpm build` | Build production bundle |
| `pnpm start` | Start production server |
| `pnpm typecheck` | Run `next typegen && tsc --noEmit` (strict mode) |
| `pnpm lint` | Run ESLint flat config (`eslint .`) |
| `pnpm test` | Run Vitest unit tests once (`vitest run`) |
| `pnpm test:watch` | Run Vitest in watch mode |
| `pnpm test:e2e` | Run Playwright smoke tests (requires a prior `pnpm build`) |
| `pnpm db:generate` | Generate Drizzle SQL migration files into `drizzle/` |
| `pnpm db:migrate` | Apply pending SQL migrations via `drizzle-kit` |
| `pnpm db:seed` | Run idempotent sample seed data (`src/db/seed.ts`) |
| `pnpm db:studio` | Open Drizzle Studio |

## Playwright E2E Setup

Install the Chromium browser binary once locally:

```bash
pnpm exec playwright install chromium
```

Build and run E2E smoke tests:

```bash
pnpm build
pnpm test:e2e
```

To require a healthy database (`200`) from `/api/health` during E2E (enabled in CI):

```bash
PLAYWRIGHT_EXPECT_DB=1 pnpm test:e2e
```

## Database Workflow (Drizzle)

- Schema lives in `src/db/schema.ts` (starting with the root `sites` tenant table).
- After modifying `src/db/schema.ts`, generate and review a migration SQL file before committing:

  ```bash
  pnpm db:generate
  pnpm db:migrate
  ```

- Never run `drizzle-kit push` against staging or production.

## Environment Validation

- All server env vars are parsed with Zod in `src/env.ts` (protected with `import "server-only"` so it cannot be imported into Client Components).
- See `.env.example` for the full list of variables (`POSTGRES_*`, `DATABASE_URL`, `APP_URL`, `ROOT_DOMAIN`).

## Security Headers & Next.js Config

`next.config.ts` enables `cacheComponents: true`, `partialPrefetching: true`, `reactStrictMode: true`, and `poweredByHeader: false`, and sets baseline headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy` (`base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`), and `Strict-Transport-Security` in production.

Nonce-based `script-src` CSP via Next.js 16 `proxy.ts` will be added alongside dynamic tenant routing and authentication. The app uses a system sans font stack (zero build-time external font fetches and zero font-swap CLS); self-hosted webfonts via `next/font/local` can be added later if desired.

## CI (GitHub Actions)

[.github/workflows/ci.yml](./.github/workflows/ci.yml) runs on pushes to `main`/`master` and on all pull requests with least-privilege permissions (`contents: read`):

1. Starts a `postgres:17-alpine` service container
2. Runs `pnpm install --frozen-lockfile`
3. Runs `pnpm db:migrate`
4. Runs `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`
5. Installs Playwright Chromium and runs `pnpm test:e2e` with `PLAYWRIGHT_EXPECT_DB=1`

## Dependency Notes

Per [CLAUDE.md](./CLAUDE.md), every direct dependency is kept minimal and justified:

- **Runtime:** `next`, `react`, `react-dom` (App Router framework); `zod` (server-side validation & env parsing); `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-table` (rich text editor with `TableKit` and safe YouTube/Vimeo embeds per [SPEC.md](./SPEC.md); StarterKit v3 already bundles `Link` and `Underline`, and public reader rendering uses pure React JSX with zero Tiptap JS); `better-auth` + `@better-auth/drizzle-adapter` (session auth, rate limiting, and `organization`-based multi-tenant teams/roles per [SPEC.md](./SPEC.md)); `drizzle-orm` + `postgres` (type-safe PostgreSQL queries); `server-only` (build-time guard against leaking DB/env modules to Client Components); `@base-ui/react`, `class-variance-authority`, `cn`, `lucide-react`, `shadcn` (added by `shadcn init` for the `base-nova` UI primitives: `button`, `input`, `label`, `card`, `badge`).
- **Dev:** `typescript`, `@types/*` (strict typechecking); `tailwindcss`, `@tailwindcss/postcss`, `tw-animate-css` (Tailwind v4 styling); `eslint`, `eslint-config-next` (Next.js flat-config linting); `drizzle-kit`, `dotenv`, `tsx` (SQL migration CLI and TS tooling); `vitest`, `@vitejs/plugin-react`, `jsdom` (unit/integration tests); `@playwright/test` (E2E tests).

Not yet installed (will be added when their respective features are implemented): S3 SDK (presigned media uploads).

## Multi-Tenancy, Auth & Posts Notes

- **Generate `BETTER_AUTH_SECRET`:** run `openssl rand -base64 32` and place it in `.env` (never commit real secrets).
- **Schema:** Better Auth's `organization`, `member`, and `invitation` models map onto `sites` (with soft delete `deleted_at`), `site_members` (SQL FK `site_id`, role `CHECK`), and `site_invitations` (SQL FK `site_id`), plus `media`, `posts` (canonical Tiptap JSON, `draft`/`in_review`/`scheduled`/`published`/`archived`, SEO fields, soft delete `deleted_at`, partial unique active `(site_id, slug)`, nullable `author_id` `ON DELETE SET NULL`), `pages`, `revisions` (dual nullable FKs with `CHECK`), `categories`, `post_categories`, `tags`, `post_tags`, `comments` (plain-text body), `subscribers` (hashed tokens only), `redirects`, `audit_logs`, and `rate_limit`. Composite FKs enforce tenant isolation inside PostgreSQL (migration `0003` uses PostgreSQL 15+ column-list `ON DELETE SET NULL ("cover_media_id")` so `site_id` remains `NOT NULL`).
- **Seed data:** Run `pnpm db:seed` after migrations to populate 2 sample sites (`acme-notes`, `field-dispatch`), 4 users across all roles (no hardcoded passwords), and sample rows across every content/taxonomy/ops table. Safe to re-run (`onConflictDoNothing`).
- **Auth features:** Email/password signup & sign-in, email verification (`/verify-email`), password reset (`/forgot-password`, `/reset-password`), optional Google OAuth (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`), and optional TOTP two-factor auth with backup codes (`/settings/security`, `/sign-in/two-factor`) powered by Better Auth `1.7.32` (migration `0004_cooing_hammerhead.sql`).
- **Rate limiting:** Better Auth DB-backed rate limits protect `/sign-in/email`, `/sign-up/email`, `/request-password-reset`, `/reset-password`, `/send-verification-email`, `/two-factor/*`, and `/organization/invite-member`. Custom invitation APIs are rate-limited via `src/lib/rate-limit.ts` (returning `429` + `Retry-After`).
- **Transactional email:** `src/lib/email.ts` calls the Resend HTTPS API using native `fetch` (no extra SDK dependency) when `RESEND_API_KEY` and `EMAIL_FROM` are set; when unset locally, it suppresses delivery without logging tokens/URLs and leaves `EMAIL_VERIFICATION_REQUIRED` defaulting to `false` (set `EMAIL_VERIFICATION_REQUIRED=true` in production).
- **Routes added:** `/sign-in`, `/sign-in/two-factor`, `/sign-up`, `/forgot-password`, `/reset-password`, `/verify-email`, `/settings/security`, `/invitations/[invitationId]`, `/dashboard`, `/dashboard/sites/[siteId]`, `/dashboard/sites/[siteId]/posts`, `/dashboard/sites/[siteId]/posts/new`, `/dashboard/sites/[siteId]/posts/[postId]`, `/dashboard/sites/[siteId]/posts/[postId]/preview`, `/api/auth/[...all]`, `/api/invitations/[invitationId]/accept`, `/api/sites`, `/api/sites/[siteId]`, `/api/sites/[siteId]/members`, `/api/sites/[siteId]/members/[memberId]`, `/api/sites/[siteId]/invitations`, `/api/sites/[siteId]/invitations/[invitationId]`, `/api/sites/[siteId]/audit-logs`, `/api/sites/[siteId]/posts`, `/api/sites/[siteId]/posts/[postId]`, and `/api/sites/[siteId]/posts/[postId]/status`.
- **RBAC:** All permission checks live in `src/lib/authz.ts` (`hasSitePermission`, `canManageTargetRole`, `requireAuthenticated`, `requirePermission`), matching the `SPEC.md` Owner/Admin/Editor/Author matrix.
- **Editor capabilities:** Distraction-free Tiptap v3 editor supporting `H2–H4`, lists, quotes, code blocks, `TableKit` tables, images, allowlisted YouTube/Vimeo embeds (`src/components/posts/embed-extension.ts`), `/` slash commands (keyboard `ArrowUp`/`ArrowDown`/`Enter`/`Escape`), drag-to-reorder & keyboard (`Alt+ArrowUp`/`Alt+ArrowDown`) block reordering, debounced autosave with visible status, atomic optimistic locking (`expectedUpdatedAt` + `BroadcastChannel` cross-tab warning), revision history with safe backup-and-restore, scheduled publishing, and a responsive Settings/History drawer (slug, excerpt, cover image, tags, SEO/canonical/`noindex`). Full write→autosave→publish→restore Playwright tests live in `e2e/editor.spec.ts` (run automatically in CI with `PLAYWRIGHT_EXPECT_DB=1`).

## Notes on Windows Sandbox / Docker

- This project assumes Docker Desktop (or another Docker engine) for local PostgreSQL. If Docker is not installed locally, `/api/health` still builds and returns `503` cleanly when no database is reachable.
- Stop and clean up local Postgres with `docker compose down` (add `-v` to wipe the volume).
