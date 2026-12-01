/**
 * Browser client for the Send As relay's account API (apps/hosted). The website is static: this runs in the
 * visitor's browser and talks to the relay directly with the session token from Google sign-in.
 */

export interface Address {
  email: string;
  name: string;
  status: "verified" | "pending";
}

export interface Me {
  email: string;
  domains: { domain: string; status: string }[];
  addresses: Address[];
  billing: { enforced: boolean; status: string; quantity: number; addresses: number };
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
  ) {
    super(message);
    this.name = "ApiError";
  }
}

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
    const body = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
    if (response.status === 401) throw new ApiError("Your sign-in expired. Please sign in again.", 401);
    if (!response.ok || !body)
      throw new ApiError(body?.message ?? `Something went wrong (${response.status}).`, response.status);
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
    checkout: () => call<{ url: string }>("/v1/billing/checkout", post()),
    portal: () => call<{ url: string }>("/v1/billing/portal", post()),
  };
}

export type Api = ReturnType<typeof createApi>;

export const isSubscribed = (me: Me) => me.billing.quantity > 0 && ["active", "trialing"].includes(me.billing.status);
export const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();
export const recordValue = (r: DnsRecord) => `${r.priority ? `${r.priority} ` : ""}${r.value ?? ""}`;
