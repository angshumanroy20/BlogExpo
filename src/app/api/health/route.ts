import { NextResponse, connection } from "next/server";
import { checkDatabaseConnection } from "@/db";
import { evaluateHealth } from "@/lib/health";

export async function GET(): Promise<NextResponse> {
  await connection();
  const result = await evaluateHealth(checkDatabaseConnection);

  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
