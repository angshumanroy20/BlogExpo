import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError } from "./authz";

export class HttpError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const directCode =
    "code" in error && typeof error.code === "string" ? error.code : undefined;
  const cause = "cause" in error ? error.cause : undefined;
  const causeCode =
    cause &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof cause.code === "string"
      ? cause.code
      : undefined;
  return directCode === "23505" || causeCode === "23505";
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof AuthorizationError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  if (error instanceof HttpError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: z.flattenError(error).fieldErrors,
      },
      { status: 400 },
    );
  }
  if (isUniqueViolation(error)) {
    return NextResponse.json(
      { error: "Resource already exists" },
      { status: 409 },
    );
  }
  if (error instanceof Error) {
    const safeMessage = error.message
      .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgres://[redacted]")
      .slice(0, 240);
    console.error(`[api:error] ${error.name}: ${safeMessage}`);
  } else {
    console.error("[api:error] Unknown error");
  }
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 },
  );
}
