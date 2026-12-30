export interface HealthResponseBody {
  status: "ok" | "degraded";
  checks: {
    database: "ok" | "unavailable";
  };
  timestamp: string;
}

export interface HealthResult {
  httpStatus: 200 | 503;
  body: HealthResponseBody;
}

export async function evaluateHealth(
  checkDatabase: () => Promise<boolean>,
  now: () => Date = () => new Date(),
): Promise<HealthResult> {
  let databaseOk = false;

  try {
    databaseOk = await checkDatabase();
  } catch {
    databaseOk = false;
  }

  return {
    httpStatus: databaseOk ? 200 : 503,
    body: {
      status: databaseOk ? "ok" : "degraded",
      checks: {
        database: databaseOk ? "ok" : "unavailable",
      },
      timestamp: now().toISOString(),
    },
  };
}
