import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { AcceptInvitationCard } from "@/components/dashboard/accept-invitation-card";
import { getServerSession } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Accept invitation — BlogExpo",
};

const idSchema = z.uuid();

async function InvitationContent({
  params,
}: {
  params: Promise<{ invitationId: string }>;
}) {
  const { invitationId } = await params;
  const session = await getServerSession();
  if (!session?.user.id) {
    redirect("/sign-in");
  }
  const parsed = idSchema.safeParse(invitationId);
  if (!parsed.success) {
    notFound();
  }
  return <AcceptInvitationCard invitationId={parsed.data} />;
}

export default function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ invitationId: string }>;
}) {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
        <InvitationContent params={params} />
      </Suspense>
    </main>
  );
}
