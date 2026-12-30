import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TwoFactorSettings } from "@/components/settings/two-factor-settings";
import { getServerSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Security settings — BlogExpo",
};

async function SecuritySettingsContent() {
  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }

  const twoFactorEnabled = Boolean(
    (session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled,
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1 border-b border-border pb-4">
        <Link
          href="/dashboard"
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Back to dashboard
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Security</h1>
      </header>
      <TwoFactorSettings initialEnabled={twoFactorEnabled} />
    </div>
  );
}

export default function SecuritySettingsPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
        <SecuritySettingsContent />
      </Suspense>
    </main>
  );
}
