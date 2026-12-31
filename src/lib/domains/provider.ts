import "server-only";
import { resolveTxt } from "node:dns/promises";
import { getEnv } from "@/env";

export type SslProviderName = "vercel" | "cloudflare" | "manual";
export type DomainSslStatus =
  | "pending"
  | "provisioning"
  | "active"
  | "error"
  | "manual";

export interface SslProvisionResult {
  provider: SslProviderName;
  sslStatus: DomainSslStatus;
  providerDomainId: string | null;
  error?: string;
}

export interface CustomDomainSslProvider {
  readonly name: SslProviderName;
  provisionDomain(hostname: string): Promise<SslProvisionResult>;
  checkSslStatus(
    hostname: string,
    providerDomainId: string | null,
  ): Promise<SslProvisionResult>;
  removeDomain(hostname: string, providerDomainId: string | null): Promise<void>;
}

/**
 * Verifies domain ownership by querying `_blogexpo-verify.{hostname}` TXT
 * records using Node's built-in DNS resolver (zero extra dependencies).
 */
export async function verifyDomainOwnershipTxt(
  hostname: string,
  expectedToken: string,
): Promise<boolean> {
  const expectedValue = `blogexpo-site-verification=${expectedToken}`;
  const txtHost = `_blogexpo-verify.${hostname}`;
  try {
    const records = await resolveTxt(txtHost);
    return records.some((chunks) => chunks.join("").trim() === expectedValue);
  } catch {
    return false;
  }
}

function createManualProvider(): CustomDomainSslProvider {
  return {
    name: "manual",
    async provisionDomain() {
      return {
        provider: "manual",
        sslStatus: "manual",
        providerDomainId: null,
      };
    },
    async checkSslStatus() {
      return {
        provider: "manual",
        sslStatus: "manual",
        providerDomainId: null,
      };
    },
    async removeDomain() {
      // No external provider call required.
    },
  };
}

interface VercelDomainVerificationChallenge {
  type?: string;
  domain?: string;
  value?: string;
  reason?: string;
}

interface VercelProjectDomainResponse {
  name?: string;
  verified?: boolean;
  verification?: VercelDomainVerificationChallenge[];
  error?: { code?: string; message?: string };
}

interface VercelDomainConfigResponse {
  misconfigured?: boolean;
}

export const VERCEL_RECOMMENDED_CNAME = "cname.vercel-dns.com";
export const VERCEL_RECOMMENDED_APEX_IP = "76.76.21.21";

export function createVercelProvider(config: {
  token: string;
  projectId: string;
  teamId?: string;
}): CustomDomainSslProvider {
  const teamQuery = config.teamId
    ? `?teamId=${encodeURIComponent(config.teamId)}`
    : "";
  const headers = {
    Authorization: `Bearer ${config.token}`,
    "Content-Type": "application/json",
  };

  async function evaluateVercelStatus(
    hostname: string,
    projectDomain: VercelProjectDomainResponse,
  ): Promise<SslProvisionResult> {
    let latest = projectDomain;

    // If Vercel ownership verification is pending, trigger `/verify` once.
    if (latest.verified === false) {
      const verifyRes = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(config.projectId)}/domains/${encodeURIComponent(hostname)}/verify${teamQuery}`,
        {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(5000),
        },
      );
      if (verifyRes.ok) {
        latest = (await verifyRes.json()) as VercelProjectDomainResponse;
      }
    }

    if (latest.verified === false) {
      const challenge = latest.verification?.[0];
      const detail = challenge?.domain && challenge?.value
        ? `Add Vercel verification ${challenge.type ?? "TXT"} record: ${challenge.domain} -> ${challenge.value}`
        : "Vercel domain ownership verification is still pending.";
      return {
        provider: "vercel",
        sslStatus: "provisioning",
        providerDomainId: latest.name ?? hostname,
        error: detail,
      };
    }

    // `verified: true` from Vercel only means ownership check passed — query
    // `/v6/domains/{domain}/config` to verify real DNS routing & SSL readiness.
    const configRes = await fetch(
      `https://api.vercel.com/v6/domains/${encodeURIComponent(hostname)}/config${teamQuery}`,
      {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!configRes.ok) {
      return {
        provider: "vercel",
        sslStatus: "provisioning",
        providerDomainId: latest.name ?? hostname,
        error: `Vercel DNS config check failed (${configRes.status}). Retry shortly.`,
      };
    }

    const domainConfig = (await configRes.json()) as VercelDomainConfigResponse;
    if (domainConfig.misconfigured) {
      return {
        provider: "vercel",
        sslStatus: "provisioning",
        providerDomainId: latest.name ?? hostname,
        error: `DNS is not pointed to Vercel yet. Set a CNAME to ${VERCEL_RECOMMENDED_CNAME} (or an A record to ${VERCEL_RECOMMENDED_APEX_IP} for apex domains).`,
      };
    }

    return {
      provider: "vercel",
      sslStatus: "active",
      providerDomainId: latest.name ?? hostname,
    };
  }

  return {
    name: "vercel",
    async provisionDomain(hostname) {
      const response = await fetch(
        `https://api.vercel.com/v10/projects/${encodeURIComponent(config.projectId)}/domains${teamQuery}`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ name: hostname }),
          signal: AbortSignal.timeout(5000),
        },
      );
      if (response.status === 409) {
        // Domain may already be attached to this project; inspect its live status.
        return this.checkSslStatus(hostname, hostname);
      }
      if (!response.ok) {
        return {
          provider: "vercel",
          sslStatus: "error",
          providerDomainId: hostname,
          error: `Vercel domain provisioning failed (${response.status})`,
        };
      }
      const data = (await response.json()) as VercelProjectDomainResponse;
      return evaluateVercelStatus(hostname, data);
    },
    async checkSslStatus(hostname, providerDomainId) {
      const target = providerDomainId ?? hostname;
      const response = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(config.projectId)}/domains/${encodeURIComponent(target)}${teamQuery}`,
        {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!response.ok) {
        return {
          provider: "vercel",
          sslStatus: "error",
          providerDomainId: target,
          error: `Vercel domain status check failed (${response.status})`,
        };
      }
      const data = (await response.json()) as VercelProjectDomainResponse;
      return evaluateVercelStatus(target, data);
    },
    async removeDomain(hostname, providerDomainId) {
      const target = providerDomainId ?? hostname;
      await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(config.projectId)}/domains/${encodeURIComponent(target)}${teamQuery}`,
        {
          method: "DELETE",
          headers,
          signal: AbortSignal.timeout(5000),
        },
      ).catch(() => {
        // Removal is best-effort idempotent cleanup.
      });
    },
  };
}

function createCloudflareProvider(config: {
  token: string;
  zoneId: string;
}): CustomDomainSslProvider {
  const headers = {
    Authorization: `Bearer ${config.token}`,
    "Content-Type": "application/json",
  };
  const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(config.zoneId)}/custom_hostnames`;

  return {
    name: "cloudflare",
    async provisionDomain(hostname) {
      const response = await fetch(baseUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          hostname,
          ssl: {
            method: "http",
            type: "dv",
            settings: { min_tls_version: "1.2" },
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        return {
          provider: "cloudflare",
          sslStatus: "error",
          providerDomainId: null,
          error: `Cloudflare custom hostname creation failed (${response.status})`,
        };
      }
      const body = (await response.json()) as {
        result?: { id?: string; ssl?: { status?: string } };
      };
      const sslRaw = body.result?.ssl?.status;
      return {
        provider: "cloudflare",
        sslStatus: sslRaw === "active" ? "active" : "provisioning",
        providerDomainId: body.result?.id ?? null,
      };
    },
    async checkSslStatus(_hostname, providerDomainId) {
      if (!providerDomainId) {
        return {
          provider: "cloudflare",
          sslStatus: "error",
          providerDomainId: null,
          error: "Missing Cloudflare custom hostname ID",
        };
      }
      const response = await fetch(
        `${baseUrl}/${encodeURIComponent(providerDomainId)}`,
        {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!response.ok) {
        return {
          provider: "cloudflare",
          sslStatus: "error",
          providerDomainId,
          error: `Cloudflare SSL status check failed (${response.status})`,
        };
      }
      const body = (await response.json()) as {
        result?: { ssl?: { status?: string } };
      };
      const sslRaw = body.result?.ssl?.status;
      return {
        provider: "cloudflare",
        sslStatus: sslRaw === "active" ? "active" : "provisioning",
        providerDomainId,
      };
    },
    async removeDomain(_hostname, providerDomainId) {
      if (!providerDomainId) {
        return;
      }
      await fetch(`${baseUrl}/${encodeURIComponent(providerDomainId)}`, {
        method: "DELETE",
        headers,
        signal: AbortSignal.timeout(5000),
      }).catch(() => {
        // Removal is best-effort idempotent cleanup.
      });
    },
  };
}

export function getCustomDomainSslProvider(): CustomDomainSslProvider {
  const env = getEnv();
  if (env.VERCEL_API_TOKEN && env.VERCEL_PROJECT_ID) {
    return createVercelProvider({
      token: env.VERCEL_API_TOKEN,
      projectId: env.VERCEL_PROJECT_ID,
      teamId: env.VERCEL_TEAM_ID,
    });
  }
  if (env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ZONE_ID) {
    return createCloudflareProvider({
      token: env.CLOUDFLARE_API_TOKEN,
      zoneId: env.CLOUDFLARE_ZONE_ID,
    });
  }
  return createManualProvider();
}
