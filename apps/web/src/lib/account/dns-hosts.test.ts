import { describe, expect, test } from "bun:test";
import type { DnsRecord } from "./api";
import { DNS_HOSTS, detectHost, fqdn, hostById, lookupZone, zoneFile, type DohFetch } from "./dns-hosts";

describe("detectHost", () => {
  const cases: [string[], string | null][] = [
    [["ada.ns.cloudflare.com.", "bob.ns.cloudflare.com."], "cloudflare"],
    [["NS01.DOMAINCONTROL.COM"], "godaddy"],
    [["dns1.registrar-servers.com"], "namecheap"],
    [["ns-123.awsdns-45.org", "ns-9.awsdns-01.co.uk"], "route53"],
    [["ns-cloud-a1.googledomains.com"], "squarespace"],
    [["ns1.digitalocean.com"], "digitalocean"],
    [["ns1.vercel-dns.com"], "vercel"],
    [["curitiba.ns.porkbun.com"], "porkbun"],
    [["ns1080.ui-dns.de"], "ionos"],
    [["dns200.anycast.me", "ns200.anycast.me"], null],
    [["ns1.bluehost.com"], null],
    [[], null],
  ];
  for (const [ns, id] of cases)
    test(`${ns.join(",") || "(none)"} → ${id}`, () => expect(detectHost(ns)?.id ?? null).toBe(id));

  test("every host has a unique id, an https link, and tips", () => {
    expect(new Set(DNS_HOSTS.map((x) => x.id)).size).toBe(DNS_HOSTS.length);
    for (const host of DNS_HOSTS) {
      expect(new URL(host.url("example.com")).protocol).toBe("https:");
      expect(host.tips.length).toBeGreaterThan(0);
    }
    expect(hostById("nope")).toBeNull();
  });

  test("deep links carry the zone where the host supports it", () => {
    expect(hostById("cloudflare")!.url("acme.io")).toBe(
      "https://dash.cloudflare.com/?to=/:account/acme.io/dns/records",
    );
    expect(hostById("namecheap")!.url("acme.io")).toContain("/DomainControlPanel/acme.io/advancedns");
  });
});

describe("lookupZone", () => {
  const fake =
    (zones: Record<string, string[]>): DohFetch =>
    async (name) => {
      if (zones[name]) return { Answer: zones[name].map((data) => ({ name, type: 2, data: `${data}.` })) };
      const parent = Object.keys(zones).find((z) => name.endsWith(`.${z}`));
      return { Authority: parent ? [{ name: `${parent}.`, type: 6, data: "soa" }] : [] };
    };

  test("apex domain", async () => {
    expect(await lookupZone("acme.io", fake({ "acme.io": ["a.ns.cloudflare.com"] }))).toEqual({
      zone: "acme.io",
      nameservers: ["a.ns.cloudflare.com"],
    });
  });

  test("subdomain walks up to its zone via the SOA", async () => {
    const seen: string[] = [];
    const doh: DohFetch = async (name, type) => (
      seen.push(name),
      fake({ "acme.co.uk": ["ns1.digitalocean.com"] })(name, type)
    );
    expect((await lookupZone("mail.eu.acme.co.uk", doh))?.zone).toBe("acme.co.uk");
    expect(seen).toEqual(["mail.eu.acme.co.uk", "acme.co.uk"]);
  });

  test("unknown domain → null", async () => {
    expect(await lookupZone("nope.example", fake({}))).toBeNull();
  });
});

describe("zone file", () => {
  const records: DnsRecord[] = [
    { record: "DKIM", type: "TXT", name: "resend._domainkey", value: 'p=MIGf"x\\y', status: "not_started" },
    { record: "SPF", type: "MX", name: "send", value: "feedback-smtp.us-east-1.amazonses.com", priority: 10 },
    { record: "SPF", type: "TXT", name: "send", value: "v=spf1 include:amazonses.com ~all" },
    { record: "Tracking", type: "CNAME", name: "links", value: "track.example.net." },
    { record: "Done", type: "TXT", name: "old", value: "x", status: "verified" },
  ];

  test("absolute names, quoted TXT, MX priority, verified skipped", () => {
    const text = zoneFile("acme.io", records);
    expect(text.split("\n")).toEqual([
      "; Send As DNS records for acme.io",
      'resend._domainkey.acme.io.\t3600\tIN\tTXT\t"p=MIGf\\"x\\\\y"',
      "send.acme.io.\t3600\tIN\tMX\t10 feedback-smtp.us-east-1.amazonses.com.",
      'send.acme.io.\t3600\tIN\tTXT\t"v=spf1 include:amazonses.com ~all"',
      "links.acme.io.\t3600\tIN\tCNAME\ttrack.example.net.",
      "",
    ]);
  });

  test("long TXT values split into 255-byte strings", () => {
    const line = zoneFile("acme.io", [{ type: "TXT", name: "k", value: "a".repeat(300) }]).split("\n")[1]!;
    expect(line.endsWith(`"${"a".repeat(255)}" "${"a".repeat(45)}"`)).toBe(true);
  });

  test("fqdn handles @, relative and already-absolute names", () => {
    expect(fqdn({ name: "" }, "acme.io")).toBe("acme.io.");
    expect(fqdn({ name: "send" }, "Acme.io.")).toBe("send.acme.io.");
    expect(fqdn({ name: "send.acme.io" }, "acme.io")).toBe("send.acme.io.");
  });
});
