import { describe, expect, it } from "vitest";
import { evaluateHealth } from "./health";

describe("evaluateHealth", () => {
  const fixedDate = (): Date => new Date("2026-12-30T12:00:00.000Z");

  it("returns 200 ok when database check succeeds", async () => {
    const result = await evaluateHealth(async () => true, fixedDate);

    expect(result).toEqual({
      httpStatus: 200,
      body: {
        status: "ok",
        checks: { database: "ok" },
        timestamp: "2026-12-30T12:00:00.000Z",
      },
    });
  });

  it("returns 503 degraded when database check returns false", async () => {
    const result = await evaluateHealth(async () => false, fixedDate);

    expect(result).toEqual({
      httpStatus: 503,
      body: {
        status: "degraded",
        checks: { database: "unavailable" },
        timestamp: "2026-12-30T12:00:00.000Z",
      },
    });
  });

  it("returns 503 degraded without leaking error details when database throws", async () => {
    const result = await evaluateHealth(async () => {
      throw new Error("secret-connection-string");
    }, fixedDate);

    expect(result.httpStatus).toBe(503);
    expect(result.body.status).toBe("degraded");
    expect(result.body.checks.database).toBe("unavailable");
    expect(JSON.stringify(result.body)).not.toContain("secret-connection-string");
  });
});
