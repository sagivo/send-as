import type { GmailAccount } from "../core/types";

/**
 * Reads who is signed in to Gmail, from the page itself (no Google API, no scopes).
 * Gmail's account button carries `aria-label="Google Account: Name (email)"`; the
 * tab title is `Inbox - email - Gmail`. Returns null when neither is present.
 */
const ACCOUNT_BUTTONS = ['a[aria-label^="Google Account"]', 'button[aria-label^="Google Account"]'];
const EMAIL = /[^\s@()<>,;"']+@[^\s@()<>,;"']+\.[^\s@()<>,;"']+/;

export function readAccount(doc: Document): GmailAccount | null {
  for (const selector of ACCOUNT_BUTTONS) {
    const label = doc.querySelector(selector)?.getAttribute("aria-label");
    const email = label?.match(EMAIL)?.[0];
    if (label && email) {
      const name = label
        .replace(/^Google Account:?/i, "")
        .replace(email, "")
        .replace(/[()]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return { email: email.toLowerCase(), name: name.slice(0, 100) };
    }
  }
  const fromTitle = doc.title.match(EMAIL)?.[0];
  return fromTitle ? { email: fromTitle.toLowerCase(), name: "" } : null;
}
