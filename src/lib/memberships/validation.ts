import { z } from "zod";

export const MEMBERSHIP_STATUSES = [
  "incomplete",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
] as const;

export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const SUPPORTED_CURRENCIES = ["usd", "eur", "gbp", "inr"] as const;
export const PLAN_INTERVALS = ["month", "year"] as const;

export const upsertMembershipPlanSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Plan name must be at least 2 characters")
      .max(80, "Plan name must be 80 characters or fewer"),
    description: z.string().trim().max(300).optional(),
    priceCents: z
      .number()
      .int("Price must be a whole minor unit (cents/paise)")
      .min(100, "Minimum price is 100 minor units")
      .max(500_000, "Price exceeds maximum allowed limit"),
    currency: z.enum(SUPPORTED_CURRENCIES).default("usd"),
    interval: z.enum(PLAN_INTERVALS).default("month"),
    stripePriceId: z
      .string()
      .trim()
      .regex(/^price_[A-Za-z0-9_]+$/, "Must start with price_")
      .optional()
      .nullable(),
    isActive: z.boolean().default(false),
  })
  .strict();

export type UpsertMembershipPlanInput = z.infer<
  typeof upsertMembershipPlanSchema
>;

export const stripeWebhookEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    object: z.record(z.string(), z.unknown()),
  }),
});

export type StripeWebhookEventPayload = z.infer<
  typeof stripeWebhookEventSchema
>;

export function isMembershipStatus(value: string): value is MembershipStatus {
  return (MEMBERSHIP_STATUSES as readonly string[]).includes(value);
}

export function formatMembershipPrice(
  priceCents: number,
  currency: string,
  interval: string,
): string {
  const amount = (priceCents / 100).toFixed(2);
  const symbol =
    currency === "usd"
      ? "$"
      : currency === "eur"
        ? "€"
        : currency === "gbp"
          ? "£"
          : currency === "inr"
            ? "₹"
            : `${currency.toUpperCase()} `;
  return `${symbol}${amount}/${interval}`;
}
