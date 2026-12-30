# CLAUDE.md

Engineering rules and architecture guardrails for **BlogExpo** — a multi-tenant blogging platform for independent writers and small teams designed to be faster, simpler, and safer than a typical WordPress site.

> Product scope, roles, user journeys, MVP boundaries, and measurable targets live in [SPEC.md](./SPEC.md).

---

## 1. Core Principles

- **Faster, simpler, safer than WordPress:** no plugin execution, no arbitrary user-supplied HTML/JS, minimal client JavaScript on reader pages, strict tenant isolation.
- **No speculative code or abstractions:** build strictly what the current task requires.
- **Check official docs before using any API:** versions evolve quickly. Always verify current signatures, configuration, and App Router behavior against official documentation before writing code that calls a framework or library API.

---

## 2. Tech Stack & Current Stable Versions

Verified against official documentation (December 2026). Confirm exact installed versions in `package.json` when scaffolding; **never install RC/beta/canary versions** unless explicitly approved.

| Layer | Technology | Target Stable Line | Official Docs |
| --- | --- | --- | --- |
| Framework | Next.js (App Router, Turbopack, Cache Components, `proxy.ts`) | `16.4.x` (Node.js `20.9+`) | https://nextjs.org/docs/app |
| Language | TypeScript (strict mode) | Latest stable | https://www.typescriptlang.org/docs |
| Styling | Tailwind CSS (CSS-first `@theme` config) | `v4.x` | https://tailwindcss.com/docs |
| UI Components | shadcn/ui (`shadcn@latest init -t next`) | Latest CLI | https://ui.shadcn.com/docs |
| Database | PostgreSQL | Latest supported stable | https://www.postgresql.org/docs |
| ORM | Drizzle ORM + `drizzle-kit` | `0.45.x` stable (avoid `1.0.0-rc.*`) | https://orm.drizzle.team/docs |
| Validation | Zod | `v4.x` (`4.6+`) | https://zod.dev |
| Rich Text Editor | Tiptap (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`) | `v3.x` | https://tiptap.dev/docs/editor/getting-started/install/nextjs |
| Auth & Teams | Better Auth (`@better-auth/drizzle-adapter`, `organization` plugin) | `1.7.x` | https://www.better-auth.com/docs |
| Object Storage | S3-compatible storage (R2 / AWS S3 / MinIO) | Provider-agnostic S3 API | Provider official docs |
| Testing (planned) | Vitest (unit/integration) + Playwright (E2E) | Latest stable | https://vitest.dev / https://playwright.dev |
| Package Manager | `pnpm` (default; confirm at scaffold) | Latest stable | https://pnpm.io |

---

## 3. Non-Negotiable Coding Rules

### 3.1 TypeScript Strictness
- Enable `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, and `exactOptionalPropertyTypes: true` (if compatible with dependencies) in `tsconfig.json`.
- **No `any`**, no `@ts-ignore` (use `@ts-expect-error` only with a written reason and issue reference), and no unsafe `as` casts to bypass type errors.
- Parse untrusted values (`unknown`) through Zod instead of casting.
- Export explicit return types on shared domain functions, repository helpers, and authorization helpers.

### 3.2 Server-Side Validation with Zod
- Validate **all** untrusted input on the server with Zod: Server Actions, Route Handlers, URL/search params, form data, webhook payloads, and environment variables (`env.ts`).
- Client-side validation is UX only — it **never** replaces server-side validation.
- Share Zod schemas between client forms and server handlers where helpful, with the server always re-parsing the incoming payload.
- Explicitly constrain string lengths, URL protocols (`https:` / `http:` only), enum values, pagination limits, file sizes, MIME types, and slug formats.
- Use strict parsing (reject unexpected fields) on mutation schemas so mass-assignment attacks (e.g., passing `role`, `site_id`, `publishedAt`, or `ownerId`) are impossible.
- Return structured, user-safe validation errors; never return raw database errors or stack traces.

### 3.3 Permission Checks on Every Mutation
- Every state-changing operation (Server Action, `POST`/`PUT`/`PATCH`/`DELETE` Route Handler, presigned upload/delete URL generation, invite flow, role change) and every **non-public read** (drafts, previews, team list, audit logs, site settings) must:
  1. Authenticate the caller on the server using Better Auth's session API.
  2. Resolve the target `site_id` from verified server state (active membership / site lookup), never trusting a client-supplied `userId`, `role`, or unverified `site_id`.
  3. Call a single centralized authorization helper (e.g., `requirePermission(ctx, action, resource)`) **before** performing any DB write or S3 call.
- Authorization checks belong in the server data/action layer — **never** rely on hidden UI buttons, client state, or `proxy.ts` redirects alone.
- Fail closed: deny by default when a session, membership, role, or ownership check is missing or ambiguous.
- Return `401` (or redirect to sign-in for pages) when unauthenticated and `403` when authenticated without permission.

### 3.4 Every Query Scoped by `site_id`
- Every tenant-owned table must include a non-null `site_id` foreign key with a composite index starting with `site_id` (e.g., `(site_id, status, published_at)`, unique `(site_id, slug)`).
- **Every** `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `COUNT`, search query, and aggregate on tenant-owned tables must explicitly filter by `site_id` (plus `status = 'published'` for unauthenticated public reads).
- Route all tenant-scoped database access through shared repository/data-access modules whose functions require a verified `siteId` parameter; disallow ad-hoc raw Drizzle queries directly inside pages, components, or route handlers.
- Use PostgreSQL Row-Level Security (RLS) as **defense-in-depth** alongside explicit app-layer `site_id` filtering where feasible. Never treat RLS as an excuse to omit `site_id` in queries, and never treat app-layer filters as a reason to skip cross-tenant tests.
- Scope S3 object keys under `sites/{site_id}/...` and verify that any media record's `site_id` matches the authorized site before issuing download, update, or delete operations.
- Scope Next.js cache keys and revalidation tags by `site_id` (e.g., `site:{site_id}:posts`, `site:{site_id}:post:{slug}`) so cached content can never bleed across tenants.
- Always derive `site_id` on public reads from the validated request `Host` header (or verified slug mapping), never from arbitrary query parameters in production.

### 3.5 Tests for Each Feature
- **No feature is complete without automated tests** covering happy paths, invalid input, auth failures, and tenant isolation:
  - **Unit tests (Vitest):** Zod schemas, role/permission matrix, slug normalization, Tiptap content validation/rendering, cache key helpers, upload allowlist checks.
  - **Integration tests (Vitest + PostgreSQL):** repository functions, migrations, Server Actions / Route Handlers — explicitly verifying:
    - unauthenticated calls fail (`401`),
    - unauthorized roles fail (`403`),
    - **Tenant A cannot read, update, delete, or upload into Tenant B's `site_id`** (cross-tenant isolation test for every tenant-scoped resource).
  - **End-to-end tests (Playwright):** critical user journeys defined in [SPEC.md](./SPEC.md) (signup → create site → publish first post → public read; team invite/role enforcement; media upload; draft privacy).
- Write tests alongside the feature, not as a deferred follow-up task.
- Keep tests deterministic, isolated (clean DB state per test/suite), and runnable locally and in CI with no live external cloud secrets.

### 3.6 No New Dependency Without Explaining Why
- Before installing **any** package (runtime or dev), document in the PR/commit message or proposal:
  1. **What problem it solves**,
  2. **Why the existing stack or built-in Web / Node.js / Next.js APIs are insufficient**,
  3. **Bundle, security, license, and maintenance footprint** (active maintenance, license, server vs client bundle impact).
- Prefer existing stack tools (Next.js built-ins, native `fetch`/`crypto`, Drizzle, Zod, shadcn/ui, Better Auth plugins) over adding overlapping libraries.
- Check peer compatibility with React / Next.js 16 / Tailwind v4 / Zod v4 before adding a dependency.
- Keep the reader-facing client bundle minimal — never import editor, admin, or heavy server libraries into public blog components.

### 3.7 No Secrets in Code
- Never commit API keys, database URLs, signing secrets, SMTP passwords, OAuth client secrets, or S3 credentials in source files, tests, comments, fixtures, docs, or git history.
- Load secrets strictly on the server via a single Zod-validated `env.ts` module that fails fast on boot when required variables are missing.
- Keep `.env.example` up to date with **placeholder names only**; ensure `.env*` (except `.env.example`) is listed in `.gitignore`.
- Never prefix private values with `NEXT_PUBLIC_`.
- Never log passwords, session tokens, cookies, auth headers, private keys, or presigned S3 upload URLs.
- Mark server-only modules (DB client, S3 client, auth config, `env.ts`) so they cannot accidentally be imported into Client Components.

---

## 4. Stack-Specific Conventions

### Next.js App Router (`16.4.x`)
- Prefer **Server Components** by default; push `'use client'` to the smallest interactive leaf components (e.g., Tiptap editor, forms, dropdowns).
- Use `proxy.ts` (replacing deprecated `middleware.ts` in Next.js 16) for lightweight request routing/host resolution only — **never** as the sole auth or authorization layer.
- Follow the Cache Components / `use cache` model where appropriate, checking current Next.js 16.4 docs before adding caching directives. Always include `site_id` in cache keys and revalidate tenant-scoped tags on mutations.
- Use `next/image` (with explicit dimensions/aspect ratios and safe `remotePatterns`) or optimized CDN delivery to protect LCP and CLS.
- Use route-level loading, error, and not-found boundaries; never expose internal error details to clients.

### Tailwind CSS (`v4.x`) & shadcn/ui
- Configure design tokens in `app/globals.css` using `@import "tailwindcss";` and `@theme` — do **not** create a legacy `tailwind.config.js`.
- Keep shadcn/ui primitives under `components/ui/` clean and accessible; build domain components alongside feature folders.
- Support keyboard navigation, visible focus states, semantic HTML, and sufficient contrast (WCAG 2.1 AA).

### PostgreSQL & Drizzle ORM (`0.45.x` stable)
- Keep Drizzle schemas modular and explicit; use parameterized query builders only (no string interpolation in SQL).
- Make schema changes exclusively via `drizzle-kit generate` + reviewed SQL migration files committed to git. Never use `drizzle-kit push` against staging/production.
- Prefer UUIDs (or time-ordered IDs consistently) for public/non-guessable identifiers; enforce foreign keys, `NOT NULL`, `CHECK` constraints, and `site_id`-scoped `UNIQUE` constraints at the database level.
- Store timestamps in UTC (`timestamptz`).
- Always check `drizzle-orm` `0.45.x` docs (not `1.0.0-rc` docs) before using relational or driver APIs.

### Tiptap (`v3.x`)
- Store post content canonically as **validated Tiptap JSON** (never accept arbitrary raw HTML as source of truth).
- Render published posts on the server from the validated JSON document into safe HTML/React using an explicit allowlist of nodes, marks, and attributes (sanitize URLs to block `javascript:`, `data:`, etc.). **Never** pass unvalidated HTML to `dangerouslySetInnerHTML`.
- Never load Tiptap JavaScript on public reader routes.
- In the editor Client Component (`'use client'`), configure `immediatelyRender: false` inside `useEditor` and wrap with `<Suspense>` per official Tiptap + Next.js docs to avoid hydration/prerender errors.

### Better Auth (`1.7.x`)
- Use `@better-auth/drizzle-adapter` with PostgreSQL and the `organization` plugin to model sites/teams and memberships (re-verify plugin config and client exports against Better Auth docs).
- Generate auth tables via `auth@latest generate` and integrate them into the normal Drizzle migration workflow.
- Enforce rate limiting on sign-in, sign-up, password reset, and invitation endpoints; configure secure HTTP-only cookies, strict `trustedOrigins`, and CSRF protections.
- Require email verification before sensitive site actions (or before publishing publicly in production).

### S3-Compatible Storage
- Upload directly from client to S3 via **short-lived, single-use presigned URLs** generated only after server-side auth, permission check, `site_id` verification, MIME allowlist check, and max file-size constraint.
- Generate object keys exclusively on the server (`sites/{site_id}/media/{uuid}.{ext}`) — never trust client filenames for storage paths.
- Validate uploaded image type/size (and verify content bytes on completion/ingestion before marking the media record active).
- Block executable/HTML/active SVG uploads unless explicitly sanitized and served with safe headers (`Content-Disposition: attachment` or `X-Content-Type-Options: nosniff`).
- Delete media records and S3 objects consistently; guard deletions if media is referenced or warn cleanly in the UI.

---

## 5. Security Baseline ("Safer Than WordPress")

- Set strict HTTP security headers: Content-Security-Policy (CSP), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HSTS in production, and frame protections (`frame-ancestors`).
- Protect against SSRF if any server-side URL fetch is ever added (allowlist schemes, block private/loopback/link-local IP ranges, enforce timeouts and response-size limits).
- Protect against open redirects on auth callbacks (allow relative paths or verified same-origin URLs only).
- Record an append-only audit log entry (`site_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `metadata`, `created_at`) for member invitations/role changes/removals, site settings updates, site deletion, and post publish/unpublish/delete actions.
- Do not expose draft posts, unpublished media metadata, or member emails on public endpoints. Preview links must use signed, expiring, `site_id`-scoped tokens.

---

## 6. Definition of Done (Per Feature / PR)

- [ ] Official docs checked for any new or changed framework/library API.
- [ ] Strict TypeScript passes (`typecheck`) with zero errors and no new `any`/unsafe casts.
- [ ] Linting and formatting pass.
- [ ] All mutations and non-public reads validate input with Zod, check permissions via centralized helper, and scope queries by `site_id`.
- [ ] Unit, integration (including permission denial + cross-tenant isolation), and relevant E2E tests added and passing.
- [ ] Any new dependency has a written justification and approval.
- [ ] Zero secrets in code, logs, fixtures, or diffs; `.env.example` updated if new env vars were introduced.
- [ ] Production build succeeds cleanly.
- [ ] Public reader page performance impact verified (no editor/admin JS leaked, LCP/CLS budget respected).
