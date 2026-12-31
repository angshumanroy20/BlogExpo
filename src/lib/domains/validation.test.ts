import { describe, expect, it } from "vitest";
import {
  buildDnsInstructions,
  createAddDomainSchema,
  isValidCustomDomainHostname,
} from "./validation";

describe("custom domain validation", () => {
  it("accepts valid external FQDNs and blocks platform domains, IPs, URLs, and localhost", () => {
    expect(isValidCustomDomainHostname("blog.example.com", "blogexpo.app")).toBe(
      true,
    );
    expect(isValidCustomDomainHostname("Notes.Alice.Dev.", "blogexpo.app")).toBe(
      true,
    );

    expect(isValidCustomDomainHostname("blogexpo.app", "blogexpo.app")).toBe(false);
    expect(isValidCustomDomainHostname("acme.blogexpo.app", "blogexpo.app")).toBe(
      false,
    );
    expect(isValidCustomDomainHostname("localhost", "blogexpo.app")).toBe(false);
    expect(isValidCustomDomainHostname("foo.localhost", "blogexpo.app")).toBe(false);
    expect(isValidCustomDomainHostname("127.0.0.1", "blogexpo.app")).toBe(false);
    expect(
      isValidCustomDomainHostname("https://blog.example.com", "blogexpo.app"),
    ).toBe(false);
    expect(isValidCustomDomainHostname("blog.example.com:8080", "blogexpo.app")).toBe(
      false,
    );
  });

  it("strictly validates add-domain payloads and builds TXT/CNAME DNS records", () => {
    const schema = createAddDomainSchema("blogexpo.app");
    expect(schema.parse({ hostname: "  Blog.Example.COM. " })).toEqual({
      hostname: "blog.example.com",
    });
    expect(
      schema.safeParse({ hostname: "blog.example.com", status: "active" }).success,
    ).toBe(false);

    const dns = buildDnsInstructions(
      "blog.example.com",
      "tok123",
      "domains.blogexpo.app",
    );
    expect(dns).toEqual({
      txtHost: "_blogexpo-verify.blog.example.com",
      txtValue: "blogexpo-site-verification=tok123",
      routingRecordType: "CNAME",
      routingHost: "blog.example.com",
      routingTarget: "domains.blogexpo.app",
      cnameHost: "blog.example.com",
      cnameTarget: "domains.blogexpo.app",
    });
  });
});
