import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Reset password — BlogExpo",
};

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
