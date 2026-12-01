/**
 * Browser client for the Send As relay's account API (apps/hosted). The website is static: this runs in the
 * visitor's browser and talks to the relay directly with the session token from Google sign-in.
 */

export interface Address {
  email: string;
  name: string;
  status: "verified" | "pending";
}

export interface BillingState {
  enforced: boolean;
  status: string;
  quantity: number;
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
  billing: BillingState;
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
    addAddress: (email: string, name: string) =>
      call<{ address: Address; domain: DomainState }>("/v1/addresses", post({ email, name })),
    removeAddress: (email: string) =>
      call<{ ok: true }>(`/v1/addresses/${encodeURIComponent(email)}`, { method: "DELETE" }),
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
export const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();
export const isFreeWebmail = (email: string) => FREE_WEBMAIL_DOMAINS.has(domainOf(email));
export const recordName = (r: DnsRecord) => (r.name && r.name.trim() ? r.name.trim() : "@");
export const recordValue = (r: DnsRecord) => `${r.priority ? `${r.priority} ` : ""}${r.value ?? ""}`;
export const gmailFilterLink = (email: string) =>
  `https://mail.google.com/mail/u/0/#create-filter/from=${encodeURIComponent(email)}`;

export function formatCents(cents: number): string {
  const dollars = cents / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}
