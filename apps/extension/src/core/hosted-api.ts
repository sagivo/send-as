import { HOSTED_URL } from "./presets";
import { TransportError, request, type FetchFn } from "./transports/types";

/**
 * The extension's only call to the Send As account API: read the account (who you are, your addresses).
 * Everything else (plan, payment, adding addresses, DNS) happens on the website.
 */
export interface AccountState {
  email: string;
  addresses: { email: string; name: string; status: "verified" | "pending" }[];
  billing: { enforced: boolean; status: string; quantity: number; addresses: number };
}

export async function getAccount(fetchFn: FetchFn, token: string): Promise<AccountState> {
  const response = await request(fetchFn, "the Send As relay", `${new URL(HOSTED_URL).origin}/v1/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (response.status === 401)
    throw new TransportError("Your Send As sign-in expired. Log in again from the extension.", false, "auth");
  if (!response.ok) throw new TransportError(`The Send As relay returned an error (${response.status}).`, true);
  const body = (await response.json()) as Partial<AccountState>;
  return { email: body.email ?? "", addresses: body.addresses ?? [], billing: body.billing! };
}
