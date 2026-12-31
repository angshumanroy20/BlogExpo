import { afterEach, describe, expect, it, vi } from "vitest";
import { createVercelProvider } from "./provider";
import { buildDnsInstructions, isApexDomain } from "./validation";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isApexDomain and Vercel DNS instructions", () => {
  it("distinguishes apex domains from subdomains and emits A vs CNAME records", () => {
    expect(isApexDomain("example.com")).toBe(true);
    expect(isApexDomain("example.co.uk")).toBe(true);
    expect(isApexDomain("blog.example.com")).toBe(false);
    expect(isApexDomain("blog.example.co.uk")).toBe(false);

    const apexDns = buildDnsInstructions(
      "example.com",
      "tok",
      "cname.vercel-dns.com",
      "76.76.21.21",
    );
    expect(apexDns.routingRecordType).toBe("A");
    expect(apexDns.routingTarget).toBe("76.76.21.21");

    const subDns = buildDnsInstructions(
      "blog.example.com",
      "tok",
      "cname.vercel-dns.com",
      "76.76.21.21",
    );
    expect(subDns.routingRecordType).toBe("CNAME");
    expect(subDns.routingTarget).toBe("cname.vercel-dns.com");
  });
});

describe("createVercelProvider", () => {
  it("reports provisioning (not active) when Vercel ownership is verified but DNS is misconfigured", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: "blog.example.com", verified: true }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ misconfigured: true }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = createVercelProvider({
      token: "test-token",
      projectId: "prj_123",
      teamId: "team_456",
    });
    const result = await provider.provisionDomain("blog.example.com");

    expect(result.sslStatus).toBe("provisioning");
    expect(result.error).toContain("cname.vercel-dns.com");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      "https://api.vercel.com/v10/projects/prj_123/domains?teamId=team_456",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      "https://api.vercel.com/v6/domains/blog.example.com/config?teamId=team_456",
    );
  });

  it("reports active when both verified and not misconfigured", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: "blog.example.com", verified: true }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ misconfigured: false }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = createVercelProvider({
      token: "test-token",
      projectId: "prj_123",
    });
    const result = await provider.provisionDomain("blog.example.com");
    expect(result).toEqual({
      provider: "vercel",
      sslStatus: "active",
      providerDomainId: "blog.example.com",
    });
  });

  it("triggers /verify and surfaces TXT challenge when verified is false", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: "blog.example.com",
            verified: false,
            verification: [
              { type: "TXT", domain: "_vercel.example.com", value: "vc-123" },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: "blog.example.com",
            verified: false,
            verification: [
              { type: "TXT", domain: "_vercel.example.com", value: "vc-123" },
            ],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = createVercelProvider({
      token: "test-token",
      projectId: "prj_123",
    });
    const result = await provider.provisionDomain("blog.example.com");
    expect(result.sslStatus).toBe("provisioning");
    expect(result.error).toContain("_vercel.example.com");
    expect(fetchMock.mock.calls[1]?.[0]).toContain(
      "https://api.vercel.com/v9/projects/prj_123/domains/blog.example.com/verify",
    );
  });

  it("falls back to checking existing domain status on 409 conflict and supports removal", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 409 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ name: "blog.example.com", verified: true }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ misconfigured: false }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const provider = createVercelProvider({
      token: "test-token",
      projectId: "prj_123",
    });
    const result = await provider.provisionDomain("blog.example.com");
    expect(result.sslStatus).toBe("active");

    await provider.removeDomain("blog.example.com", "blog.example.com");
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe("DELETE");
  });
});
