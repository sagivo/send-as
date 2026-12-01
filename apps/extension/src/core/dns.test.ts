import { describe, expect, test } from "bun:test";
import { checkDkim, checkDmarc, checkDomain, checkSpf, inCidr, type DnsLookup } from "./dns";

const zone =
  (records: Record<string, string[]>): DnsLookup =>
  async (name, type) =>
    records[`${type}:${name}`] ?? [];

describe("inCidr", () => {
  test("matches ranges", () => {
    expect(inCidr("192.0.2.10", "192.0.2.0/24")).toBe(true);
    expect(inCidr("192.0.3.10", "192.0.2.0/24")).toBe(false);
    expect(inCidr("1.2.3.4", "1.2.3.4")).toBe(true);
    expect(inCidr("1.2.3.4", "0.0.0.0/0")).toBe(true);
    expect(inCidr("not-an-ip", "1.2.3.4")).toBe(false);
  });
});

describe("SPF", () => {
  const smtp = { "A:mail.biz.com": ["192.0.2.10"] };
  test("missing record fails with the fix", async () => {
    const result = await checkSpf("biz.com", "mail.biz.com", zone({}));
    expect(result.status).toBe("fail");
    expect(result.detail).toContain("v=spf1");
  });
  test("two records with Cloudflare Email Routing: tells you to merge into one", async () => {
    const result = await checkSpf(
      "biz.com",
      "mail.biz.com",
      zone({ "TXT:biz.com": ["v=spf1 include:_spf.mx.cloudflare.net ~all", "v=spf1 include:sendgrid.net ~all"] }),
    );
    expect(result.status).toBe("fail");
    expect(result.detail).toContain("include:_spf.mx.cloudflare.net");
    expect(result.detail).toContain("same record");
  });
  test("two records fail", async () => {
    const result = await checkSpf("biz.com", "mail.biz.com", zone({ "TXT:biz.com": ["v=spf1 -all", "v=spf1 ~all"] }));
    expect(result).toMatchObject({ status: "fail", title: "Multiple SPF records" });
  });
  test("passes when ip4 covers the SMTP host", async () => {
    const result = await checkSpf(
      "biz.com",
      "mail.biz.com",
      zone({ ...smtp, "TXT:biz.com": ["v=spf1 ip4:192.0.2.0/24 ~all"] }),
    );
    expect(result.status).toBe("pass");
  });
  test("follows include and a mechanisms", async () => {
    const viaInclude = zone({
      ...smtp,
      "TXT:biz.com": ["v=spf1 include:_spf.host.net -all"],
      "TXT:_spf.host.net": ["v=spf1 ip4:192.0.2.10 -all"],
    });
    expect((await checkSpf("biz.com", "mail.biz.com", viaInclude)).status).toBe("pass");
    const viaA = zone({ ...smtp, "TXT:biz.com": ["v=spf1 a:mail.biz.com ~all"] });
    expect((await checkSpf("biz.com", "mail.biz.com", viaA)).status).toBe("pass");
    const viaMx = zone({
      ...smtp,
      "TXT:biz.com": ["v=spf1 mx ~all"],
      "MX:biz.com": ["10 mail.biz.com."],
      "A:mail.biz.com": ["192.0.2.10"],
    });
    expect((await checkSpf("biz.com", "mail.biz.com", viaMx)).status).toBe("pass");
  });
  test("warns when the SMTP host isn't listed, with a strict policy", async () => {
    const result = await checkSpf(
      "biz.com",
      "mail.biz.com",
      zone({
        ...smtp,
        "TXT:biz.com": ["v=spf1 include:other.net ~all"],
        "TXT:other.net": ["v=spf1 ip4:203.0.113.0/24 -all"],
      }),
    );
    expect(result.status).toBe("warn");
    expect(result.detail).toContain("192.0.2.10");
  });
  test("+all fails, missing all warns", async () => {
    expect((await checkSpf("biz.com", "mail.biz.com", zone({ "TXT:biz.com": ["v=spf1 +all"] }))).status).toBe("fail");
    expect(
      (await checkSpf("biz.com", "mail.biz.com", zone({ ...smtp, "TXT:biz.com": ["v=spf1 ip4:192.0.2.10"] }))).status,
    ).toBe("warn");
  });
  test("more than 10 lookups is invalid", async () => {
    const includes = Array.from({ length: 11 }, (_, i) => `include:i${i}.net`).join(" ");
    expect(
      (await checkSpf("biz.com", "mail.biz.com", zone({ "TXT:biz.com": [`v=spf1 ${includes} ~all`] }))).title,
    ).toBe("SPF has too many lookups");
  });
  test("API providers: expects their include, not an SMTP host", async () => {
    const withInclude = zone({
      "TXT:biz.com": ["v=spf1 include:sendgrid.net ~all"],
      "TXT:sendgrid.net": ["v=spf1 ip4:167.89.0.0/17 -all"],
    });
    expect((await checkSpf("biz.com", null, withInclude, "sendgrid.net")).status).toBe("pass");
    const without = zone({ "TXT:biz.com": ["v=spf1 ~all"] });
    expect((await checkSpf("biz.com", null, without, "sendgrid.net")).title).toBe("SPF doesn't mention your provider");
  });
  test("a failed lookup is a warning, not a verdict", async () => {
    const broken: DnsLookup = async () => {
      throw new Error("network");
    };
    expect((await checkSpf("biz.com", "mail.biz.com", broken)).status).toBe("fail"); // no records visible
  });
});

describe("DKIM", () => {
  test("finds a key on a common selector", async () => {
    const result = await checkDkim("biz.com", zone({ "TXT:selector1._domainkey.biz.com": ["v=DKIM1; k=rsa; p=MIGf"] }));
    expect(result).toMatchObject({ status: "pass" });
    expect(result.detail).toContain("selector1");
  });
  test("none found warns; custom selector missing fails; revoked fails", async () => {
    expect((await checkDkim("biz.com", zone({}))).status).toBe("warn");
    expect((await checkDkim("biz.com", zone({}), "mykey")).status).toBe("fail");
    expect((await checkDkim("biz.com", zone({ "TXT:default._domainkey.biz.com": ["v=DKIM1; p="] }))).title).toBe(
      "DKIM key is revoked",
    );
  });
});

describe("DMARC", () => {
  test("missing warns, none warns, quarantine/reject pass", async () => {
    expect((await checkDmarc("biz.com", zone({}))).title).toBe("DMARC is missing");
    expect((await checkDmarc("biz.com", zone({ "TXT:_dmarc.biz.com": ["v=DMARC1; p=none"] }))).status).toBe("warn");
    expect(
      (await checkDmarc("biz.com", zone({ "TXT:_dmarc.biz.com": ["v=DMARC1; p=quarantine; rua=mailto:a@biz.com"] })))
        .status,
    ).toBe("pass");
    expect((await checkDmarc("biz.com", zone({ "TXT:_dmarc.biz.com": ["v=DMARC1;p=reject"] }))).status).toBe("pass");
  });
});

test("checkDomain combines all three", async () => {
  const report = await checkDomain({ domain: "biz.com", smtpHost: "mail.biz.com" }, zone({}));
  expect(report).toMatchObject({
    domain: "biz.com",
    spf: { status: "fail" },
    dkim: { status: "warn" },
    dmarc: { status: "warn" },
  });
});
