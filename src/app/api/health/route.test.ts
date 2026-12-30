import { describe, expect, it, vi } from "vitest";

const { checkDatabaseConnectionMock, connectionMock } = vi.hoisted(() => ({
  checkDatabaseConnectionMock: vi.fn<() => Promise<boolean>>(),
  connectionMock: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock("@/db", () => ({
  checkDatabaseConnection: checkDatabaseConnectionMock,
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: connectionMock,
  };
});

import { GET } from "./route";

describe("GET /api/health", () => {
  it("responds 200 with no-store when database is healthy", async () => {
    checkDatabaseConnectionMock.mockResolvedValueOnce(true);

    const response = await GET();
    const json = await response.json();

    expect(connectionMock).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(json.status).toBe("ok");
    expect(json.checks).toEqual({ database: "ok" });
    expect(typeof json.timestamp).toBe("string");
  });

  it("responds 503 with no-store when database is unavailable", async () => {
    checkDatabaseConnectionMock.mockResolvedValueOnce(false);

    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(json.status).toBe("degraded");
    expect(json.checks).toEqual({ database: "unavailable" });
  });
});
