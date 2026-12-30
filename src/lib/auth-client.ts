"use client";

import { organizationClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { ac, siteRoles } from "@/lib/permissions";

export const authClient = createAuthClient({
  plugins: [
    twoFactorClient(),
    organizationClient({
      ac,
      roles: siteRoles,
    }),
  ],
});
