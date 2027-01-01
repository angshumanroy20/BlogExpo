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

const optionalPositiveInt = z
  .string()
  .trim()
  .transform((value) => (value.length > 0 ? Number.parseInt(value, 10) : undefined))
  .refine(
    (value) => value === undefined || (Number.isInteger(value) && value > 0),
    { message: "Must be a positive integer" },
  )
  .optional();

const optionalNonNegativeNumber = z
  .string()
  .trim()
  .transform((value) => (value.length > 0 ? Number(value) : undefined))
  .refine(
    (value) =>
      value === undefined || (Number.isFinite(value) && value >= 0),
    { message: "Must be a non-negative number" },
  )
  .optional();

export const DEFAULT_MEDIA_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_SITE_STORAGE_LIMIT_BYTES = 100 * 1024 * 1024; // 100 MB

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
    S3_ENDPOINT: httpUrlSchema.optional(),
    S3_REGION: z.string().trim().min(1).default("auto"),
    S3_BUCKET: optionalNonEmpty,
    S3_ACCESS_KEY_ID: optionalNonEmpty,
    S3_SECRET_ACCESS_KEY: optionalNonEmpty,
    S3_PUBLIC_BASE_URL: httpUrlSchema.optional(),
    S3_FORCE_PATH_STYLE: booleanFlagSchema,
    MEDIA_MAX_UPLOAD_BYTES: optionalPositiveInt,
    SITE_STORAGE_LIMIT_BYTES: optionalPositiveInt,
    CUSTOM_DOMAIN_CNAME_TARGET: optionalNonEmpty,
    VERCEL_API_TOKEN: optionalNonEmpty,
    VERCEL_PROJECT_ID: optionalNonEmpty,
    VERCEL_TEAM_ID: optionalNonEmpty,
    CLOUDFLARE_API_TOKEN: optionalNonEmpty,
    CLOUDFLARE_ZONE_ID: optionalNonEmpty,
    CRON_SECRET: z
      .string()
      .trim()
      .transform((value) => (value.length > 0 ? value : undefined))
      .refine((value) => value === undefined || value.length >= 16, {
        message: "CRON_SECRET must be at least 16 characters",
      })
      .optional(),
    RAZORPAY_KEY_ID: z
      .string()
      .trim()
      .transform((value) => (value.length > 0 ? value : undefined))
      .refine((value) => value === undefined || value.startsWith("rzp_"), {
        message: "RAZORPAY_KEY_ID must start with rzp_",
      })
      .optional(),
    RAZORPAY_KEY_SECRET: optionalNonEmpty,
    RAZORPAY_WEBHOOK_SECRET: optionalNonEmpty,
    AI_PROVIDER: z
      .enum(["openai_compatible", "gemini", "anthropic"])
      .optional(),
    AI_API_KEY: optionalNonEmpty,
    AI_BASE_URL: httpUrlSchema.optional(),
    AI_MODEL: optionalNonEmpty,
    AI_DAILY_REQUEST_LIMIT: optionalPositiveInt,
    AI_DAILY_BUDGET_MICROUSD: optionalPositiveInt,
    AI_INPUT_COST_PER_MILLION_USD: optionalNonNegativeNumber,
    AI_OUTPUT_COST_PER_MILLION_USD: optionalNonNegativeNumber,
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

    const s3Required = [
      ["S3_BUCKET", env.S3_BUCKET],
      ["S3_ACCESS_KEY_ID", env.S3_ACCESS_KEY_ID],
      ["S3_SECRET_ACCESS_KEY", env.S3_SECRET_ACCESS_KEY],
      ["S3_PUBLIC_BASE_URL", env.S3_PUBLIC_BASE_URL],
    ] as const;
    const configuredCount = s3Required.filter(([, val]) => Boolean(val)).length;
    if (configuredCount > 0 && configuredCount < s3Required.length) {
      for (const [key, val] of s3Required) {
        if (!val) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message:
              "S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and S3_PUBLIC_BASE_URL must all be set together",
          });
        }
      }
    }

    if (env.VERCEL_API_TOKEN && !env.VERCEL_PROJECT_ID) {
      ctx.addIssue({
        code: "custom",
        path: ["VERCEL_PROJECT_ID"],
        message: "VERCEL_PROJECT_ID is required when VERCEL_API_TOKEN is set",
      });
    }

    if (Boolean(env.CLOUDFLARE_API_TOKEN) !== Boolean(env.CLOUDFLARE_ZONE_ID)) {
      ctx.addIssue({
        code: "custom",
        path: [
          env.CLOUDFLARE_API_TOKEN
            ? "CLOUDFLARE_ZONE_ID"
            : "CLOUDFLARE_API_TOKEN",
        ],
        message:
          "Both CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID must be set together",
      });
    }

    const razorpayEntries = [
      ["RAZORPAY_KEY_ID", env.RAZORPAY_KEY_ID],
      ["RAZORPAY_KEY_SECRET", env.RAZORPAY_KEY_SECRET],
      ["RAZORPAY_WEBHOOK_SECRET", env.RAZORPAY_WEBHOOK_SECRET],
    ] as const;
    const razorpayCount = razorpayEntries.filter(([, val]) => Boolean(val)).length;
    if (razorpayCount > 0 && razorpayCount < razorpayEntries.length) {
      for (const [key, val] of razorpayEntries) {
        if (!val) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message:
              "RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET must all be set together",
          });
        }
      }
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

export function isS3Configured(env: ServerEnv): boolean {
  return Boolean(
    env.S3_BUCKET &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY &&
      env.S3_PUBLIC_BASE_URL,
  );
}

export function isRazorpayConfigured(env: ServerEnv): boolean {
  return Boolean(
    env.RAZORPAY_KEY_ID &&
      env.RAZORPAY_KEY_SECRET &&
      env.RAZORPAY_WEBHOOK_SECRET,
  );
}

export function isAiConfigured(env: ServerEnv): boolean {
  return Boolean(env.AI_API_KEY);
}
