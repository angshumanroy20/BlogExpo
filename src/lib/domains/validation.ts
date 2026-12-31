import { z } from "zod";

const FQDN_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeHostname(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.+$/, "");
}

function stripPort(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    return close === -1 ? trimmed : trimmed.slice(0, close + 1);
  }
  const colon = trimmed.indexOf(":");
  return colon === -1 ? trimmed : trimmed.slice(0, colon);
}

/**
 * Validates that a hostname is a legitimate external FQDN suitable for a
 * custom domain (blocks URLs, ports, IPs, localhost, and platform domains).
 */
export function isValidCustomDomainHostname(
  raw: string,
  rootDomain: string,
): boolean {
  const hostname = normalizeHostname(raw);
  if (!FQDN_PATTERN.test(hostname)) {
    return false;
  }
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return false;
  }

  const rootHostname = normalizeHostname(stripPort(rootDomain));
  if (
    rootHostname &&
    (hostname === rootHostname || hostname.endsWith(`.${rootHostname}`))
  ) {
    return false;
  }
  return true;
}

export const domainIdSchema = z.uuid("Invalid domain ID");

export function createAddDomainSchema(rootDomain: string) {
  return z
    .object({
      hostname: z
        .string()
        .trim()
        .transform(normalizeHostname)
        .refine((value) => isValidCustomDomainHostname(value, rootDomain), {
          message:
            "Enter a valid external domain (e.g. blog.example.com). Platform subdomains, IPs, localhost, and URLs are not allowed.",
        }),
    })
    .strict();
}

export const resolveDomainQuerySchema = z
  .object({
    host: z.string().trim().min(1).max(255),
  })
  .strict();

export interface DnsInstructionRecords {
  txtHost: string;
  txtValue: string;
  cnameHost: string;
  cnameTarget: string;
}

export function buildDnsInstructions(
  hostname: string,
  verificationToken: string,
  cnameTarget: string,
): DnsInstructionRecords {
  return {
    txtHost: `_blogexpo-verify.${hostname}`,
    txtValue: `blogexpo-site-verification=${verificationToken}`,
    cnameHost: hostname,
    cnameTarget,
  };
}
