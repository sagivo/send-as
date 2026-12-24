/**
 * Browser client for the Send As relay's account API (apps/hosted). The website is static: this runs in the
 * visitor's browser and talks to the relay directly with the session token from Google sign-in.
 */

export interface ConnectLink {
  provider: string;
  url: string;
  manualCname?: string;
}

export interface Address {
  email: string;
  name: string;
  status: "verified" | "pending";
  /** Removed on a paid plan: keeps working until this time (ms, the next renewal), then it's gone. */
  removeAt?: number | null;
}

/** Removed for good: kept in the account's archive; it can't send and isn't billed. `archivedAt` is ms. */
export interface ArchivedAddress {
  email: string;
  name: string;
  archivedAt: number;
}

export interface BillingState {
  enforced: boolean;
  status: string;
  quantity: number;
  /** Addresses the plan pays for (not counting ones leaving at the next renewal). */
  addresses: number;
  pricePerAddressCents?: number;
  creditCents?: number;
  creditApplied?: boolean;
  dueTodayCents?: number;
}

export interface Me {
  email: string;
  domains: { domain: string; status: string }[];
  addresses: Address[];
  /** Newest first. Absent from an older relay. */
  archived?: ArchivedAddress[];
  billing: BillingState;
}

/** Live from Stripe for the dashboard; null fields when Stripe couldn't say. Times are ms. */
export interface BillingSummary {
  status: string;
  quantity: number;
  monthlyCents: number;
  renewsAt: number | null;
  cancelAt: number | null;
  card: { brand: string; last4: string } | null;
}

export interface DnsRecord {
  record?: string;
  type?: string;
  name?: string;
  value?: string;
  priority?: number;
  status?: string;
}

export interface DomainState {
  domain: string;
  status: "verified" | "pending";
  records: DnsRecord[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public stage?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
]);

export function createApi(base: string, token: () => string | null, fetchFn: typeof fetch = fetch) {
  const origin = new URL(base).origin;
  async function call<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    const bearer = token();
    if (auth && bearer) headers.authorization = `Bearer ${bearer}`;
    let response: Response;
    try {
      response = await fetchFn(`${origin}${path}`, {
        ...init,
        headers,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch {
      throw new ApiError("Couldn't reach Send As. Check your connection and try again.", 0);
    }
    const body = (await response.json().catch(() => null)) as (T & { message?: string; stage?: string }) | null;
    if (response.status === 401) throw new ApiError("Your sign-in expired. Please sign in again.", 401);
    if (!response.ok || !body)
      throw new ApiError(body?.message ?? `Something went wrong (${response.status}).`, response.status, body?.stage);
    return body;
  }
  const post = (body: unknown = {}): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

  return {
    signIn: (idToken: string, nonce: string) =>
      call<{ token: string; email: string }>("/auth/google", post({ idToken, nonce }), false),
    me: () => call<Me>("/v1/me"),
    /** Saves an address. `domain` is null before payment: domains are only registered once the plan is active. */
    addAddress: (email: string, name: string) =>
      call<{ address: Address; domain: DomainState | null }>("/v1/addresses", post({ email, name })),
    /** Subscribed accounts with a full plan: what one more address costs right now (null if Stripe can't say) and per month. */
    previewAddress: () =>
      call<{ quantity: number; monthlyCents: number; dueTodayCents: number | null }>(
        "/v1/billing/address-preview",
        post(),
      ),
    /** Buys one more address on the active plan: charges the prorated amount, saves the address, registers its domain. */
    buyAddress: (email: string, name: string) =>
      call<{ address: Address; domain: DomainState | null; quantity: number }>(
        "/v1/billing/address",
        post({ email, name }),
      ),
    /** On a paid plan the address stays until the next renewal (`removeAt`); otherwise it's removed now (null). */
    removeAddress: (email: string) =>
      call<{ ok: true; removeAt: number | null }>(`/v1/addresses/${encodeURIComponent(email)}`, { method: "DELETE" }),
    /** Keeps an address that was going to leave at the next renewal. */
    restoreAddress: (email: string) => call<{ ok: true }>(`/v1/addresses/${encodeURIComponent(email)}/restore`, post()),
    billingSummary: () => call<BillingSummary>("/v1/billing/summary"),
    /** Registers the domain for DNS setup (after payment); idempotent, returns its state and records. */
    setupDomain: (domain: string) => call<DomainState>("/v1/domains", post({ domain })),
    /** One-click DNS: a signed link where the zone's DNS host (Cloudflare, GoDaddy…) shows our records to approve. 404 when unavailable. */
    connectDomain: (domain: string, zone: string) =>
      call<ConnectLink>(`/v1/domains/${encodeURIComponent(domain)}/connect`, post({ zone, supportsManualCname: true })),
    checkDomain: (domain: string) => call<DomainState>(`/v1/domains/${encodeURIComponent(domain)}`),
    checkout: () => call<{ url: string; creditCents?: number; dueTodayCents?: number }>("/v1/billing/checkout", post()),
    confirmCheckout: (sessionId: string) =>
      call<{ ok: true; status: string; quantity: number }>("/v1/billing/confirm", post({ sessionId })),
    portal: () => call<{ url: string }>("/v1/billing/portal", post()),
  };
}

export type Api = ReturnType<typeof createApi>;

export const isSubscribed = (me: Me) => me.billing.quantity > 0 && ["active", "trialing"].includes(me.billing.status);
export const isPastDue = (me: Me) => ["past_due", "unpaid"].includes(me.billing.status);
/** Addresses that are staying: not the ones leaving at the next renewal (those show under Archived). */
export const activeAddresses = (me: Me) => me.addresses.filter((a) => a.removeAt == null);
export const leavingAddresses = (me: Me) => me.addresses.filter((a) => a.removeAt != null);
export const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();
export const isFreeWebmail = (email: string) => FREE_WEBMAIL_DOMAINS.has(domainOf(email));
export const recordType = (r: DnsRecord) => (r.type ?? "TXT").trim().toUpperCase();
export const recordName = (r: DnsRecord) => (r.name && r.name.trim() ? r.name.trim() : "@");
export const recordValue = (r: DnsRecord) => `${r.priority ? `${r.priority} ` : ""}${r.value ?? ""}`;
/** Sort DNS records by type, then name, without mutating the input array. */
export const sortDnsRecords = (records: DnsRecord[]): DnsRecord[] =>
  [...records].sort((a, b) => recordType(a).localeCompare(recordType(b)) || recordName(a).localeCompare(recordName(b)));
export const gmailFilterLink = (email: string) =>
  `https://mail.google.com/mail/u/0/#create-filter/from=${encodeURIComponent(email)}`;

export const formatDate = (ms: number) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(ms);

/** "Visa •••• 4242" */
export const cardLabel = (card: { brand: string; last4: string }) =>
  `${card.brand === "amex" ? "Amex" : card.brand.charAt(0).toUpperCase() + card.brand.slice(1)} •••• ${card.last4}`;

export function formatCents(cents: number): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}
