import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Root tenant table. Every tenant-owned table added later must reference
 * `sites.id` via a non-null `site_id` foreign key and scope all queries by it.
 */
export const sites = pgTable("sites", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type Site = typeof sites.$inferSelect;
export type NewSite = typeof sites.$inferInsert;
