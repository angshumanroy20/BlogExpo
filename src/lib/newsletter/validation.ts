import { z } from "zod";

export const subscribeSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Enter a valid email address").max(254)),
    name: z
      .string()
      .trim()
      .max(80, "Name must be 80 characters or fewer")
      .optional(),
    // Honeypot field — humans leave empty.
    website: z.string().max(200).optional(),
  })
  .strict();

export type SubscribeInput = z.infer<typeof subscribeSchema>;

export const opaqueTokenSchema = z
  .string()
  .trim()
  .min(20, "Invalid token")
  .max(128, "Invalid token")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid token format");

export const sendNewsletterSchema = z
  .object({
    subject: z
      .string()
      .trim()
      .min(1, "Subject is required")
      .max(160, "Subject must be 160 characters or fewer")
      .optional(),
  })
  .strict();

export type SendNewsletterInput = z.infer<typeof sendNewsletterSchema>;
