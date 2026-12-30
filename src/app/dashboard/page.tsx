import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CreateSiteForm } from "@/components/dashboard/create-site-form";
import { SignOutButton } from "@/components/dashboard/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getDb } from "@/db";
import { getServerSession } from "@/lib/auth";
import { listUserSites } from "@/lib/sites/repository";

export const metadata: Metadata = {
  title: "Dashboard — BlogExpo",
};

async function DashboardContent() {
  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }

  const sites = await listUserSites(getDb(), session.user.id);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-sm text-muted-foreground">BlogExpo Dashboard</p>
          <h1 className="text-2xl font-semibold tracking-tight">
            Welcome, {session.user.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/settings/security"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Security
          </Link>
          <SignOutButton />
        </div>
      </header>

      <section className="space-y-4">
        <h2 className="text-lg font-medium">Your sites</h2>
        {sites.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>No sites yet</CardTitle>
              <CardDescription>
                Create your first site below to get started.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {sites.map((site) => (
              <Link key={site.id} href={`/dashboard/sites/${site.id}`}>
                <Card className="h-full transition-colors hover:border-foreground/40">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle>{site.name}</CardTitle>
                      <Badge variant="secondary" className="capitalize">
                        {site.role}
                      </Badge>
                    </div>
                    <CardDescription>{site.slug}</CardDescription>
                  </CardHeader>
                  {site.tagline ? (
                    <CardContent>
                      <p className="text-sm text-muted-foreground">
                        {site.tagline}
                      </p>
                    </CardContent>
                  ) : null}
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>

      <CreateSiteForm />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">Loading dashboard...</p>
        }
      >
        <DashboardContent />
      </Suspense>
    </main>
  );
}
