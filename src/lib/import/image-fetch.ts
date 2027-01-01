import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Checks whether an IPv4 or IPv6 literal belongs to private, loopback,
 * link-local, carrier-grade NAT, or multicast ranges (SSRF guard).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized)?.[1];
  const candidate = mappedV4 ?? normalized;
  const family = isIP(candidate);

  if (family === 4) {
    const parts = candidate.split(".").map((n) => Number.parseInt(n, 10));
    const [a = 0, b = 0] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (family === 6) {
    if (candidate === "::" || candidate === "::1") return true;
    if (candidate.startsWith("fc") || candidate.startsWith("fd")) return true;
    if (
      candidate.startsWith("fe8") ||
      candidate.startsWith("fe9") ||
      candidate.startsWith("fea") ||
      candidate.startsWith("feb")
    ) {
      return true;
    }
    if (candidate.startsWith("ff")) return true;
    return false;
  }

  return true;
}

export function isBlockedImportHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (isIP(host)) {
    return isPrivateOrReservedIp(host);
  }
  return false;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Blocked non-HTTP(S) image URL");
  }
  if (isBlockedImportHostname(parsed.hostname)) {
    throw new Error("Blocked private or local hostname");
  }
  const records = await lookup(parsed.hostname, { all: true });
  if (records.length === 0) {
    throw new Error("Hostname did not resolve");
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Blocked URL resolving to private/internal IP");
    }
  }
  return parsed;
}

/**
 * Fetches an external WordPress image safely with DNS SSRF validation, manual
 * redirect hop checks, timeout, and hard byte limit.
 */
export async function fetchExternalImageSafely(
  rawUrl: string,
  maxBytes: number,
): Promise<Uint8Array> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= 3; hop += 1) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5" },
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get("location")
    ) {
      if (hop === 3) {
        throw new Error("Too many image redirects");
      }
      const nextLocation = response.headers.get("location") ?? "";
      currentUrl = new URL(nextLocation, validated).toString();
      continue;
    }

    if (!response.ok || !response.body) {
      throw new Error(`Image fetch returned HTTP ${response.status}`);
    }

    const contentLength = Number.parseInt(
      response.headers.get("content-length") ?? "0",
      10,
    );
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error("Remote image exceeds max upload size");
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Remote image exceeded max upload size");
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  throw new Error("Image fetch failed");
}
