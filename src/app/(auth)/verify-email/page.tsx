import type { Metadata } from "next";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";

export const metadata: Metadata = {
  title: "Verify email — BlogExpo",
};

export default function VerifyEmailPage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <VerifyEmailForm />
    </main>
  );
}
