import { describe, expect, it } from "vitest";
import {
  isEmailVerificationRequired,
  isGoogleAuthConfigured,
  isRazorpayConfigured,
  isS3Configured,
  parseEnv,
} from "./env";

const VALID_SECRET = "a".repeat(32);

describe("parseEnv", () => {
  it("parses valid server environment variables with defaults", () => {
    const parsed = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: VALID_SECRET,
    });

    expect(parsed).toEqual({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      APP_URL: "http://localhost:3000",
      ROOT_DOMAIN: "localhost:3000",
      BETTER_AUTH_SECRET: VALID_SECRET,
      S3_REGION: "auto",
    });
  });

  it("accepts postgres:// scheme and explicit overrides", () => {
    const parsed = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@db.example.com:5432/prod",
      APP_URL: "https://app.blogexpo.example",
      ROOT_DOMAIN: "blogexpo.example",
      BETTER_AUTH_SECRET: VALID_SECRET,
      BETTER_AUTH_URL: "https://app.blogexpo.example",
    });

    expect(parsed.NODE_ENV).toBe("production");
    expect(parsed.APP_URL).toBe("https://app.blogexpo.example");
    expect(parsed.ROOT_DOMAIN).toBe("blogexpo.example");
    expect(parsed.BETTER_AUTH_URL).toBe("https://app.blogexpo.example");
  });

  it("rejects missing DATABASE_URL", () => {
    expect(() =>
      parseEnv({ BETTER_AUTH_SECRET: VALID_SECRET }),
    ).toThrow(/DATABASE_URL/);
  });

  it("rejects missing or short BETTER_AUTH_SECRET", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      }),
    ).toThrow(/BETTER_AUTH_SECRET/);

    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: "too-short",
      }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects non-postgres DATABASE_URL protocol", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "https://example.com/not-postgres",
        BETTER_AUTH_SECRET: VALID_SECRET,
      }),
    ).toThrow(/postgres/i);
  });

  it("rejects invalid APP_URL protocol", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        APP_URL: "javascript:alert(1)",
      }),
    ).toThrow(/APP_URL/);
  });

  it("rejects invalid NODE_ENV values", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "staging",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
      }),
    ).toThrow(/NODE_ENV/);
  });

  it("requires paired Google OAuth and Resend email env vars", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        GOOGLE_CLIENT_ID: "client-id-only",
      }),
    ).toThrow(/GOOGLE_CLIENT_SECRET/);

    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        RESEND_API_KEY: "re_placeholder_only",
      }),
    ).toThrow(/EMAIL_FROM/);

    const configured = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: VALID_SECRET,
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret",
      RESEND_API_KEY: "re_key",
      EMAIL_FROM: "noreply@example.test",
    });
    expect(isGoogleAuthConfigured(configured)).toBe(true);
    expect(isEmailVerificationRequired(configured)).toBe(true);

    const localDefaults = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: VALID_SECRET,
    });
    expect(isGoogleAuthConfigured(localDefaults)).toBe(false);
    expect(isEmailVerificationRequired(localDefaults)).toBe(false);
    expect(isS3Configured(localDefaults)).toBe(false);
  });

  it("requires S3 storage env vars to be configured together", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        S3_BUCKET: "blogexpo-media",
      }),
    ).toThrow(/S3_ACCESS_KEY_ID/);

    const configured = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: VALID_SECRET,
      S3_ENDPOINT: "https://example-r2.test",
      S3_REGION: "auto",
      S3_BUCKET: "blogexpo-media",
      S3_ACCESS_KEY_ID: "key-placeholder",
      S3_SECRET_ACCESS_KEY: "secret-placeholder",
      S3_PUBLIC_BASE_URL: "https://cdn.example.test",
      S3_FORCE_PATH_STYLE: "true",
    });
    expect(isS3Configured(configured)).toBe(true);
    expect(configured.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it("validates paired Razorpay keys and CRON_SECRET", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        RAZORPAY_KEY_ID: "rzp_test_placeholder",
      }),
    ).toThrow(/RAZORPAY_KEY_SECRET/);

    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        RAZORPAY_KEY_ID: "wrong_prefix",
        RAZORPAY_KEY_SECRET: "secret_placeholder",
        RAZORPAY_WEBHOOK_SECRET: "wh_placeholder",
      }),
    ).toThrow(/RAZORPAY_KEY_ID/);

    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        BETTER_AUTH_SECRET: VALID_SECRET,
        CRON_SECRET: "too-short",
      }),
    ).toThrow(/CRON_SECRET/);

    const configured = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      BETTER_AUTH_SECRET: VALID_SECRET,
      RAZORPAY_KEY_ID: "rzp_test_placeholder",
      RAZORPAY_KEY_SECRET: "secret_placeholder",
      RAZORPAY_WEBHOOK_SECRET: "wh_placeholder",
      CRON_SECRET: "x".repeat(24),
    });
    expect(isRazorpayConfigured(configured)).toBe(true);
  });
});
