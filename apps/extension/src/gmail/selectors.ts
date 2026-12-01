/**
 * Every selector that touches Gmail's DOM lives here, nowhere else.
 *
 * Gmail's markup is obfuscated and changes without notice, so:
 *  - prefer semantic hooks (`role`, `aria-label`, `name`, `contenteditable`) over
 *    generated class names;
 *  - each hook has ordered fallbacks;
 *  - when a required hook stops matching, the adapter's health check reports it
 *    and the extension steps aside (Gmail's own Send keeps working).
 *
 * To fix a Gmail change: update this file and the fixture in test/fixtures/.
 * NOTE: written from knowledge of Gmail's compose structure and tested against a
 * hand-built fixture; validate against a live Gmail session before each release.
 */
export const SELECTORS = {
  /** The message body editor. The most stable anchor: compose roots are found from it. */
  body: [
    'div[role="textbox"][aria-label="Message Body"]',
    'div[aria-label="Message Body"][contenteditable="true"]',
    'div[g_editable="true"][role="textbox"]',
  ],
  subject: ['input[name="subjectbox"]', 'input[name="subject"]'],
  send: [
    'div[role="button"][data-tooltip^="Send"]',
    'div[role="button"][aria-label^="Send"]',
    '[role="button"][data-tooltip*="Send"]',
  ],
  discard: [
    'div[role="button"][aria-label^="Discard draft"]',
    'div[role="button"][data-tooltip^="Discard draft"]',
    '[role="button"][aria-label*="Discard"]',
  ],
  /** Places to insert the picker, first match wins (inserted before it). */
  pickerAnchor: ["form", 'div[role="textbox"][aria-label="Message Body"]'],
  /** Elements that hold recipient chips for each field. */
  recipientContainers: {
    to: ['[name="to"]', '[aria-label="To"]', '[aria-label^="To recipients"]', '[data-recipient-field="to"]'],
    cc: ['[name="cc"]', '[aria-label="Cc"]', '[aria-label^="Cc recipients"]', '[data-recipient-field="cc"]'],
    bcc: ['[name="bcc"]', '[aria-label="Bcc"]', '[aria-label^="Bcc recipients"]', '[data-recipient-field="bcc"]'],
  },
  /** Attributes on a recipient chip that contain the address. */
  chipAttributes: ["email", "data-hovercard-id"],
  attachments: [
    '[aria-label^="Attachment:"]',
    "div[download_url]",
    '[data-tooltip="Remove attachment"]',
    '[aria-label^="Remove attachment"]',
  ],
  inlineImages: ['img[src^="blob:"]', 'img[src^="cid:"]', 'img[src^="data:"]'],
  /** Subject shown above a thread (used for inline replies, which have no subject box). */
  threadSubject: ["h2.hP", "h2[data-thread-perm-id]"],
  /** Container of the open conversation (to look for participants when replying). */
  thread: ['div[role="main"]', "div.nH.bkK"],
  /** Messages in the open conversation; the attribute holds Gmail's internal (hex) message id. */
  messageIds: ["[data-legacy-message-id]"],
  /** Elements carrying participant addresses inside a thread. */
  threadParticipants: ["[email]", "[data-hovercard-id]"],
} as const;

export function first<T extends Element = HTMLElement>(root: ParentNode, selectors: readonly string[]): T | null {
  for (const selector of selectors) {
    const found = root.querySelector<T>(selector);
    if (found) return found;
  }
  return null;
}

export function all<T extends Element = HTMLElement>(root: ParentNode, selectors: readonly string[]): T[] {
  const seen = new Set<T>();
  for (const selector of selectors) for (const element of root.querySelectorAll<T>(selector)) seen.add(element);
  return [...seen];
}
