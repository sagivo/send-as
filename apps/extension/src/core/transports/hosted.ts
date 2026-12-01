import { checkDomain, describeRecord } from "../hosted-api";
import { HOSTED_URL } from "../presets";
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
    return new TransportError("Your Send As sign-in expired. Sign in again in Settings.", false, "auth");
  return new TransportError(
    body?.message ?? `The Send As relay returned an error (${response.status}).`,
    body?.retryable ?? response.status >= 500,
    body?.stage ?? (response.status === 402 ? "billing" : undefined),
  );
}

/** The Send As relay (the default, paid): Google sign-in, verified domain, we send for you. */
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

  /** Checks the sign-in, registers the sender's domain on first use and reports the DNS records until it's verified. */
  async verify(sender, secret, fetchFn) {
    const domain = domainOf(sender.email);
    const state = await checkDomain(fetchFn, secret, domain);
    if (state.status !== "verified") {
      const records = state.records
        .filter((r) => r.status !== "verified")
        .map(describeRecord)
        .join("; ");
      throw new TransportError(
        `Add these DNS records for ${domain} at your domain host, then try again (DNS can take a few minutes): ${records || "see getsendas.com/docs/hosted"}`,
        false,
        "domain",
      );
    }
    return `Signed in and ${domain} is verified.`;
  },
};
