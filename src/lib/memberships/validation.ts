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

export const SUPPORTED_CURRENCIES = [
  "inr",
  "usd",
  "eur",
  "gbp",
  "sgd",
  "aed",
] as const;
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
      .int("Price must be a whole minor unit (paise/cents)")
      .min(100, "Minimum price is 100 minor units")
      .max(10_000_000, "Price exceeds maximum allowed limit"),
    currency: z.enum(SUPPORTED_CURRENCIES).default("inr"),
    interval: z.enum(PLAN_INTERVALS).default("month"),
    razorpayPlanId: z
      .string()
      .trim()
      .regex(/^plan_[A-Za-z0-9]+$/, "Razorpay Plan ID must start with plan_")
      .optional()
      .nullable(),
    isActive: z.boolean().default(false),
  })
  .strict();

export type UpsertMembershipPlanInput = z.infer<
  typeof upsertMembershipPlanSchema
>;

export const razorpayWebhookEventSchema = z.object({
  event: z.string().min(1),
  payload: z
    .object({
      subscription: z
        .object({
          entity: z.record(z.string(), z.unknown()),
        })
        .optional(),
      payment: z
        .object({
          entity: z.record(z.string(), z.unknown()),
        })
        .optional(),
    })
    .passthrough(),
});

export type RazorpayWebhookEventPayload = z.infer<
  typeof razorpayWebhookEventSchema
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
    currency === "inr"
      ? "₹"
      : currency === "usd"
        ? "$"
        : currency === "eur"
          ? "€"
          : currency === "gbp"
            ? "£"
            : `${currency.toUpperCase()} `;
  return `${symbol}${amount}/${interval}`;
}
