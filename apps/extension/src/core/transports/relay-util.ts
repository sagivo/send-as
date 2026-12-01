import { TransportError } from "./types";

/** Normalises what the user pasted (adds https://, strips trailing slashes and paths). */
export function relayBase(input: string): string {
  const url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  if (url.protocol !== "https:" && url.hostname !== "localhost")
    throw new TransportError("The relay URL must start with https://");
  return url.origin;
}

export async function errorFromRelay(response: Response): Promise<TransportError> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    retryable?: boolean;
    stage?: string;
  } | null;
  if (response.status === 401)
    return new TransportError("The relay rejected the secret. Check it in Settings.", false, "auth");
  const message = body?.message ?? `Your relay returned an error (${response.status}).`;
  return new TransportError(message, body?.retryable ?? response.status >= 500, body?.stage);
}
