/**
 * DNS hosts for the account page's "Verify your domain" panel: detect who runs a domain's DNS from its nameservers,
 * deep-link to that host's DNS editor, show host-specific tips, and build a BIND zone file for hosts that import one.
 * Pure except `lookupZone`, which asks a public DNS-over-HTTPS resolver from the visitor's browser (never us).
 */

import { recordName, type DnsRecord } from "./api";

export interface ZoneImport {
  /** "file": the host uploads a .txt/.zone file; "paste": it takes the zone text in a box. */
  mode: "file" | "paste";
  /** Where the import lives in the host's dashboard. */
  where: string;
}

export interface DnsHost {
  id: string;
  name: string;
  /** Nameserver hostnames (lowercase, no trailing dot) that identify the host. */
  ns: RegExp[];
  /** The host's DNS editor for `zone` (the domain registered there), as deep as its URLs allow. */
  url: (zone: string) => string;
  /** Short, host-specific steps; shown above the records. */
  tips: string[];
  zoneImport?: ZoneImport;
}

const enc = encodeURIComponent;

export const DNS_HOSTS: DnsHost[] = [
  {
    id: "cloudflare",
    name: "Cloudflare",
    ns: [/\.ns\.cloudflare\.com$/],
    url: (zone) => `https://dash.cloudflare.com/?to=/:account/${enc(zone)}/dns/records`,
    tips: [
      "DNS → Records → Add record. Paste the Name as shown; Cloudflare adds your domain.",
      "Set Proxy status to DNS only (grey cloud) on the CNAME.",
    ],
    zoneImport: {
      mode: "file",
      where: "DNS → Records → Import and Export → Import (leave “Proxy imported records” off)",
    },
  },
  {
    id: "godaddy",
    name: "GoDaddy",
    ns: [/\.domaincontrol\.com$/],
    url: (zone) => `https://dcc.godaddy.com/control/portfolio/${enc(zone)}/settings?tab=dns`,
    tips: ["DNS Records → Add New Record. Enter the Name as shown in Name; GoDaddy adds your domain."],
  },
  {
    id: "namecheap",
    name: "Namecheap",
    ns: [/\.registrar-servers\.com$/],
    url: (zone) => `https://ap.www.namecheap.com/Domains/DomainControlPanel/${enc(zone)}/advancedns`,
    tips: [
      "Advanced DNS → Host Records → Add New Record. Put the Name in Host; Namecheap adds your domain.",
      "MX records go under Mail Settings: switch it to Custom MX first, then add the MX record there.",
    ],
  },
  {
    id: "route53",
    name: "Amazon Route 53",
    ns: [/^ns-\d+\.awsdns-\d+\.(com|net|org|co\.uk)$/],
    url: () => "https://console.aws.amazon.com/route53/v2/hostedzones",
    tips: [
      "Hosted zones → your domain → Create record. Record name is the Name as shown.",
      "For MX, the value is the priority, a space, then the server. Wrap TXT values in double quotes.",
    ],
    zoneImport: { mode: "paste", where: "Hosted zones → your domain → Import zone file" },
  },
  {
    id: "squarespace",
    name: "Squarespace Domains",
    // Google Domains moved to Squarespace and kept Google's nameservers; Google Cloud DNS uses the same ones.
    ns: [/\.googledomains\.com$/, /\.squarespacedns\.com$/],
    url: (zone) => `https://account.squarespace.com/domains/managed/${enc(zone)}/dns/dns-settings`,
    tips: [
      "DNS Settings → Custom records → Add record. Put the Name in Host.",
      "Using Google Cloud DNS instead? Choose it from the list below.",
    ],
  },
  {
    id: "gcloud",
    name: "Google Cloud DNS",
    ns: [],
    url: () => "https://console.cloud.google.com/net-services/dns/zones",
    tips: [
      "Cloud DNS → your zone → Add standard. DNS name is the Name as shown; MX data is the priority then the server.",
    ],
  },
  {
    id: "digitalocean",
    name: "DigitalOcean",
    ns: [/^ns\d\.digitalocean\.com$/],
    url: (zone) => `https://cloud.digitalocean.com/networking/domains/${enc(zone)}`,
    tips: ["Networking → Domains → your domain. Put the Name in Hostname; DigitalOcean adds your domain."],
  },
  {
    id: "vercel",
    name: "Vercel",
    ns: [/\.vercel-dns\.com$/],
    url: () => "https://vercel.com/dashboard/domains",
    tips: ["Domains → your domain → DNS Records. Put the Name in Name; Vercel adds your domain."],
  },
  {
    id: "porkbun",
    name: "Porkbun",
    ns: [/\.porkbun\.com$/],
    url: () => "https://porkbun.com/account/domainsSpeedy",
    tips: ["Domain Management → DNS next to your domain. Put the Name in Host; Porkbun adds your domain."],
  },
  {
    id: "namecom",
    name: "Name.com",
    ns: [/\.name\.com$/],
    url: (zone) => `https://www.name.com/account/domain/details/${enc(zone)}#dns`,
    tips: ["Manage DNS Records. Put the Name in Host; Name.com adds your domain."],
  },
  {
    id: "hover",
    name: "Hover",
    ns: [/\.hover\.com$/],
    url: (zone) => `https://www.hover.com/control_panel/domain/${enc(zone)}/dns`,
    tips: ["DNS → Add a record. Put the Name in Hostname; Hover adds your domain."],
  },
  {
    id: "ionos",
    name: "IONOS",
    ns: [/\.ui-dns\.(com|de|org|biz)$/],
    url: () => "https://my.ionos.com/domains",
    tips: ["Domains & SSL → your domain → DNS → Add record. Put the Name in Host name."],
  },
  {
    id: "ovh",
    name: "OVHcloud",
    ns: [/\.ovh\.(net|ca)$/],
    url: (zone) => `https://www.ovh.com/manager/#/web/domain/${enc(zone)}/zone`,
    tips: ["DNS zone → Add an entry. Put the Name in Subdomain."],
  },
  {
    id: "gandi",
    name: "Gandi",
    ns: [/\.gandi\.net$/],
    url: () => "https://admin.gandi.net/domain/",
    tips: ["Domain → your domain → DNS Records → Add record. Put the Name in Name."],
  },
  {
    id: "hetzner",
    name: "Hetzner DNS",
    ns: [/\.ns\.hetzner\.(com|de)$/, /\.your-server\.de$/, /^ns\d?\.first-ns\.de$/],
    url: () => "https://dns.hetzner.com/",
    tips: ["Your zone → Add record. Put the Name in Name."],
    zoneImport: { mode: "paste", where: "Your zone → Import Zonefile" },
  },
  {
    id: "wix",
    name: "Wix",
    ns: [/\.wixdns\.net$/],
    url: () => "https://manage.wix.com/account/domains",
    tips: ["Domains → ⋯ → Manage DNS Records. Put the Name in Host name."],
  },
  {
    id: "dynadot",
    name: "Dynadot",
    ns: [/\.dynadot\.com$/],
    url: () => "https://www.dynadot.com/account/domain/name/list.html",
    tips: ["My Domains → your domain → DNS Settings. Put the Name in Subdomain."],
  },
  {
    id: "namesilo",
    name: "NameSilo",
    ns: [/\.dnsowl\.com$/],
    url: () => "https://www.namesilo.com/account_domains.php",
    tips: ["Domain Manager → Manage DNS (the globe icon). Put the Name in Hostname."],
  },
  {
    id: "azure",
    name: "Azure DNS",
    ns: [/\.azure-dns\.(com|net|org|info)$/],
    url: () => "https://portal.azure.com/#browse/Microsoft.Network%2FdnsZones",
    tips: ["DNS zones → your zone → + Record set. Put the Name in Name."],
  },
];

export const hostById = (id: string) => DNS_HOSTS.find((host) => host.id === id) ?? null;

const clean = (ns: string) => ns.trim().toLowerCase().replace(/\.$/, "");

/** The DNS host whose nameservers these are, or null (unknown host, cPanel, registrar we don't know…). */
export function detectHost(nameservers: string[]): DnsHost | null {
  const names = nameservers.map(clean).filter(Boolean);
  return DNS_HOSTS.find((host) => names.some((ns) => host.ns.some((re) => re.test(ns)))) ?? null;
}

export interface ZoneInfo {
  /** The zone the domain lives in (the domain itself, or a parent for an address on a subdomain). */
  zone: string;
  nameservers: string[];
}

type DohAnswer = { name: string; type: number; data: string };
export type DohFetch = (name: string, type: "NS") => Promise<{ Answer?: DohAnswer[]; Authority?: DohAnswer[] }>;

const NS = 2;
const SOA = 6;

export const cloudflareDoh: DohFetch = async (name, type) => {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${enc(name)}&type=${type}`, {
    headers: { accept: "application/dns-json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`DNS lookup failed (${response.status})`);
  return response.json();
};

/** Finds the zone holding `domain` and its nameservers (walking up for subdomains). Null if DNS can't tell. */
export async function lookupZone(domain: string, doh: DohFetch = cloudflareDoh): Promise<ZoneInfo | null> {
  let name = clean(domain);
  for (let i = 0; i < 4 && name.includes("."); i++) {
    const body = await doh(name, "NS");
    const nameservers = (body.Answer ?? []).filter((a) => a.type === NS).map((a) => clean(a.data));
    if (nameservers.length) return { zone: name, nameservers };
    // No NS here: the SOA in the authority section names the enclosing zone.
    const soa = (body.Authority ?? []).find((a) => a.type === SOA);
    const parent = soa && clean(soa.name);
    name = parent && name.endsWith(`.${parent}`) ? parent : name.slice(name.indexOf(".") + 1);
  }
  return null;
}

/** Fully-qualified owner name for a record shown relative to `domain`. */
export function fqdn(record: DnsRecord, domain: string): string {
  const name = recordName(record);
  const base = clean(domain);
  if (name === "@") return `${base}.`;
  const bare = clean(name);
  return bare === base || bare.endsWith(`.${base}`) ? `${bare}.` : `${bare}.${base}.`;
}

/** A TXT value as BIND character-strings: quoted, escaped, split at 255 bytes. */
function txtData(value: string): string {
  const chunks = value.match(/[\s\S]{1,255}/g) ?? [""];
  return chunks.map((c) => `"${c.replace(/[\\"]/g, (m) => `\\${m}`)}"`).join(" ");
}

const absolute = (host: string) => (host.endsWith(".") ? host : `${host}.`);

/**
 * A BIND zone file with the records still to add (verified ones are skipped so imports don't duplicate them).
 * Owner names are absolute, so it's correct whichever zone the host imports it into.
 */
export function zoneFile(domain: string, records: DnsRecord[]): string {
  const lines = records
    .filter((r) => r.status !== "verified" && r.value)
    .map((r) => {
      const type = (r.type ?? "TXT").toUpperCase();
      const value = r.value!.trim();
      const data =
        type === "TXT"
          ? txtData(value)
          : type === "MX"
            ? `${r.priority ?? 10} ${absolute(value)}`
            : type === "CNAME"
              ? absolute(value)
              : value;
      return `${fqdn(r, domain)}\t3600\tIN\t${type}\t${data}`;
    });
  return [`; Send As DNS records for ${clean(domain)}`, ...lines, ""].join("\n");
}
