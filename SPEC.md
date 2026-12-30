# SPEC.md

Product specification for **BlogExpo** — a multi-tenant blogging platform for independent writers and small teams.

> **Goal:** Faster, simpler, and safer than a typical WordPress site — zero plugin sprawl, strict multi-tenant isolation, fast cached reader pages, and a focused writing experience.
>
> Engineering rules and stack guardrails live in [CLAUDE.md](./CLAUDE.md).

---

## 1. Assumptions & Defaults

These defaults are used to unblock planning and can be revised before scaffolding begins:

| Decision | Default Chosen | Notes |
| --- | --- | --- |
| Product name | `BlogExpo` | Placeholder matching repository name |
| Tenant routing (MVP) | Subdomains: `{slug}.{root-domain}` | Custom domains postponed to post-MVP |
| Multi-site accounts | Enabled | One user can belong to multiple sites with different roles per site (via Better Auth `organization` plugin) |
| Auth methods (MVP) | Email + password (with verification & reset) | OAuth (Google/GitHub) optional post-MVP or if configured |
| Self-serve signup | Open | Rate-limited and email-verified |
| Content storage | Canonical Tiptap JSON + safe server rendering | No raw arbitrary HTML stored as source of truth |
| Storage provider | Provider-agnostic S3-compatible API | e.g., Cloudflare R2, AWS S3, or local MinIO |
| Default package manager | `pnpm` | Matches standard Next.js + monorepo ergonomics |
| Git default branch | `main` | Current empty repo initialized locally on `master`; rename before first push if desired |

---

## 2. User Roles & Permissions

Every tenant-scoped permission belongs to a specific `site_id`. A user's role on Site A confers **zero** access on Site B.

### Role Definitions
- **Site Owner:** Creator (or transferred owner) of a site. Full control over site lifecycle, settings, team membership, content, and media. Each site must always have at least one Owner.
- **Admin:** Trusted teammate managing day-to-day operations, non-Owner members, settings, taxonomy, posts, and media. Cannot delete the site or remove/demote an Owner.
- **Editor:** Editorial lead who can create, edit, review, publish, unpublish, and delete any post, manage categories/tags, and manage site media. Cannot modify site settings or team members.
- **Author:** Writer who can create, edit, and delete their own drafts, upload media for posts, and submit drafts for review. Cannot publish, unpublish, edit/delete others' posts, manage taxonomies, or change settings/members.
- **Reader (Unauthenticated Public Visitor):** Any visitor accessing a tenant site's public subdomain. Can read published posts and public feeds only; has zero access to drafts, admin pages, or other tenants' private data.
- **Platform Super-Admin (Internal Ops, non-tenant UI):** Minimal operational role for abuse takedown and incident response; out of scope for MVP tenant dashboard.

### Permission Matrix (Scoped to Single `site_id`)

| Capability | Owner | Admin | Editor | Author | Reader |
| --- | :---: | :---: | :---: | :---: | :---: |
| Read published posts, RSS, sitemap, public search | Yes | Yes | Yes | Yes | Yes |
| Read site drafts / in-review posts | All | All | All | Own | No |
| Create draft & upload media | Yes | Yes | Yes | Yes | No |
| Edit / delete own drafts | Yes | Yes | Yes | Yes | No |
| Submit own draft for review | Yes | Yes | Yes | Yes | No |
| Edit / delete others' posts | Yes | Yes | Yes | No | No |
| Publish / unpublish / archive posts | Yes | Yes | Yes | No | No |
| Manage categories & tags | Yes | Yes | Yes | No | No |
| Delete any media asset | Yes | Yes | Yes | Own unused | No |
| Invite / remove / change role (`Author`, `Editor`) | Yes | Yes | No | No | No |
| Invite / remove / change role (`Admin`) | Yes | No | No | No | No |
| Transfer ownership / delete site | Yes | No | No | No | No |
| Update site settings (branding, SEO defaults, nav) | Yes | Yes | No | No | No |
| View site audit log | Yes | Yes | No | No | No |

---

## 3. Core User Journeys

### J1 — Independent Writer: Signup to First Published Post (≤ 5 min)
1. Writer opens the platform landing page and clicks **Start writing**.
2. Signs up with email + password (verifies email via confirmation link; in local/dev preview flow is instant or mail-caught).
3. Enters **Site Name** and **Subdomain Slug** (live availability check + safe slug validation) → creates site and becomes **Site Owner**.
4. Lands directly on a clean dashboard with a single prominent **New post** button.
5. Writes title and body in the Tiptap editor, optionally uploads a cover image with alt text, picks/adds a tag or category (optional), and clicks **Publish**.
6. Redirected to the live confirmation with a link to `https://{slug}.{root-domain}/{post-slug}`, immediately readable with SEO metadata and Open Graph preview ready.

*Success criteria:* Zero configuration detours, no plugin/theme wizard, median time from signup to published URL ≤ 5 minutes.

### J2 — Small Team: Invite, Draft, Review, Publish
1. Site Owner opens **Team** → invites a teammate by email with role `Author` or `Editor`.
2. Teammate accepts the invitation (creating an account or signing into an existing one) and sees the site in their **Site Switcher**.
3. `Author` creates a draft, uploads inline images, writes content, and clicks **Submit for review** (cannot publish directly).
4. `Editor` sees the post under **In review**, edits copy, assigns category/tags and SEO excerpt/description, previews via signed preview link if desired, and clicks **Publish**.
5. Audit log records invite, role assignment, status transition, and publish event with actor and timestamp.

*Success criteria:* Direct API/Action attempts by `Author` to publish or edit another author's post return `403`; Owner/Admin removing the member revokes their access immediately on the next request.

### J3 — Public Reader: Fast, Distraction-Free Reading & Discovery
1. Reader opens `https://{slug}.{root-domain}` or a direct post link from search/social media.
2. Page renders server-side/cached HTML with clean typography, optimized cover image (`next/image`), explicit dimensions (no layout shift), author credit, publish date, reading time, and related category/tag links.
3. Reader browses category/tag archives, runs a site-scoped search across published posts, or subscribes via the site's RSS feed.
4. Search engines crawl valid per-site `sitemap.xml`, `robots.txt`, canonical URLs, Open Graph tags, and structured metadata (`Article` JSON-LD).

*Success criteria:* No editor/dashboard JS shipped to the reader, LCP < 2.5s, CLS < 0.1, zero drafts or cross-tenant records ever visible.

### J4 — Media Management
1. Writer/Editor clicks **Insert image** or **Cover image** → client requests a presigned upload URL from the server.
2. Server verifies session, role permission, `site_id`, allowed MIME type (`image/jpeg`, `image/png`, `image/webp`, `image/avif`), and max file size (e.g., 10 MB), then issues a short-lived presigned URL pointing to `sites/{site_id}/media/{uuid}.{ext}`.
3. Client uploads directly to S3-compatible storage and confirms upload; server verifies object metadata and marks the media record active.
4. User sets alt text (prompted clearly for accessibility), inserts image into the post, and can reuse existing site media from the media library picker.
5. Removing an unused asset deletes both the database row and S3 object.

*Success criteria:* Oversized or disallowed file types are rejected; users cannot read or delete media belonging to another `site_id`.

### J5 — Site Deletion & Offboarding
1. Owner opens **Site Settings → Danger Zone → Delete site**.
2. Confirms by typing the exact site slug.
3. Server verifies Owner role, records audit event, removes/marks site inaccessible immediately (public subdomain returns `404`), cleans up tenant database rows and S3 prefix `sites/{site_id}/`, and leaves all other sites unaffected.

---

## 4. MVP Features

In scope for v1.0 launch:

### A. Multi-Tenancy & Routing
- Site creation with unique subdomain slug validation (reserved slugs blocked: `www`, `app`, `admin`, `api`, `auth`, `mail`, `static`, etc.).
- Host-based subdomain resolution (`{slug}.{root-domain}`) serving public blogs cleanly; separate app host for dashboard/auth (with local dev fallback documented at scaffold).
- Site switcher for users belonging to multiple sites.

### B. Auth & Team Management
- Better Auth email/password signup, sign-in, sign-out, email verification, and password reset.
- Site-scoped invitations (expiring single-use tokens), member list, role updates (`Owner`, `Admin`, `Editor`, `Author`), member removal, and ownership transfer.
- Rate limiting on auth and invitation endpoints.

### C. Writing & Content Management
- Focused **Tiptap v3** editor supporting: headings (`H2`–`H4`), paragraphs, bold/italic/underline/strike, links (safe protocols only), bullet/ordered lists, blockquotes, inline code & fenced code blocks, horizontal rule, and images with alt text.
- Post workflow statuses: `draft`, `in_review`, `published`, `archived`.
- Autosave for drafts (debounced, conflict-safe updated timestamp check) + manual save feedback.
- Per-site unique post slugs (editable before publish; clean slug generation from title).
- Excerpt, optional cover image, optional custom SEO title & meta description.
- Signed, expiring **draft preview links** (no public indexing; `X-Robots-Tag: noindex`).
- Canonical Tiptap JSON storage + safe allowlisted server rendering.

### D. Taxonomies & Search
- Per-site categories and tags (CRUD by `Owner`, `Admin`, `Editor`).
- Assign categories/tags to posts; public archive pages per category and tag.
- Site-scoped PostgreSQL full-text search over **published** posts only.

### E. Media Library
- Direct S3-compatible presigned uploads scoped under `sites/{site_id}/`.
- Image allowlist (`jpeg`, `png`, `webp`, `avif`), size limit, server-side key generation, alt text support.
- Simple media library grid (list, copy/insert, edit alt text, delete unused).

### F. Public Blog Experience & SEO
- One fast, clean, responsive, WCAG 2.1 AA default theme (light/dark reader preference respected).
- Minimal site customization: site title, tagline, logo, favicon, accent color, and simple header navigation links (capped list — no drag-and-drop builder).
- Per-site `sitemap.xml`, `robots.txt`, RSS 2.0 feed, canonical URLs, Open Graph/Twitter meta tags, and basic `Article` JSON-LD.

### G. Security, Audit & Operations
- Zod validation on every server input and env var.
- Centralized RBAC (`requirePermission`) on every mutation and non-public read.
- `site_id` scoping on every query + PostgreSQL RLS defense-in-depth + cache key scoping.
- Append-only site audit log (membership, role changes, settings, publish/unpublish/delete, site deletion).
- Baseline security headers (CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, `frame-ancestors`).
- Structured error handling + health check endpoint.

---

## 5. Features Postponed (Out of Scope for MVP)

Deferred intentionally to keep v1.0 fast to ship, simple to operate, and small in attack surface:

| Feature | Reason Postponed |
| --- | --- |
| Custom domains & automated TLS | Adds DNS verification, certificate lifecycle, and edge-host routing complexity |
| Comments & moderation | Requires spam/abuse filtering, notifications, and moderation UI |
| Email newsletters & subscriber lists | Adds ESP integration, deliverability, unsubscribe compliance, and queue workers |
| Paid memberships, paywalls & billing (Stripe) | Not needed to validate core writing/team publishing experience |
| Plugin system / third-party scripts / raw HTML-CSS theme editor | Directly conflicts with "simpler and safer than WordPress" security goal |
| Multiple themes & drag-and-drop page builder | One great, fast default theme beats maintaining many fragile layouts in MVP |
| Scheduled publishing & background job queue | Adds cron/worker reliability burden; manual Publish covers MVP |
| Full revision history & real-time multiplayer editing (CRDT/Yjs) | Major storage and conflict-resolution scope; basic autosave + conflict check suffices |
| Built-in traffic analytics dashboard | Avoids heavy ingestion/privacy complexity; can integrate privacy-friendly external analytics later |
| Public REST/GraphQL API & webhooks | Expand surface area only after core internal data model stabilizes |
| Importers (WordPress / Ghost / Markdown / Substack) | High-value v1.1 growth feature, not required for v1.0 publishing loop |
| AI writing / SEO assistant | Adds cost, latency, and vendor coupling unrelated to core reliability |
| Multi-language content variants (i18n) | Complex slug/routing/locale model; revisit after English MVP launch |
| 2FA / Enterprise SSO (SAML/OIDC) | Important for larger orgs post-MVP; email verification + strong rate limiting first |
| Optional Author self-publish site toggle | Simple future setting if teams request it |

---

## 6. Measurable Targets

### Performance (Public Reader Pages)
| Metric | Target | Measurement Method |
| --- | --- | --- |
| **LCP** (Largest Contentful Paint) | **< 2.5s** (p75 field / mobile 4G); aim **< 1.5s** lab | Lighthouse CI (mobile preset) + Web Vitals field monitoring |
| **INP** (Interaction to Next Paint) | **< 200ms** (p75) | Web Vitals field monitoring / Playwright performance checks |
| **CLS** (Cumulative Layout Shift) | **< 0.1** (p75) | Lighthouse CI + Web Vitals field monitoring |
| **TTFB** (Time to First Byte) | **< 300ms** cached (p75); **< 600ms** uncached | Synthetic HTTP probes against staging/prod |
| **Public article JS bundle** | **≤ 100 KB** gzipped (zero Tiptap/admin JS) | Next.js build bundle analyzer in CI |

### Onboarding & Simplicity
| Metric | Target | Measurement Method |
| --- | --- | --- |
| **Time to first published post** | **≤ 5 minutes** (median from signup start to live public URL) | Timed usability test (≥ 5 new writers, no docs/coaching) |
| **Clicks to start a post** | **≤ 3 clicks** from dashboard landing | Playwright UX check / product review |
| **Clicks to publish a draft** | **≤ 2 clicks** from editor | Playwright UX check / product review |
| **Setup steps before SEO-ready blog** | **0 plugins, 0 theme wizards** | Feature review against MVP checklist |

### Security & Multi-Tenant Safety
| Metric | Target | Measurement Method |
| --- | --- | --- |
| **Cross-tenant data leaks** | **0** | Automated cross-tenant isolation integration suite (100% pass rate on every PR) |
| **Mutations with Zod + RBAC + `site_id`** | **100%** | Code review checklist + negative integration tests (`401`/`403`) |
| **Critical/high known vulnerabilities** | **0** | `pnpm audit` + dependency checks in CI |
| **Hardcoded secrets in repo** | **0** | Automated secret scanner in CI |
| **Security headers** | CSP + standard headers present; **A** baseline | Automated response-header check on deployed public site |

### Quality, Reliability & Accessibility
| Metric | Target | Measurement Method |
| --- | --- | --- |
| **Feature test coverage** | **100%** of MVP features have automated tests (unit + integration; E2E for J1–J5) | Vitest + Playwright CI gate |
| **Accessibility** | **WCAG 2.1 AA** (0 critical/serious `axe` violations) | Automated Playwright + `axe` checks on public pages & editor shell |
| **Availability (post-launch)** | **≥ 99.9%** monthly uptime for public blog reads | External uptime monitor |
| **Server error rate** | **< 0.5%** HTTP 5xx responses | Structured server logging / error tracking |

---

## 7. Open Decisions Before Production Launch

These do not block initial scaffolding, but must be finalized before deploying publicly:

1. **Hosting & PostgreSQL provider:** e.g., Vercel + Neon/Supabase, Railway, or self-hosted Docker + managed Postgres.
2. **S3 provider & CDN domain:** Cloudflare R2, AWS S3 + CloudFront, or alternative S3-compatible host + image optimization pipeline.
3. **Transactional email provider:** Resend, Postmark, or SES (needed for email verification, password reset, and team invites).
4. **Rate-limiting backend:** Redis/Upstash vs PostgreSQL-backed limiter for auth and upload endpoints.
5. **Backup & recovery targets:** Automated Postgres backup cadence, RPO/RTO targets, and restore drill schedule.
6. **Abuse & moderation policy:** Terms, spam-site reporting flow, and takedown procedure for public subdomains.
