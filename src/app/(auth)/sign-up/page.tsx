import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth/sign-up-form";

export const metadata: Metadata = {
  title: "Create account — BlogExpo",
};

export default function SignUpPage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <SignUpForm />
    </main>
  );
}
