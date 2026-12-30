import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { buildSeedData } from "./seed-data";

config({ path: ".env.local" });
config({ path: ".env" });

async function seed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env before running pnpm db:seed.",
    );
  }

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle({ client, schema });
  const data = buildSeedData(new Date());

  try {
    await db.transaction(async (tx) => {
      await tx.insert(schema.user).values(data.users).onConflictDoNothing();
      await tx.insert(schema.sites).values(data.sites).onConflictDoNothing();
      await tx
        .insert(schema.siteMembers)
        .values(data.memberships)
        .onConflictDoNothing();
      await tx.insert(schema.media).values(data.media).onConflictDoNothing();
      await tx.insert(schema.posts).values(data.posts).onConflictDoNothing();
      await tx.insert(schema.pages).values(data.pages).onConflictDoNothing();
      await tx
        .insert(schema.revisions)
        .values(data.revisions)
        .onConflictDoNothing();
      await tx
        .insert(schema.categories)
        .values(data.categories)
        .onConflictDoNothing();
      await tx
        .insert(schema.postCategories)
        .values(data.postCategories)
        .onConflictDoNothing();
      await tx.insert(schema.tags).values(data.tags).onConflictDoNothing();
      await tx
        .insert(schema.postTags)
        .values(data.postTags)
        .onConflictDoNothing();
      await tx
        .insert(schema.comments)
        .values(data.comments)
        .onConflictDoNothing();
      await tx
        .insert(schema.subscribers)
        .values(data.subscribers)
        .onConflictDoNothing();
      await tx
        .insert(schema.redirects)
        .values(data.redirects)
        .onConflictDoNothing();
    });

    console.log("Seed completed (idempotent):", {
      users: data.users.length,
      sites: data.sites.length,
      memberships: data.memberships.length,
      media: data.media.length,
      posts: data.posts.length,
      pages: data.pages.length,
      revisions: data.revisions.length,
      categories: data.categories.length,
      tags: data.tags.length,
      comments: data.comments.length,
      subscribers: data.subscribers.length,
      redirects: data.redirects.length,
    });
    console.log(
      "Note: seeded user rows have no password credentials so no secrets are stored in code. Use /sign-up to test interactive login.",
    );
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
