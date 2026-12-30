import type { Metadata } from "next";
import { TwoFactorChallengeForm } from "@/components/auth/two-factor-challenge-form";

export const metadata: Metadata = {
  title: "Two-factor verification — BlogExpo",
};

export default function TwoFactorChallengePage() {
  return (
    <main className="mx-auto flex min-h-screen items-center justify-center px-6 py-12">
      <TwoFactorChallengeForm />
    </main>
  );
}
