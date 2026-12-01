import type { ComposeHandle } from "./compose";

export interface ThreadHeaders {
  inReplyTo: string;
  references: string[];
}

const decodeEntities = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** Pulls Message-ID and References out of Gmail's "Show original" page (HTML or plain text). */
export function parseOriginalHeaders(page: string): ThreadHeaders | null {
  // Strip markup first (only real HTML tags, so <message-ids@x> survive), then decode entities.
  const stripped = page
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /<\/?(?:pre|div|span|p|b|i|a|table|tbody|tr|td|th|font|code|html|body|head|title|meta|style|script)(?=[\s/>])[^>]*>/gi,
      "",
    );
  const text = decodeEntities(stripped).replace(/\r?\n[ \t]+/g, " ");
  const id = /^Message-ID:\s*(<[^<>\s]+>)/im.exec(text)?.[1];
  if (!id) return null;
  const refs = /^References:\s*(.+)$/im.exec(text)?.[1] ?? "";
  const references = refs.match(/<[^<>\s]+>/g) ?? [];
  return { inReplyTo: id, references: [...references.slice(-19), id] };
}

/**
 * Reads the original message's threading headers using the user's own Gmail
 * session ("Show original"), so the reply stays in the same conversation for
 * the recipient. Returns null when anything can't be read; the caller still
 * sends, with a warning.
 */
export async function resolveThread(
  handle: ComposeHandle,
  fetchFn: typeof fetch,
  pathname: string,
): Promise<ThreadHeaders | null> {
  const ref = handle.originalMessageRef();
  if (!ref) return null;
  try {
    const account = /^\/mail\/u\/(\d+)\//.exec(pathname)?.[1] ?? "0";
    const id = BigInt(`0x${ref}`).toString();
    const response = await fetchFn(`/mail/u/${account}/?ui=2&view=om&permmsgid=msg-f:${id}`, {
      credentials: "same-origin",
    });
    if (!response.ok) return null;
    return parseOriginalHeaders(await response.text());
  } catch {
    return null;
  }
}
