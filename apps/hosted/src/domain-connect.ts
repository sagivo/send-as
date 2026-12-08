/**
 * Domain Connect (https://www.domainconnect.org): one-click DNS setup. The website sends the user to their DNS host
 * (Cloudflare, GoDaddy, IONOS…) with our records already filled in; they only approve. Needs a signed link, so the
 * private key lives here and nowhere else. The template is domain-connect/getsendas.com.email.json (submitted to
 * github.com/Domain-Connect/Templates). Off until DOMAIN_CONNECT_PRIVATE_KEY is set.
 *
 * Only a domain name and the DNS records the user is about to publish anyway pass through; nothing is stored.
 */

export const PROVIDER_ID = "getsendas.com";
export const SERVICE_ID = "email";
export const DEFAULT_KEY_LABEL = "_dcpubkeyv1";

export interface ProviderRecord {
  type?: string;
  name?: string;
  value?: string;
  priority?: number;
}

/** What the template's variables are filled with: the mail provider's three records for a domain. */
export interface TemplateValues {
  mx: string;
  spf: string;
  dkim: string;
}

const unquote = (value: string) => value.trim().replace(/^"([\s\S]*)"$/, "$1");

/**
 * Maps the provider's records onto the template's variables, or null if they don't match the template exactly
 * (a different record set must fall back to manual setup, never a partial one-click apply).
 * `host` is the email domain's label(s) below its zone ("" when it is the zone), which provider names carry.
 */
export function templateValues(records: ProviderRecord[], host: string): TemplateValues | null {
  const at = (label: string) => (host ? `${label}.${host}` : label);
  const found: Partial<TemplateValues> = {};
  for (const record of records) {
    const type = (record.type ?? "").toUpperCase();
    const name = (record.name ?? "").trim().toLowerCase();
    const value = unquote(record.value ?? "");
    if (!value) return null;
    if (type === "MX" && name === at("send") && !found.mx && (record.priority ?? 10) === 10)
      found.mx = value.replace(/\.$/, "");
    else if (type === "TXT" && name === at("send") && /^v=spf1\s/.test(value) && !found.spf) found.spf = value;
    else if (type === "TXT" && name === at("resend._domainkey") && /^p=/.test(value) && !found.dkim) found.dkim = value;
    else return null;
  }
  return found.mx && found.spf && found.dkim ? (found as TemplateValues) : null;
}

/** RFC 3986 percent-encoding, as the Domain Connect signature requires. */
const enc = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const base64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

function pkcs8(pem: string): ArrayBuffer | null {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s/g, "");
  try {
    return Uint8Array.from(atob(body), (c) => c.charCodeAt(0)).buffer;
  } catch {
    return null;
  }
}

/**
 * The signed query string for the apply URL: parameters sorted by name, then `key` and `sig` last, as the spec requires.
 * `zone` is the domain's DNS zone; `host` the part of the email domain below it.
 */
export async function signedQuery(
  privateKeyPem: string,
  keyLabel: string,
  zone: string,
  host: string,
  values: TemplateValues,
): Promise<string | null> {
  const der = pkcs8(privateKeyPem);
  if (!der) return null;
  const params: [string, string][] = [
    ["domain", zone],
    ...(host ? ([["host", host]] as [string, string][]) : []),
    ["mx", values.mx],
    ["spf", values.spf],
    ["dkim", values.dkim],
  ];
  const canonical = params
    .map(([k, v]) => [enc(k), enc(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  try {
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
      "sign",
    ]);
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(canonical));
    return `${canonical}&key=${enc(keyLabel)}&sig=${enc(base64(signature))}`;
  } catch {
    return null;
  }
}

export interface Discovery {
  /** The host's name for itself ("Cloudflare"). */
  provider: string;
  /** Where its one-click flow lives (https). */
  syncUrl: string;
}

const HOST_RE = /^(?=.{4,253}(\/|$))([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(\/[a-z0-9._~/-]*)?$/i;

/**
 * Asks the zone's DNS host whether it supports Domain Connect (the `_domainconnect` TXT record, then its settings).
 * Done here because hosts don't allow browser requests. The TXT value comes from the user's own zone, so it must be
 * a plain public hostname (no IPs, ports or credentials) and the result must be https.
 */
export async function discover(zone: string, fetchFn: typeof fetch): Promise<Discovery | null> {
  try {
    const dns = await fetchFn(`https://cloudflare-dns.com/dns-query?name=${enc(`_domainconnect.${zone}`)}&type=TXT`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!dns.ok) return null;
    const answer = ((await dns.json()) as { Answer?: { type: number; data: string }[] }).Answer?.find(
      (a) => a.type === 16,
    );
    const target = answer && unquote(answer.data).toLowerCase();
    if (!target || !HOST_RE.test(target)) return null;
    const response = await fetchFn(`https://${target.replace(/\/$/, "")}/v2/${enc(zone)}/settings`, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const settings = (await response.json()) as {
      providerDisplayName?: string;
      providerName?: string;
      urlSyncUX?: string;
    };
    const url = new URL(settings.urlSyncUX ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    const provider = (settings.providerDisplayName || settings.providerName || "").trim().slice(0, 60);
    return provider ? { provider, syncUrl: url.href.replace(/\/$/, "") } : null;
  } catch {
    return null;
  }
}

/** The page the user approves on. */
export const applyUrl = (syncUrl: string, query: string) =>
  `${syncUrl}/v2/domainTemplates/providers/${PROVIDER_ID}/services/${SERVICE_ID}/apply?${query}`;
