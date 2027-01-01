export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight fixed-window rate limiter for custom API routes.
 * Note: for multi-instance production deployments, replace or back with
 * PostgreSQL/Redis as tracked in SPEC.md section 7.
 */
export class MemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = 10_000) {
    this.maxBuckets = Math.max(1, maxBuckets);
  }

  private evictIfNeeded(nowMs: number): void {
    if (this.buckets.size < this.maxBuckets) {
      return;
    }
    for (const [key, bucket] of this.buckets) {
      if (nowMs >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  check(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now(),
  ): RateLimitResult {
    const existing = this.buckets.get(key);
    if (!existing || nowMs >= existing.resetAt) {
      if (!existing) {
        this.evictIfNeeded(nowMs);
      }
      this.buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: 0,
    };
  }

  size(): number {
    return this.buckets.size;
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const authActionRateLimiter = new MemoryRateLimiter();

export function getRequestClientKey(request: Request, userId?: string): string {
  if (userId) {
    return `user:${userId}`;
  }
  // Prefer edge-set x-real-ip over spoofable leftmost x-forwarded-for.
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return `ip:${realIp}`;
  }
  const forwarded = request.headers.get("x-forwarded-for");
  const firstIp = forwarded?.split(",")[0]?.trim();
  return `ip:${firstIp || "unknown"}`;
}
