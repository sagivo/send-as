import { errorFromRelay, relayBase } from "./relay-util";
import { request, TransportError, type Transport } from "./types";

/** Your own SendAs Bridge relay (a Cloudflare Worker in your account) → your SMTP server. */
export const relay: Transport = {
  label: "My own relay (SMTP)",
  origins: ({ transport }) => (transport.kind === "relay" ? [`${new URL(relayBase(transport.url)).origin}/*`] : []),

  async send({ sender, secret, message, raw, recipients, fetch }) {
    if (sender.transport.kind !== "relay") throw new TransportError("Wrong transport.");
    const response = await request(fetch, "your relay", `${relayBase(sender.transport.url)}/v1/send`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ from: message.from.email, recipients, raw }),
    });
    if (!response.ok) throw await errorFromRelay(response);
  },

  async verify(sender, secret, fetchFn) {
    if (sender.transport.kind !== "relay") throw new TransportError("Wrong transport.");
    const response = await request(fetchFn, "your relay", `${relayBase(sender.transport.url)}/v1/verify`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    if (response.status === 401)
      throw new TransportError(
        "The relay rejected the secret. Paste the RELAY_SECRET you set when deploying it.",
        false,
        "auth",
      );
    if (!response.ok) throw await errorFromRelay(response);
    const body = (await response.json()) as {
      ok: boolean;
      smtp?: { ok: boolean; message?: string };
      imap?: { ok: boolean; message?: string };
    };
    if (!body.smtp?.ok)
      throw new TransportError(body.smtp?.message ?? "The relay couldn't log in to your SMTP server.", false, "auth");
    if (body.imap && !body.imap.ok)
      throw new TransportError(body.imap.message ?? "Gmail rejected the app password.", false, "copy");
    return body.imap
      ? "Relay reachable, SMTP login works, and Gmail IMAP login works."
      : "Relay reachable and SMTP login works.";
  },
};

/** Files a copy into Gmail's Sent folder via the relay (IMAP APPEND with your app password). */
export async function appendViaRelay(
  sender: { transport: { kind: string; url?: string } },
  secret: string,
  raw: string,
  fetchFn: typeof fetch,
): Promise<void> {
  if (sender.transport.kind !== "relay" || !sender.transport.url)
    throw new TransportError("IMAP copies need the relay transport.");
  const response = await request(fetchFn, "your relay", `${relayBase(sender.transport.url)}/v1/append`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) throw await errorFromRelay(response);
}
