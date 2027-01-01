import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/lib/authz";

const {
  getServerSessionMock,
  createImportJobMock,
  listImportJobsMock,
  getImportJobByIdMock,
  processImportJobBatchMock,
  buildJsonMock,
  buildWxrMock,
} = vi.hoisted(() => ({
  getServerSessionMock: vi.fn(),
  createImportJobMock: vi.fn(),
  listImportJobsMock: vi.fn(),
  getImportJobByIdMock: vi.fn(),
  processImportJobBatchMock: vi.fn(),
  buildJsonMock: vi.fn(),
  buildWxrMock: vi.fn(),
}));

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: (fn: () => void) => fn() };
});
vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/auth", () => ({ getServerSession: getServerSessionMock }));
vi.mock("@/lib/import/repository", () => ({
  createImportJob: createImportJobMock,
  listImportJobs: listImportJobsMock,
  getImportJobById: getImportJobByIdMock,
  processImportJobBatch: processImportJobBatchMock,
}));
vi.mock("@/lib/export/repository", () => ({
  buildFullSiteExportJson: buildJsonMock,
  buildFullSiteExportWxr: buildWxrMock,
}));

import { GET as exportGet } from "../export/route";
import { POST as resumePost } from "./[jobId]/resume/route";
import { GET, POST } from "./route";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("import & export API routes", () => {
  it("blocks unauthenticated import creation and cross-tenant reads", async () => {
    getServerSessionMock.mockResolvedValueOnce(null);
    const unauth = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ filename: "wp.xml", xml: "<rss></rss>" }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(unauth.status).toBe(401);

    getServerSessionMock.mockResolvedValueOnce({ user: { id: "other-user" } });
    listImportJobsMock.mockRejectedValueOnce(new AuthorizationError(403, "Forbidden"));
    const forbidden = await GET(new Request("http://localhost:3000"), {
      params: Promise.resolve({ siteId: SITE_ID }),
    });
    expect(forbidden.status).toBe(403);
  });

  it("queues a WXR import and resumes paused jobs cleanly", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });
    createImportJobMock.mockResolvedValueOnce({
      id: JOB_ID,
      status: "queued",
      totalItems: 3,
      processedItems: 0,
    });
    processImportJobBatchMock.mockResolvedValue({
      id: JOB_ID,
      status: "completed",
      totalItems: 3,
      processedItems: 3,
    });

    const createRes = await POST(
      new Request("http://localhost:3000", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          filename: "export.xml",
          xml: "<rss><channel></channel></rss>",
        }),
      }),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(createRes.status).toBe(202);
    expect(processImportJobBatchMock).toHaveBeenCalledWith(
      expect.anything(),
      JOB_ID,
      expect.objectContaining({ drainAll: true }),
    );

    getImportJobByIdMock.mockResolvedValueOnce({
      id: JOB_ID,
      status: "paused",
      totalItems: 3,
      processedItems: 1,
    });
    const realResume = await resumePost(
      new Request("http://localhost:3000", { method: "POST" }),
      { params: Promise.resolve({ siteId: SITE_ID, jobId: JOB_ID }) },
    );
    expect(realResume.status).toBe(202);
  });

  it("exports full JSON and WXR XML as downloadable attachments", async () => {
    getServerSessionMock.mockResolvedValue({ user: { id: "owner-1" } });
    buildJsonMock.mockResolvedValueOnce({
      filename: "blogexpo-acme-export.json",
      json: '{"format":"blogexpo-export-v1"}',
    });
    const jsonRes = await exportGet(
      new Request("http://localhost:3000?format=json"),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get("Content-Disposition")).toContain(
      "blogexpo-acme-export.json",
    );
    expect(jsonRes.headers.get("Cache-Control")).toBe("no-store");

    buildWxrMock.mockResolvedValueOnce({
      filename: "blogexpo-acme-wordpress.xml",
      xml: "<rss></rss>",
    });
    const wxrRes = await exportGet(
      new Request("http://localhost:3000?format=wxr"),
      { params: Promise.resolve({ siteId: SITE_ID }) },
    );
    expect(wxrRes.status).toBe(200);
    expect(wxrRes.headers.get("Content-Type")).toContain("application/xml");
  });
});
