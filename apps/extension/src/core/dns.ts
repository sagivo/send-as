import type { CheckStatus, DnsCheck, DnsReport } from "./types";

export type DnsType = "TXT" | "A" | "MX";
export type DnsLookup = (name: string, type: DnsType) => Promise<string[]>;

const TYPE_CODES: Record<DnsType, number> = { A: 1, MX: 15, TXT: 16 };

/** DNS-over-HTTPS through Cloudflare's resolver. Returns record data (TXT segments joined). */
export const dohLookup: DnsLookup = async (name, type) => {
  const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`;
  const response = await fetch(url, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`DNS lookup failed (${response.status})`);
  const body = (await response.json()) as { Answer?: { type: number; data: string }[] };
  return (body.Answer ?? [])
    .filter((answer) => answer.type === TYPE_CODES[type])
    .map((answer) => (type === "TXT" ? answer.data.replace(/"\s+"/g, "").replace(/^"|"$/g, "") : answer.data));
};

/** Selectors commonly used by hosting and mail providers (kept short: each is a subrequest). */
export const COMMON_DKIM_SELECTORS = [
  "default",
  "google",
  "selector1",
  "selector2",
  "k1",
  "k2",
  "k3",
  "s1",
  "s2",
  "mail",
  "dkim",
  "smtp",
  "mandrill",
  "cf2024-1",
  "resend",
  "fm1",
];

const status = (value: CheckStatus, title: string, detail: string): DnsCheck => ({ status: value, title, detail });

// ---- SPF ----------------------------------------------------------------

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

export function inCidr(ip: string, cidr: string): boolean {
  const [base = "", bits = "32"] = cidr.split("/");
  const a = ipv4ToInt(ip);
  const b = ipv4ToInt(base);
  const length = Number(bits);
  if (a === null || b === null || !(length >= 0 && length <= 32)) return false;
  if (length === 0) return true;
  const mask = (0xffffffff << (32 - length)) >>> 0;
  return (a & mask) === (b & mask);
}

interface SpfState {
  lookups: number;
  covered: Set<string>;
  tooMany: boolean;
  /** Every domain pulled in through include:/redirect=. */
  included: Set<string>;
}

async function spfTxt(domain: string, lookup: DnsLookup): Promise<string[]> {
  const txt = await lookup(domain, "TXT").catch(() => []);
  return txt.filter((record) => /^v=spf1(\s|$)/i.test(record));
}

async function collect(
  domain: string,
  ips: string[],
  lookup: DnsLookup,
  state: SpfState,
  depth = 0,
): Promise<string | null> {
  const [record] = await spfTxt(domain, lookup);
  if (!record || depth > 10) return null;
  let allQualifier: string | null = null;
  for (const term of record.split(/\s+/).slice(1)) {
    const match = /^([+\-~?])?([a-z0-9]+)(?:[:=](\S+?))?(\/\d+)?(?:\/\/\d+)?$/i.exec(term);
    if (!match) continue;
    const qualifier = match[1] ?? "+";
    const mechanism = match[2]!.toLowerCase();
    const arg = match[3];
    const cidrSuffix = match[4] ?? "";
    if (mechanism === "all") allQualifier = qualifier;
    else if (mechanism === "ip4" && arg) {
      const cidr = `${arg}${cidrSuffix}`;
      for (const ip of ips) if (inCidr(ip, cidr)) state.covered.add(ip);
    } else if (["a", "mx", "include", "redirect", "exists", "ptr"].includes(mechanism)) {
      if (++state.lookups > 10) {
        state.tooMany = true;
        return allQualifier;
      }
      const target = (arg ?? domain).toLowerCase();
      if (mechanism === "a" || mechanism === "mx") {
        const hosts =
          mechanism === "a"
            ? [target]
            : (await lookup(target, "MX").catch(() => [])).map((mx) => mx.split(" ")[1]?.replace(/\.$/, "") ?? "");
        for (const host of hosts.filter(Boolean)) {
          const addresses = await lookup(host, "A").catch(() => []);
          for (const ip of ips) {
            if (addresses.some((address) => inCidr(ip, `${address}${cidrSuffix || "/32"}`))) state.covered.add(ip);
          }
        }
      } else if (mechanism === "include" || mechanism === "redirect") {
        state.included.add(target);
        const inner = await collect(target, ips, lookup, state, depth + 1);
        if (mechanism === "redirect") allQualifier = inner;
      }
    }
  }
  return allQualifier;
}

export async function checkSpf(
  domain: string,
  /** SMTP host whose IPs must be covered (relay transport), or null. */
  smtpHost: string | null,
  lookup: DnsLookup,
  /** A provider's SPF include (API transports), e.g. "sendgrid.net". */
  expectInclude: string | null = null,
): Promise<DnsCheck> {
  const records = await spfTxt(domain, lookup).catch(() => null);
  if (records === null) return status("warn", "SPF", "We couldn't look up your DNS right now. Try again in a minute.");
  if (!records.length) {
    return status(
      "fail",
      "SPF is missing",
      `Add a TXT record on ${domain} that authorizes your SMTP provider, e.g. "v=spf1 include:YOUR-PROVIDER ~all". Without it, Gmail and others may reject or spam-fold your mail.`,
    );
  }
  if (records.length > 1) {
    const cloudflare = records.some((record) => record.includes("_spf.mx.cloudflare.net"));
    return status(
      "fail",
      "Multiple SPF records",
      `${domain} has ${records.length} SPF records, but a domain may have only one: receivers treat several as an error. Merge them into a single record${
        cloudflare
          ? " (keep Cloudflare Email Routing's include:_spf.mx.cloudflare.net and add your sender's include to that same record)"
          : ""
      }.`,
    );
  }
  const ips = smtpHost ? (await lookup(smtpHost, "A").catch(() => [])).filter((ip) => ipv4ToInt(ip) !== null) : [];
  const state: SpfState = { lookups: 0, covered: new Set(), tooMany: false, included: new Set() };
  const all = await collect(domain, ips, lookup, state);
  if (state.tooMany) {
    return status(
      "fail",
      "SPF has too many lookups",
      "Your SPF record needs more than 10 DNS lookups, which makes it invalid. Remove unused include: entries.",
    );
  }
  if (all === "+")
    return status(
      "fail",
      "SPF allows everyone",
      'Your record ends in "+all", which authorizes any server. Use "~all" or "-all".',
    );
  if (all === null || all === "?") {
    return status(
      "warn",
      "SPF has no strict policy",
      'Finish your SPF record with "~all" (or "-all") so receivers know to distrust other servers.',
    );
  }
  if (expectInclude && ![...state.included].some((d) => d === expectInclude || d.endsWith(`.${expectInclude}`))) {
    return status(
      "warn",
      "SPF doesn't mention your provider",
      `Your SPF record doesn't include ${expectInclude}. Add "include:${expectInclude}" to your existing record (never a second SPF record), before the "all", so your provider's servers are authorized, unless your provider signs with DKIM and handles alignment itself (most do for DMARC).`,
    );
  }
  if (ips.length && !state.covered.size) {
    return status(
      "warn",
      "SPF may not cover your SMTP server",
      `${smtpHost} (${ips.join(", ")}) isn't listed directly in your SPF record. That's normal if your provider sends from other servers, but make sure its include: entry is present. Send a test to confirm.`,
    );
  }
  return status(
    "pass",
    "SPF is set up",
    ips.length ? `${smtpHost} is authorized by your SPF record.` : "A valid SPF record is published.",
  );
}

// ---- DKIM ---------------------------------------------------------------

export async function checkDkim(domain: string, lookup: DnsLookup, selector?: string | null): Promise<DnsCheck> {
  const selectors = selector ? [selector] : COMMON_DKIM_SELECTORS;
  const results = await Promise.all(
    selectors.map(async (name) => {
      const records = await lookup(`${name}._domainkey.${domain}`, "TXT").catch(() => []);
      const key = records.find((record) => /v=DKIM1|k=rsa|p=/i.test(record));
      return key ? { name, revoked: /p=\s*(;|$)/i.test(key) } : null;
    }),
  );
  const found = results.filter((r): r is { name: string; revoked: boolean } => !!r);
  const active = found.filter((r) => !r.revoked);
  if (active.length) {
    return status(
      "pass",
      "DKIM is published",
      `Found a signing key at ${active.map((r) => `${r.name}._domainkey`).join(", ")}.`,
    );
  }
  if (found.length)
    return status(
      "fail",
      "DKIM key is revoked",
      `The key at ${found[0]!.name}._domainkey.${domain} is empty (revoked). Publish an active key.`,
    );
  if (selector) {
    return status(
      "fail",
      "DKIM selector not found",
      `No DKIM key at ${selector}._domainkey.${domain}. Check the selector name and the DNS record your provider gave you.`,
    );
  }
  return status(
    "warn",
    "No DKIM key found",
    `We checked ${COMMON_DKIM_SELECTORS.length} common selectors on ${domain}. Turn on DKIM signing at your SMTP provider and publish the record it gives you. If you already did, enter your selector below to re-check.`,
  );
}

// ---- DMARC --------------------------------------------------------------

export async function checkDmarc(domain: string, lookup: DnsLookup): Promise<DnsCheck> {
  const records = (await lookup(`_dmarc.${domain}`, "TXT").catch(() => [])).filter((r) => /^v=DMARC1/i.test(r));
  if (!records.length) {
    return status(
      "warn",
      "DMARC is missing",
      `Add a TXT record at _dmarc.${domain}: "v=DMARC1; p=none; rua=mailto:you@${domain}". Gmail now expects DMARC for domains that send mail.`,
    );
  }
  const policy = /(?:^|;)\s*p=(\w+)/i.exec(records[0]!)?.[1]?.toLowerCase();
  if (policy === "quarantine" || policy === "reject")
    return status("pass", "DMARC is enforced", `Policy is p=${policy}.`);
  if (policy === "none") {
    return status(
      "warn",
      "DMARC is monitor-only",
      "p=none works for delivery but doesn't stop others spoofing your domain. Move to p=quarantine once SPF and DKIM pass.",
    );
  }
  return status("warn", "DMARC record looks incomplete", "The record has no valid p= policy tag.");
}

export async function checkDomain(
  input: { domain: string; smtpHost?: string | null; expectInclude?: string | null; dkimSelector?: string | null },
  lookup: DnsLookup = dohLookup,
): Promise<DnsReport> {
  const [spf, dkim, dmarc] = await Promise.all([
    checkSpf(input.domain, input.smtpHost ?? null, lookup, input.expectInclude ?? null),
    checkDkim(input.domain, lookup, input.dkimSelector),
    checkDmarc(input.domain, lookup),
  ]);
  return { domain: input.domain, spf, dkim, dmarc, checkedAt: new Date().toISOString() };
}
