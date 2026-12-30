import { describe, expect, it } from "vitest";
import { MemoryRateLimiter } from "./rate-limit";

describe("MemoryRateLimiter", () => {
  it("allows requests up to the limit and blocks excess requests with Retry-After", () => {
    const limiter = new MemoryRateLimiter();
    const start = 1_000_000;

    expect(limiter.check("ip:1.1.1.1", 2, 60_000, start)).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    });
    expect(limiter.check("ip:1.1.1.1", 2, 60_000, start + 1000)).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    });

    const blocked = limiter.check("ip:1.1.1.1", 2, 60_000, start + 5000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(55);
  });

  it("isolates keys and resets after the window expires", () => {
    const limiter = new MemoryRateLimiter();
    const start = 1_000_000;

    expect(limiter.check("user:a", 1, 10_000, start).allowed).toBe(true);
    expect(limiter.check("user:a", 1, 10_000, start + 100).allowed).toBe(false);
    expect(limiter.check("user:b", 1, 10_000, start + 100).allowed).toBe(true);

    expect(limiter.check("user:a", 1, 10_000, start + 10_001).allowed).toBe(true);
  });
});
