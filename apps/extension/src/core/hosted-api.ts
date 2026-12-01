import { HOSTED_URL } from "./presets";
import { TransportError, request, type FetchFn } from "./transports/types";

/** Typed client for the Send As relay's account endpoints. Bearer token = the Google-backed session. */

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

export interface AccountState {
  email: string;
  domains: { domain: string; status: string }[];
  billing: { enforced: boolean; status: string; quantity: number; addresses: number };
}

const base = () => new URL(HOSTED_URL).origin;
const WHO = "the Send As relay";

async function fail(response: Response): Promise<TransportError> {
  const body = (await response.json().catch(() => null)) as { message?: string; retryable?: boolean } | null;
  if (response.status === 401)
    return new TransportError("Your Send As sign-in expired. Please sign in again.", false, "auth");
  return new TransportError(
    body?.message ?? `The Send As relay returned an error (${response.status}).`,
    body?.retryable ?? response.status >= 500,
    response.status === 402 ? "billing" : undefined,
  );
}

async function call<T>(fetchFn: FetchFn, token: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await request(fetchFn, WHO, `${base()}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  if (!response.ok) throw await fail(response);
  return (await response.json()) as T;
}

export const getAccount = (fetchFn: FetchFn, token: string) => call<AccountState>(fetchFn, token, "/v1/me");

/** Registers the domain on first use, then asks the relay to re-check DNS. */
export async function checkDomain(fetchFn: FetchFn, token: string, domain: string): Promise<DomainState> {
  const me = await getAccount(fetchFn, token);
  const path = me.domains.some((d) => d.domain === domain)
    ? `/v1/domains/${encodeURIComponent(domain)}`
    : "/v1/domains";
  return call<DomainState>(
    fetchFn,
    token,
    path,
    path === "/v1/domains" ? { method: "POST", body: JSON.stringify({ domain }) } : {},
  );
}

export const startCheckout = (fetchFn: FetchFn, token: string, quantity: number, returnUrl: string) =>
  call<{ url: string }>(fetchFn, token, "/v1/billing/checkout", {
    method: "POST",
    body: JSON.stringify({ quantity, returnUrl }),
  });

export const openPortal = (fetchFn: FetchFn, token: string, returnUrl: string) =>
  call<{ url: string }>(fetchFn, token, "/v1/billing/portal", { method: "POST", body: JSON.stringify({ returnUrl }) });

export const isSubscribed = (account: AccountState) =>
  account.billing.quantity > 0 && ["active", "trialing"].includes(account.billing.status);

/** A readable DNS record line, e.g. "TXT send._domainkey → p=MIGf…". */
export const describeRecord = (r: DnsRecord) => `${r.type} ${r.name} → ${r.priority ? `${r.priority} ` : ""}${r.value}`;
