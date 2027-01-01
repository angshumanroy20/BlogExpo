import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  ImportItemMap,
  ImportReportEntry,
  ImportStats,
  NormalizedWxrBundle,
} from "@/lib/import/types";
import type { TiptapDoc } from "@/lib/posts/content";
import type { SiteThemeConfig } from "@/lib/themes/contract";

/**
 * Better Auth core tables (UUID primary keys, UTC timestamptz).
 */
export const user = pgTable("user", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: uuid("active_organization_id"),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

/**
 * Better Auth optional two-factor authentication (TOTP + backup codes).
 */
export const twoFactor = pgTable(
  "two_factor",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(false).notNull(),
    failedVerificationCount: integer("failed_verification_count")
      .default(0)
      .notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (table) => [index("two_factor_user_id_idx").on(table.userId)],
);

/**
 * Root tenant table (also mapped to Better Auth `organization` model).
 * Every tenant-owned table references `sites.id` via a non-null `site_id` FK.
 */
export interface MediaVariantRecord {
  width: number;
  height: number;
  storageKey: string;
  sizeBytes: number;
  mimeType: "image/webp";
}

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    logo: text("logo"),
    metadata: text("metadata"),
    tagline: text("tagline"),
    accentColor: text("accent_color").default("#18181b"),
    themeConfig: jsonb("theme_config").$type<SiteThemeConfig>(),
    storageLimitBytes: bigint("storage_limit_bytes", { mode: "number" })
      .notNull()
      .default(104_857_600),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "sites_storage_limit_positive_check",
      sql`${table.storageLimitBytes} > 0`,
    ),
  ],
);

/**
 * Site memberships (mapped to Better Auth `member` model).
 */
export const siteMembers = pgTable(
  "site_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("site_members_site_user_uidx").on(
      table.organizationId,
      table.userId,
    ),
    index("site_members_user_id_idx").on(table.userId),
    check(
      "site_members_role_check",
      sql`${table.role} IN ('owner', 'admin', 'editor', 'author')`,
    ),
  ],
);

/**
 * Site invitations (mapped to Better Auth `invitation` model).
 */
export const siteInvitations = pgTable(
  "site_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("site_invitations_site_email_idx").on(
      table.organizationId,
      table.email,
    ),
  ],
);

/**
 * Database-backed rate limit table for Better Auth endpoints.
 */
export const rateLimit = pgTable("rate_limit", {
  id: text("id")
    .default(sql`gen_random_uuid()::text`)
    .primaryKey(),
  key: text("key").notNull().unique(),
  count: bigint("count", { mode: "number" }).notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Append-only per-site audit log for sensitive mutations.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("audit_logs_site_created_idx").on(table.siteId, table.createdAt),
  ],
);

/**
 * Tenant-scoped uploaded media assets (S3 keys scoped under sites/{site_id}/...).
 */
export const media = pgTable(
  "media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    storageKey: text("storage_key").notNull(),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    totalSizeBytes: bigint("total_size_bytes", { mode: "number" })
      .notNull()
      .default(0),
    width: integer("width"),
    height: integer("height"),
    variants: jsonb("variants")
      .$type<MediaVariantRecord[]>()
      .notNull()
      .default([]),
    altText: text("alt_text").notNull().default(""),
    status: text("status").notNull().default("pending"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("media_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("media_storage_key_uidx").on(table.storageKey),
    index("media_site_status_created_idx").on(
      table.siteId,
      table.status,
      table.createdAt,
    ),
    check(
      "media_status_check",
      sql`${table.status} IN ('pending', 'ready', 'failed')`,
    ),
    check("media_size_positive_check", sql`${table.sizeBytes} > 0`),
    check(
      "media_mime_check",
      sql`${table.mimeType} IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')`,
    ),
  ],
);

/**
 * Tenant-scoped blog posts storing canonical validated Tiptap JSON.
 */
export const posts = pgTable(
  "posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    excerpt: text("excerpt"),
    contentJson: jsonb("content_json").$type<TiptapDoc>().notNull(),
    status: text("status").notNull().default("draft"),
    coverMediaId: uuid("cover_media_id"),
    coverImageUrl: text("cover_image_url"),
    coverImageAlt: text("cover_image_alt"),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    canonicalUrl: text("canonical_url"),
    ogImageMediaId: uuid("og_image_media_id"),
    noIndex: boolean("no_index").notNull().default(false),
    isPaid: boolean("is_paid").notNull().default(false),
    readingTimeMinutes: integer("reading_time_minutes").notNull().default(1),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("posts_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("posts_site_slug_active_uidx")
      .on(table.siteId, table.slug)
      .where(sql`${table.deletedAt} IS NULL`),
    index("posts_site_status_published_idx")
      .on(table.siteId, table.status, table.publishedAt)
      .where(sql`${table.deletedAt} IS NULL`),
    index("posts_site_scheduled_idx")
      .on(table.status, table.scheduledAt)
      .where(sql`${table.status} = 'scheduled' AND ${table.deletedAt} IS NULL`),
    index("posts_site_author_idx").on(table.siteId, table.authorId),
    index("posts_search_tsv_idx")
      .using(
        "gin",
        sql`to_tsvector('english', coalesce(${table.title}, '') || ' ' || coalesce(${table.excerpt}, ''))`,
      )
      .where(sql`${table.deletedAt} IS NULL`),
    foreignKey({
      columns: [table.siteId, table.coverMediaId],
      foreignColumns: [media.siteId, media.id],
      name: "posts_site_cover_media_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.siteId, table.ogImageMediaId],
      foreignColumns: [media.siteId, media.id],
      name: "posts_site_og_media_fk",
    }).onDelete("set null"),
    check(
      "posts_status_check",
      sql`${table.status} IN ('draft', 'in_review', 'scheduled', 'published', 'archived')`,
    ),
    check(
      "posts_scheduled_at_check",
      sql`${table.status} <> 'scheduled' OR ${table.scheduledAt} IS NOT NULL`,
    ),
    check(
      "posts_published_at_check",
      sql`${table.status} <> 'published' OR ${table.publishedAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Tenant-scoped static pages (About, Contact, Terms, Privacy).
 */
export const pages = pgTable(
  "pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    contentJson: jsonb("content_json").$type<TiptapDoc>().notNull(),
    status: text("status").notNull().default("draft"),
    coverMediaId: uuid("cover_media_id"),
    showInNav: boolean("show_in_nav").notNull().default(false),
    navOrder: integer("nav_order").notNull().default(0),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    canonicalUrl: text("canonical_url"),
    noIndex: boolean("no_index").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("pages_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("pages_site_slug_active_uidx")
      .on(table.siteId, table.slug)
      .where(sql`${table.deletedAt} IS NULL`),
    index("pages_site_nav_idx").on(
      table.siteId,
      table.showInNav,
      table.navOrder,
    ),
    index("pages_site_status_idx").on(table.siteId, table.status),
    foreignKey({
      columns: [table.siteId, table.coverMediaId],
      foreignColumns: [media.siteId, media.id],
      name: "pages_site_cover_media_fk",
    }).onDelete("set null"),
    check(
      "pages_status_check",
      sql`${table.status} IN ('draft', 'published', 'archived')`,
    ),
  ],
);

/**
 * Revisions for posts and pages with composite tenant-scoped FKs.
 */
export const revisions = pgTable(
  "revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id"),
    pageId: uuid("page_id"),
    version: integer("version").notNull(),
    editorUserId: uuid("editor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    excerpt: text("excerpt"),
    contentJson: jsonb("content_json").$type<TiptapDoc>().notNull(),
    changeSummary: text("change_summary"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("revisions_site_post_version_uidx")
      .on(table.siteId, table.postId, table.version)
      .where(sql`${table.postId} IS NOT NULL`),
    uniqueIndex("revisions_site_page_version_uidx")
      .on(table.siteId, table.pageId, table.version)
      .where(sql`${table.pageId} IS NOT NULL`),
    index("revisions_site_post_created_idx").on(
      table.siteId,
      table.postId,
      table.createdAt,
    ),
    index("revisions_site_page_created_idx").on(
      table.siteId,
      table.pageId,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "revisions_site_post_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.siteId, table.pageId],
      foreignColumns: [pages.siteId, pages.id],
      name: "revisions_site_page_fk",
    }).onDelete("cascade"),
    check(
      "revisions_exactly_one_target_check",
      sql`(CASE WHEN ${table.postId} IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN ${table.pageId} IS NOT NULL THEN 1 ELSE 0 END) = 1`,
    ),
    check("revisions_version_positive_check", sql`${table.version} >= 1`),
  ],
);

/**
 * Per-site categories and post_categories join table.
 */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("categories_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("categories_site_slug_uidx").on(table.siteId, table.slug),
    index("categories_site_parent_idx").on(table.siteId, table.parentId),
  ],
);

export const postCategories = pgTable(
  "post_categories",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    categoryId: uuid("category_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.postId, table.categoryId] }),
    index("post_categories_site_category_idx").on(
      table.siteId,
      table.categoryId,
    ),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "post_categories_site_post_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.siteId, table.categoryId],
      foreignColumns: [categories.siteId, categories.id],
      name: "post_categories_site_category_fk",
    }).onDelete("cascade"),
  ],
);

/**
 * Per-site tags and post_tags join table.
 */
export const tags = pgTable(
  "tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("tags_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("tags_site_slug_uidx").on(table.siteId, table.slug),
  ],
);

export const postTags = pgTable(
  "post_tags",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    tagId: uuid("tag_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.postId, table.tagId] }),
    index("post_tags_site_tag_idx").on(table.siteId, table.tagId),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "post_tags_site_post_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.siteId, table.tagId],
      foreignColumns: [tags.siteId, tags.id],
      name: "post_tags_site_tag_fk",
    }).onDelete("cascade"),
  ],
);

/**
 * Plain-text comments on posts (schema-ready; UI postponed in SPEC.md).
 */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, {
      onDelete: "cascade",
    }),
    authorUserId: uuid("author_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    authorName: text("author_name").notNull(),
    authorEmail: text("author_email"),
    body: text("body").notNull(),
    status: text("status").notNull().default("pending"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("comments_site_post_status_created_idx")
      .on(table.siteId, table.postId, table.status, table.createdAt)
      .where(sql`${table.deletedAt} IS NULL`),
    index("comments_site_status_created_idx").on(
      table.siteId,
      table.status,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "comments_site_post_fk",
    }).onDelete("cascade"),
    check(
      "comments_status_check",
      sql`${table.status} IN ('pending', 'approved', 'spam')`,
    ),
  ],
);

/**
 * Newsletter subscribers storing hashed tokens only (schema-ready; UI postponed in SPEC.md).
 */
export const subscribers = pgTable(
  "subscribers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    status: text("status").notNull().default("pending"),
    verificationTokenHash: text("verification_token_hash"),
    unsubscribeTokenHash: text("unsubscribe_token_hash").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("subscribers_site_email_uidx").on(table.siteId, table.email),
    index("subscribers_site_status_idx").on(table.siteId, table.status),
    check(
      "subscribers_status_check",
      sql`${table.status} IN ('pending', 'active', 'unsubscribed', 'bounced')`,
    ),
  ],
);

/**
 * Per-site HTTP redirects for SEO-safe slug migrations.
 */
export const redirects = pgTable(
  "redirects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    fromPath: text("from_path").notNull(),
    toPath: text("to_path").notNull(),
    statusCode: integer("status_code").notNull().default(301),
    hitCount: bigint("hit_count", { mode: "number" }).notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("redirects_site_from_path_uidx").on(
      table.siteId,
      table.fromPath,
    ),
    index("redirects_site_active_idx").on(table.siteId, table.isActive),
    check(
      "redirects_status_code_check",
      sql`${table.statusCode} IN (301, 302, 307, 308)`,
    ),
    check("redirects_from_path_slash_check", sql`${table.fromPath} LIKE '/%'`),
  ],
);

/**
 * Per-site custom domains with DNS TXT ownership verification and SSL state.
 */
export const siteDomains = pgTable(
  "site_domains",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull().unique(),
    isPrimary: boolean("is_primary").notNull().default(false),
    verificationToken: text("verification_token").notNull(),
    status: text("status").notNull().default("pending_verification"),
    sslStatus: text("ssl_status").notNull().default("pending"),
    sslProvider: text("ssl_provider").notNull().default("manual"),
    providerDomainId: text("provider_domain_id"),
    lastError: text("last_error"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("site_domains_site_status_idx").on(table.siteId, table.status),
    check(
      "site_domains_status_check",
      sql`${table.status} IN ('pending_verification', 'verified', 'active', 'failed')`,
    ),
    check(
      "site_domains_ssl_status_check",
      sql`${table.sslStatus} IN ('pending', 'provisioning', 'active', 'error', 'manual')`,
    ),
    check(
      "site_domains_ssl_provider_check",
      sql`${table.sslProvider} IN ('vercel', 'cloudflare', 'manual')`,
    ),
  ],
);

/**
 * Newsletter campaigns — unique (site_id, post_id) guarantees a post is never queued or sent twice.
 */
export const newsletterCampaigns = pgTable(
  "newsletter_campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    subject: text("subject").notNull(),
    status: text("status").notNull().default("queued"),
    totalRecipients: integer("total_recipients").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("newsletter_campaigns_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("newsletter_campaigns_site_post_uidx").on(
      table.siteId,
      table.postId,
    ),
    index("newsletter_campaigns_site_status_idx").on(
      table.siteId,
      table.status,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "newsletter_campaigns_site_post_fk",
    }).onDelete("cascade"),
    check(
      "newsletter_campaigns_status_check",
      sql`${table.status} IN ('queued', 'processing', 'sent', 'failed')`,
    ),
  ],
);

/**
 * Per-recipient newsletter delivery ledger enforcing exactly-once sends per campaign & subscriber.
 */
export const newsletterDeliveries = pgTable(
  "newsletter_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id").notNull(),
    subscriberId: uuid("subscriber_id")
      .notNull()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("newsletter_deliveries_campaign_subscriber_uidx").on(
      table.campaignId,
      table.subscriberId,
    ),
    index("newsletter_deliveries_pending_idx")
      .on(table.status, table.createdAt)
      .where(sql`${table.status} = 'pending'`),
    index("newsletter_deliveries_site_campaign_idx").on(
      table.siteId,
      table.campaignId,
      table.status,
    ),
    foreignKey({
      columns: [table.siteId, table.campaignId],
      foreignColumns: [newsletterCampaigns.siteId, newsletterCampaigns.id],
      name: "newsletter_deliveries_site_campaign_fk",
    }).onDelete("cascade"),
    check(
      "newsletter_deliveries_status_check",
      sql`${table.status} IN ('pending', 'sending', 'sent', 'failed')`,
    ),
  ],
);

/**
 * Per-site paid membership plan configuration (Stripe).
 */
export const membershipPlans = pgTable(
  "membership_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    interval: text("interval").notNull().default("month"),
    stripeProductId: text("stripe_product_id"),
    stripePriceId: text("stripe_price_id"),
    razorpayPlanId: text("razorpay_plan_id"),
    isActive: boolean("is_active").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("membership_plans_site_id_id_uidx").on(table.siteId, table.id),
    uniqueIndex("membership_plans_site_uidx").on(table.siteId),
    check("membership_plans_price_positive_check", sql`${table.priceCents} > 0`),
    check(
      "membership_plans_interval_check",
      sql`${table.interval} IN ('month', 'year')`,
    ),
    check(
      "membership_plans_currency_len_check",
      sql`char_length(${table.currency}) = 3`,
    ),
  ],
);

/**
 * Per-site paid reader memberships synced exclusively via verified Stripe webhooks.
 */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    planId: uuid("plan_id"),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    razorpayCustomerId: text("razorpay_customer_id"),
    razorpaySubscriptionId: text("razorpay_subscription_id"),
    status: text("status").notNull().default("incomplete"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("memberships_site_user_uidx").on(table.siteId, table.userId),
    uniqueIndex("memberships_stripe_subscription_uidx")
      .on(table.stripeSubscriptionId)
      .where(sql`${table.stripeSubscriptionId} IS NOT NULL`),
    uniqueIndex("memberships_razorpay_subscription_uidx")
      .on(table.razorpaySubscriptionId)
      .where(sql`${table.razorpaySubscriptionId} IS NOT NULL`),
    index("memberships_site_status_idx").on(table.siteId, table.status),
    foreignKey({
      columns: [table.siteId, table.planId],
      foreignColumns: [membershipPlans.siteId, membershipPlans.id],
      name: "memberships_site_plan_fk",
    }).onDelete("set null"),
    check(
      "memberships_status_check",
      sql`${table.status} IN ('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'unpaid')`,
    ),
  ],
);

/**
 * Provider-agnostic payment webhook event idempotency ledger (Razorpay, etc.).
 */
export const paymentWebhookEvents = pgTable(
  "payment_webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("payment_webhook_events_provider_event_uidx").on(
      table.provider,
      table.eventId,
    ),
  ],
);

/**
 * Stripe webhook event idempotency ledger (legacy).
 */
export const stripeWebhookEvents = pgTable("stripe_webhook_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  stripeEventId: text("stripe_event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
  processedAt: timestamp("processed_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Privacy-friendly daily aggregated analytics (zero cookies, zero IP addresses,
 * zero user agents, referrer stripped to external hostname only).
 */
export const pageViewsDaily = pgTable(
  "page_views_daily",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: uuid("post_id"),
    path: text("path").notNull(),
    viewDate: date("view_date").notNull(),
    referrerHost: text("referrer_host").notNull().default(""),
    views: bigint("views", { mode: "number" }).notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("page_views_daily_bucket_uidx").on(
      table.siteId,
      table.path,
      table.viewDate,
      table.referrerHost,
    ),
    index("page_views_daily_site_date_idx").on(table.siteId, table.viewDate),
    index("page_views_daily_site_post_date_idx")
      .on(table.siteId, table.postId, table.viewDate)
      .where(sql`${table.postId} IS NOT NULL`),
    foreignKey({
      columns: [table.siteId, table.postId],
      foreignColumns: [posts.siteId, posts.id],
      name: "page_views_daily_site_post_fk",
    }).onDelete("cascade"),
    check("page_views_daily_non_negative_check", sql`${table.views} >= 0`),
  ],
);

/**
 * Resumable WordPress WXR import jobs with structured conversion report.
 */
export const importJobs = pgTable(
  "import_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    sourceFilename: text("source_filename").notNull(),
    status: text("status").notNull().default("queued"),
    totalItems: integer("total_items").notNull().default(0),
    processedItems: integer("processed_items").notNull().default(0),
    cursorIndex: integer("cursor_index").notNull().default(0),
    payloadJson: jsonb("payload_json").$type<NormalizedWxrBundle>().notNull(),
    itemMapJson: jsonb("item_map_json")
      .$type<ImportItemMap>()
      .notNull()
      .default({
        categoryIds: {},
        tagIds: {},
        attachmentUrls: {},
        postIds: {},
        commentIds: {},
      }),
    statsJson: jsonb("stats_json")
      .$type<ImportStats>()
      .notNull()
      .default({
        postsImported: 0,
        pagesImported: 0,
        categoriesImported: 0,
        tagsImported: 0,
        commentsImported: 0,
        imagesImported: 0,
        redirectsCreated: 0,
        skipped: 0,
      }),
    reportJson: jsonb("report_json")
      .$type<ImportReportEntry[]>()
      .notNull()
      .default([]),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("import_jobs_site_created_idx").on(table.siteId, table.createdAt),
    index("import_jobs_status_idx").on(table.status, table.updatedAt),
    check(
      "import_jobs_status_check",
      sql`${table.status} IN ('queued', 'processing', 'paused', 'completed', 'failed')`,
    ),
  ],
);

/**
 * Server-side AI writing assistant usage ledger for per-user daily limits
 * and cost tracking (zero draft bodies or secrets stored).
 */
export const aiUsageLogs = pgTable(
  "ai_usage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    status: text("status").notNull().default("succeeded"),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    estimatedCostMicrousd: integer("estimated_cost_microusd")
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ai_usage_logs_site_user_created_idx").on(
      table.siteId,
      table.userId,
      table.createdAt,
    ),
    index("ai_usage_logs_user_created_idx").on(table.userId, table.createdAt),
    index("ai_usage_logs_site_created_idx").on(table.siteId, table.createdAt),
    check(
      "ai_usage_logs_feature_check",
      sql`${table.feature} IN ('title_ideas', 'outline', 'grammar_fixes', 'meta_description', 'alt_text')`,
    ),
    check(
      "ai_usage_logs_status_check",
      sql`${table.status} IN ('succeeded', 'failed')`,
    ),
    check(
      "ai_usage_logs_prompt_tokens_nonneg_check",
      sql`${table.promptTokens} >= 0`,
    ),
    check(
      "ai_usage_logs_completion_tokens_nonneg_check",
      sql`${table.completionTokens} >= 0`,
    ),
    check(
      "ai_usage_logs_cost_nonneg_check",
      sql`${table.estimatedCostMicrousd} >= 0`,
    ),
  ],
);

export type User = typeof user.$inferSelect;
export type AiUsageLog = typeof aiUsageLogs.$inferSelect;
export type TwoFactor = typeof twoFactor.$inferSelect;
export type Site = typeof sites.$inferSelect;
export type NewSite = typeof sites.$inferInsert;
export type SiteDomain = typeof siteDomains.$inferSelect;
export type NewsletterCampaign = typeof newsletterCampaigns.$inferSelect;
export type NewsletterDelivery = typeof newsletterDeliveries.$inferSelect;
export type MembershipPlan = typeof membershipPlans.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type PaymentWebhookEvent = typeof paymentWebhookEvents.$inferSelect;
export type StripeWebhookEvent = typeof stripeWebhookEvents.$inferSelect;
export type PageViewDaily = typeof pageViewsDaily.$inferSelect;
export type ImportJob = typeof importJobs.$inferSelect;
export type SiteMember = typeof siteMembers.$inferSelect;
export type SiteInvitation = typeof siteInvitations.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type Media = typeof media.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type NewPost = typeof posts.$inferInsert;
export type Page = typeof pages.$inferSelect;
export type Revision = typeof revisions.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type Subscriber = typeof subscribers.$inferSelect;
export type Redirect = typeof redirects.$inferSelect;
