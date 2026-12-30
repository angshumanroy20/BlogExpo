import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-16">
      <div className="space-y-3">
        <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          BlogExpo
        </p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Publishing built for independent writers and small teams.
        </h1>
        <p className="max-w-xl text-base leading-7 text-muted-foreground">
          Multi-tenant blogging designed to be faster, simpler, and safer than a
          typical WordPress site. Create a site and start publishing in minutes.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/sign-up" className={buttonVariants()}>
          Start writing
        </Link>
        <Link
          href="/sign-in"
          className={buttonVariants({ variant: "outline" })}
        >
          Sign in
        </Link>
        <Link
          href="/api/health"
          className={buttonVariants({ variant: "ghost" })}
        >
          Check service health
        </Link>
      </div>
    </main>
  );
}
