import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: Metadata = {
  title: "Create account — BlogExpo",
};

function SignUpContent() {
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );
  const flag = process.env.EMAIL_VERIFICATION_REQUIRED;
  const verificationRequired =
    flag !== undefined
      ? flag === "true" || flag === "1"
      : Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

  return (
    <SignUpForm
      googleEnabled={googleEnabled}
      verificationRequired={verificationRequired}
    />
  );
}

export default function SignUpPage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
        <SignUpContent />
      </Suspense>
    </main>
  );
}
