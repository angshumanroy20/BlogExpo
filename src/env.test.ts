import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

describe("parseEnv", () => {
  it("parses valid server environment variables with defaults", () => {
    const parsed = parseEnv({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
    });

    expect(parsed).toEqual({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      APP_URL: "http://localhost:3000",
      ROOT_DOMAIN: "localhost:3000",
    });
  });

  it("accepts postgres:// scheme and explicit overrides", () => {
    const parsed = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://user:pass@db.example.com:5432/prod",
      APP_URL: "https://app.blogexpo.example",
      ROOT_DOMAIN: "blogexpo.example",
    });

    expect(parsed.NODE_ENV).toBe("production");
    expect(parsed.APP_URL).toBe("https://app.blogexpo.example");
    expect(parsed.ROOT_DOMAIN).toBe("blogexpo.example");
  });

  it("rejects missing DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects non-postgres DATABASE_URL protocol", () => {
    expect(() =>
      parseEnv({ DATABASE_URL: "https://example.com/not-postgres" }),
    ).toThrow(/postgres/i);
  });

  it("rejects invalid APP_URL protocol", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
        APP_URL: "javascript:alert(1)",
      }),
    ).toThrow(/APP_URL/);
  });

  it("rejects invalid NODE_ENV values", () => {
    expect(() =>
      parseEnv({
        NODE_ENV: "staging",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/blogexpo",
      }),
    ).toThrow(/NODE_ENV/);
  });
});
