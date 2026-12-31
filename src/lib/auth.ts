import "server-only";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization, twoFactor } from "better-auth/plugins";
import { headers } from "next/headers";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { getEnv, isEmailVerificationRequired } from "@/env";
import { sendTransactionalEmail } from "@/lib/email";
import { ac, siteRoles } from "@/lib/permissions";

function createAuth() {
  const env = getEnv();
  const baseURL = env.BETTER_AUTH_URL ?? env.APP_URL;
  const requireEmailVerification = isEmailVerificationRequired(env);

  return betterAuth({
    appName: "BlogExpo",
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    trustedOrigins: [
      env.APP_URL,
      ...(env.BETTER_AUTH_URL ? [env.BETTER_AUTH_URL] : []),
    ],
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        twoFactor: schema.twoFactor,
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
      requireEmailVerification,
      sendResetPassword: async ({ user: targetUser, url }) => {
        await sendTransactionalEmail({
          to: targetUser.email,
          subject: "Reset your BlogExpo password",
          text: `Use this link to reset your password:\n\n${url}\n\nIf you did not request this, you can safely ignore this email.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user: targetUser, url }) => {
        await sendTransactionalEmail({
          to: targetUser.email,
          subject: "Verify your BlogExpo email address",
          text: `Verify your email address by visiting:\n\n${url}\n\nIf you did not create an account, you can safely ignore this email.`,
        });
      },
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          },
        }
      : {}),
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 5 },
        "/send-verification-email": { window: 60, max: 5 },
        "/two-factor/*": { window: 60, max: 10 },
        "/organization/invite-member": { window: 60, max: 20 },
      },
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
      useSecureCookies: baseURL.startsWith("https://"),
    },
    plugins: [
      twoFactor({
        issuer: "BlogExpo",
      }),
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
              deletedAt: {
                type: "date",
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
