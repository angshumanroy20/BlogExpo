import "server-only";
import { z } from "zod";

const postgresUrlSchema = z
  .string()
  .min(1, "DATABASE_URL is required")
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return (
          parsed.protocol === "postgres:" || parsed.protocol === "postgresql:"
        );
      } catch {
        return false;
      }
    },
    { message: "DATABASE_URL must be a valid postgres:// or postgresql:// URL" },
  );

const httpUrlSchema = z
  .string()
  .min(1)
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https://" },
  );

const optionalNonEmpty = z
  .string()
  .trim()
  .transform((value) => (value.length > 0 ? value : undefined))
  .optional();

const booleanFlagSchema = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1")
  .optional();

export const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DATABASE_URL: postgresUrlSchema,
    APP_URL: httpUrlSchema.default("http://localhost:3000"),
    ROOT_DOMAIN: z.string().min(1).default("localhost:3000"),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: httpUrlSchema.optional(),
    EMAIL_VERIFICATION_REQUIRED: booleanFlagSchema,
    GOOGLE_CLIENT_ID: optionalNonEmpty,
    GOOGLE_CLIENT_SECRET: optionalNonEmpty,
    RESEND_API_KEY: optionalNonEmpty,
    EMAIL_FROM: z
      .string()
      .trim()
      .transform((value) => (value.length > 0 ? value : undefined))
      .optional(),
  })
  .superRefine((env, ctx) => {
    const hasGoogleId = Boolean(env.GOOGLE_CLIENT_ID);
    const hasGoogleSecret = Boolean(env.GOOGLE_CLIENT_SECRET);
    if (hasGoogleId !== hasGoogleSecret) {
      ctx.addIssue({
        code: "custom",
        path: [hasGoogleId ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID"],
        message:
          "Both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together",
      });
    }

    const hasResendKey = Boolean(env.RESEND_API_KEY);
    const hasEmailFrom = Boolean(env.EMAIL_FROM);
    if (hasResendKey !== hasEmailFrom) {
      ctx.addIssue({
        code: "custom",
        path: [hasResendKey ? "EMAIL_FROM" : "RESEND_API_KEY"],
        message: "Both RESEND_API_KEY and EMAIL_FROM must be set together",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseEnv(rawEnv: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(rawEnv);

  if (!result.success) {
    const fieldErrors = z.flattenError(result.error).fieldErrors;
    throw new Error(
      `Invalid server environment variables: ${JSON.stringify(fieldErrors)}`,
    );
  }

  return result.data;
}

let cachedEnv: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCacheForTesting(): void {
  cachedEnv = null;
}

export function isGoogleAuthConfigured(env: ServerEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function isEmailVerificationRequired(env: ServerEnv): boolean {
  if (env.EMAIL_VERIFICATION_REQUIRED !== undefined) {
    return env.EMAIL_VERIFICATION_REQUIRED;
  }
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);
}
