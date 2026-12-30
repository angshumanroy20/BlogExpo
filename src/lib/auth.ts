import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { headers } from "next/headers";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getEnv } from "@/env";
import { ac, siteRoles } from "@/lib/permissions";

function createAuth() {
  const env = getEnv();
  const baseURL = env.BETTER_AUTH_URL ?? env.APP_URL;

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    trustedOrigins: [env.APP_URL, ...(env.BETTER_AUTH_URL ? [env.BETTER_AUTH_URL] : [])],
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        sites: schema.sites,
        site_members: schema.siteMembers,
        site_invitations: schema.siteInvitations,
        rateLimit: schema.rateLimit,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // Email delivery provider is an open pre-production decision in SPEC.md.
      // Enable requireEmailVerification once transactional email is configured.
      requireEmailVerification: false,
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/organization/invite-member": { window: 60, max: 20 },
      },
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
      useSecureCookies: env.NODE_ENV === "production",
    },
    plugins: [
      organization({
        ac,
        roles: siteRoles,
        creatorRole: "owner",
        allowUserToCreateOrganization: true,
        organizationLimit: 10,
        membershipLimit: 50,
        schema: {
          organization: {
            modelName: "sites",
            additionalFields: {
              tagline: {
                type: "string",
                required: false,
              },
              accentColor: {
                type: "string",
                required: false,
              },
            },
          },
          member: {
            modelName: "site_members",
          },
          invitation: {
            modelName: "site_invitations",
          },
        },
      }),
      // Must remain the last plugin for Next.js Server Action cookie propagation.
      nextCookies(),
    ],
  });
}

type AuthInstance = ReturnType<typeof createAuth>;

declare global {
  var __blogexpoAuth: AuthInstance | undefined;
}

export function getAuth(): AuthInstance {
  if (!globalThis.__blogexpoAuth) {
    globalThis.__blogexpoAuth = createAuth();
  }
  return globalThis.__blogexpoAuth;
}

export type ServerSession = Awaited<
  ReturnType<AuthInstance["api"]["getSession"]>
>;

export async function getServerSession(): Promise<ServerSession> {
  const requestHeaders = await headers();
  return getAuth().api.getSession({
    headers: requestHeaders,
  });
}
