import Link from "next/link";

export default function PublicNotFound() {
  return (
    <div className="mx-auto max-w-xl space-y-4 py-16 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The article or page you are looking for does not exist or is no longer published.
      </p>
      <Link
        href="/"
        className="inline-block rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
      >
        Back to home
      </Link>
    </div>
  );
}
