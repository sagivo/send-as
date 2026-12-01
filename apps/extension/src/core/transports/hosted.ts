import { getAccount } from "../hosted-api";
import { APP_URL, HOSTED_URL } from "../presets";
import { domainOf } from "../types";
import { request, TransportError, type Transport } from "./types";

const hostedBase = () => new URL(HOSTED_URL).origin;

async function errorFromHosted(response: Response): Promise<TransportError> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    retryable?: boolean;
    stage?: string;
  } | null;
  if (response.status === 401)
    return new TransportError("Your Send As sign-in expired. Click the Send As icon and log in again.", false, "auth");
  return new TransportError(
    body?.message ?? `The Send As relay returned an error (${response.status}).`,
    body?.retryable ?? response.status >= 500,
    body?.stage ?? (response.status === 402 ? "billing" : undefined),
  );
}

/** The Send As relay (the default, paid). Addresses are set up on the website; the extension only sends. */
export const hosted: Transport = {
  label: "Send As relay",
  origins: ({ transport }) => (transport.kind === "hosted" ? [`${hostedBase()}/*`] : []),

  async send({ secret, message, fetch }) {
    const response = await request(fetch, "the Send As relay", `${hostedBase()}/v1/send`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
    if (!response.ok) throw await errorFromHosted(response);
  },

  async verify(sender, secret, fetchFn) {
    const account = await getAccount(fetchFn, secret);
    const address = account.addresses.find((a) => a.email === sender.email);
    if (!address) throw new TransportError(`${sender.email} isn't on your account. Add it at ${APP_URL}.`, false);
    if (address.status !== "verified")
      throw new TransportError(
        `${domainOf(sender.email)} is still waiting for its DNS records. See ${APP_URL}.`,
        false,
        "domain",
      );
    return `Signed in and ${sender.email} is ready.`;
  },
};
