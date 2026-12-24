import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { privatePem, verifies } from "../test/dc-keys";
import { applyUrl, discover, signedQuery, templateValues, type ProviderRecord } from "./domain-connect";

const records = (host = ""): ProviderRecord[] => {
  const at = (l: string) => (host ? `${l}.${host}` : l);
  return [
    { type: "MX", name: at("send"), value: "feedback-smtp.us-east-1.amazonses.com", priority: 10 },
    { type: "TXT", name: at("send"), value: "v=spf1 include:amazonses.com ~all" },
    { type: "TXT", name: at("resend._domainkey"), value: "p=MIGfMA0GCSq" },
  ];
};

describe("templateValues", () => {
  test("maps the provider's records onto the template variables", () => {
    expect(templateValues(records(), "")).toEqual({ region: "us-east-1", dkim: "MIGfMA0GCSq", forge: false });
  });
  test("recognizes only the fixed Forge return path below the requested host", () => {
    const forge = { type: "CNAME", name: "rsend.mail", value: "send.forge.rmta.net." };
    expect(templateValues([...records("mail"), forge], "mail")?.forge).toBe(true);
    expect(templateValues([...records(), forge], "")).toBeNull();
    expect(templateValues([...records("mail"), forge, forge], "mail")).toBeNull();
    expect(templateValues([...records("mail"), { ...forge, value: "other.example" }], "mail")).toBeNull();
  });
  test("names below the zone carry the subdomain; quotes and a trailing dot are tolerated", () => {
    const rows = records("mail").map((r) =>
      r.type === "TXT" ? { ...r, value: `"${r.value}"` } : { ...r, value: `${r.value}.` },
    );
    expect(templateValues(rows, "mail")?.region).toBe("us-east-1");
    expect(templateValues(records("mail"), "")).toBeNull();
  });
  test("any record the template doesn't cover, or a missing one, means no one-click", () => {
    expect(
      templateValues([...records(), { type: "MX", name: "@", value: "inbound.example.com", priority: 10 }], ""),
    ).toBeNull();
    expect(templateValues(records().slice(1), "")).toBeNull();
    expect(
      templateValues([{ type: "MX", name: "send", value: "x.example.com", priority: 20 }, ...records().slice(1)], ""),
    ).toBeNull();
    expect(templateValues([], "")).toBeNull();
    // A different mail host or SPF policy isn't what the template writes.
    expect(
      templateValues(
        records().map((r) => (r.type === "MX" ? { ...r, value: "mx.other.com" } : r)),
        "",
      ),
    ).toBeNull();
    expect(
      templateValues(
        records().map((r) =>
          r.type === "TXT" && r.name === "send" ? { ...r, value: "v=spf1 include:other.com ~all" } : r,
        ),
        "",
      ),
    ).toBeNull();
  });
});

describe("signedQuery", () => {
  const values = templateValues(records("mail"), "mail")!;
  test("sorts parameters, ends with key then sig, and verifies", async () => {
    const query = (await signedQuery(privatePem, "_dcpubkeyv1", "acme.io", "mail", values))!;
    expect(query).toMatch(
      /^dkim=MIGfMA0GCSq&domain=acme\.io&groupId=sending&host=mail&region=us-east-1&key=_dcpubkeyv1&sig=.+$/,
    );
    expect(await verifies(query)).toBe(true);
    expect(await verifies(query.replace("&groupId=sending", ""))).toBe(false);
    expect(await verifies(query.replace("acme.io", "evil.io"))).toBe(false);
  });
  test("no host parameter at the apex; bad key material gives null", async () => {
    const query = (await signedQuery(privatePem, "_dcpubkeyv1", "acme.io", "", values))!;
    expect(query).not.toContain("host=");
    expect(await signedQuery("not a key", "_dcpubkeyv1", "acme.io", "", values)).toBeNull();
  });
});

describe("discover", () => {
  const doh = (data: string) => Response.json({ Answer: [{ type: 16, data: `"${data}"` }] });
  const fake = (txt: string, settings: unknown, urls: string[] = [], support = new Response(null)) =>
    (async (url: string) => {
      urls.push(url);
      if (url.endsWith("/services/email")) return support;
      return url.includes("cloudflare-dns.com") ? doh(txt) : Response.json(settings);
    }) as unknown as typeof fetch;
  const settings = {
    providerDisplayName: "Cloudflare",
    urlSyncUX: "https://dash.cloudflare.com/domainconnect",
    urlAPI: "https://api.cloudflare.com/client/v4/dns/domainconnect/",
  };

  test("reads the host's name and one-click URL", async () => {
    const urls: string[] = [];
    expect(await discover("acme.io", fake("api.cloudflare.com/client/v4/dns/domainconnect", settings, urls))).toEqual({
      provider: "Cloudflare",
      syncUrl: "https://dash.cloudflare.com/domainconnect",
    });
    expect(urls[1]).toBe("https://api.cloudflare.com/client/v4/dns/domainconnect/v2/acme.io/settings");
    expect(urls[2]).toBe(`${settings.urlAPI}v2/domainTemplates/providers/getsendas.com/services/email`);
  });
  test("uses Workers-compatible fetch and refuses redirects at either provider endpoint", async () => {
    for (const redirectAt of [0, 1, 2]) {
      const modes: (RequestRedirect | undefined)[] = [];
      const result = await discover("acme.io", (async (url: string, init?: RequestInit) => {
        if (url.includes("cloudflare-dns.com")) return doh("dc.example.com");
        modes.push(init?.redirect);
        if (modes.length === redirectAt) return Response.redirect("https://elsewhere.example/");
        return Response.json(modes.length === 1 ? settings : { version: 1 });
      }) as unknown as typeof fetch);
      expect(modes).toEqual(redirectAt === 1 ? ["manual"] : ["manual", "manual"]);
      expect(result?.provider ?? null).toBe(redirectAt ? null : "Cloudflare");
    }
  });
  test("keeps manual setup until the provider has imported our template", async () => {
    for (const support of [
      Response.json({ error: "unknown template" }, { status: 404 }),
      new Response(null, { status: 503 }),
      new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } }),
    ]) {
      expect(await discover("acme.io", fake("dc.example.com", settings, [], support))).toBeNull();
    }
    for (const urlAPI of [undefined, "http://dc.example.com", "https://127.0.0.1", "https://a@dc.example.com"]) {
      const urls: string[] = [];
      expect(await discover("acme.io", fake("dc.example.com", { ...settings, urlAPI }, urls))).toBeNull();
      expect(urls).toHaveLength(2);
    }
  });
  test("refuses IPs, ports, credentials, non-https and a missing record", async () => {
    for (const txt of [
      "127.0.0.1",
      "localhost",
      "evil.example.com:8080",
      "user@evil.example.com",
      "evil.example.com/a?b=c",
    ])
      expect(await discover("acme.io", fake(txt, settings))).toBeNull();
    expect(
      await discover("acme.io", fake("dc.example.com", { ...settings, urlSyncUX: "http://dash.example.com" })),
    ).toBeNull();
    expect(await discover("acme.io", fake("dc.example.com", { providerDisplayName: "X" }))).toBeNull();
    expect(await discover("acme.io", (async () => Response.json({})) as unknown as typeof fetch)).toBeNull();
  });
  test("applyUrl", () => {
    expect(applyUrl("https://dash.cloudflare.com/domainconnect", "domain=acme.io")).toBe(
      "https://dash.cloudflare.com/domainconnect/v2/domainTemplates/providers/getsendas.com/services/email/apply?domain=acme.io",
    );
  });
});

describe("template file", () => {
  const template = JSON.parse(
    readFileSync(new URL("../domain-connect/getsendas.com.email.json", import.meta.url), "utf8"),
  );
  test("matches what the code fills in", () => {
    expect(template.version).toBe(2);
    expect(template.providerId).toBe("getsendas.com");
    expect(template.serviceId).toBe("email");
    expect(template.syncPubKeyDomain).toBe("getsendas.com");
    expect(template.syncBlock).toBe(false);
    const used = new Set<string>(
      JSON.stringify(template.records)
        .match(/%[a-z]+%/g)
        ?.map((v) => v.slice(1, -1)),
    );
    expect([...used].sort()).toEqual(["dkim", "region"]);
    expect(
      template.records.map((r: { type: string; host: string; groupId: string }) => `${r.groupId} ${r.type} ${r.host}`),
    ).toEqual(["sending MX send", "sending SPFM send", "sending TXT resend._domainkey", "forge CNAME rsend"]);
    expect(template.records[3].pointsTo).toBe("send.forge.rmta.net");
  });
});
