import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function expandIpv6ToBytes(rawIp: string): number[] | null {
  let addr = rawIp.trim().toLowerCase();
  if (addr.includes("%")) {
    addr = addr.split("%", 1)[0] ?? addr;
  }

  // Handle dotted-quad tail inside IPv6 (e.g., ::ffff:127.0.0.1 or 64:ff9b::127.0.0.1).
  const lastColon = addr.lastIndexOf(":");
  const tail = lastColon >= 0 ? addr.slice(lastColon + 1) : "";
  if (tail.includes(".")) {
    if (isIP(tail) !== 4) return null;
    const octets = tail.split(".").map((n) => Number.parseInt(n, 10));
    const h1 = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
    const h2 = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
    addr = `${addr.slice(0, lastColon)}:${h1}:${h2}`;
  }

  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right =
    halves.length === 2 && halves[1]
      ? halves[1].split(":").filter(Boolean)
      : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;

  const groups = [
    ...left,
    ...(halves.length === 2 ? Array<string>(missing).fill("0") : []),
    ...right,
  ];
  if (groups.length !== 8) return null;

  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const val = Number.parseInt(g, 16);
    bytes.push((val >> 8) & 0xff, val & 0xff);
  }
  return bytes;
}

function isPrivateIpv4Bytes(a: number, b: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * Checks whether an IPv4 or IPv6 literal (including expanded, hex IPv4-mapped,
 * and NAT64 forms) belongs to private, loopback, link-local, carrier-grade NAT,
 * documentation, or multicast ranges (SSRF guard).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const family = isIP(normalized);

  if (family === 4) {
    const parts = normalized.split(".").map((n) => Number.parseInt(n, 10));
    return isPrivateIpv4Bytes(parts[0] ?? 0, parts[1] ?? 0);
  }

  if (family === 6) {
    const bytes = expandIpv6ToBytes(normalized);
    if (!bytes || bytes.length !== 16) return true;

    const allZeroPrefix = bytes.slice(0, 15).every((b) => b === 0);
    // Unspecified (::) and loopback (::1)
    if (allZeroPrefix && (bytes[15] === 0 || bytes[15] === 1)) return true;

    // IPv4-mapped IPv6 (::ffff:0:0/96) — both dotted-quad and hex forms!
    const isV4Mapped =
      bytes.slice(0, 10).every((b) => b === 0) &&
      bytes[10] === 0xff &&
      bytes[11] === 0xff;
    if (isV4Mapped) {
      return isPrivateIpv4Bytes(bytes[12] ?? 0, bytes[13] ?? 0);
    }

    // NAT64 well-known prefix (64:ff9b::/96)
    const isNat64 =
      bytes[0] === 0x00 &&
      bytes[1] === 0x64 &&
      bytes[2] === 0xff &&
      bytes[3] === 0x9b &&
      bytes.slice(4, 12).every((b) => b === 0);
    if (isNat64) {
      return isPrivateIpv4Bytes(bytes[12] ?? 0, bytes[13] ?? 0);
    }

    const first = bytes[0] ?? 0;
    const second = bytes[1] ?? 0;
    // Unique local (fc00::/7)
    if ((first & 0xfe) === 0xfc) return true;
    // Link-local (fe80::/10)
    if (first === 0xfe && (second & 0xc0) === 0x80) return true;
    // Multicast (ff00::/8)
    if (first === 0xff) return true;
    // Documentation (2001:db8::/32)
    if (first === 0x20 && second === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) {
      return true;
    }
    return false;
  }

  return true;
}

const BLOCKED_METADATA_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

export function isBlockedImportHostname(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (
    !host ||
    BLOCKED_METADATA_HOSTS.has(host) ||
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
