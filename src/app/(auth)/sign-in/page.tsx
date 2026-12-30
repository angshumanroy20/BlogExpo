import type { Metadata } from "next";
import { SignInForm } from "@/components/auth/sign-in-form";

export const metadata: Metadata = {
  title: "Sign in — BlogExpo",
};

export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <SignInForm />
    </main>
  );
}
