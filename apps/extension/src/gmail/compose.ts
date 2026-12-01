import { all, first, SELECTORS } from "./selectors";
import { htmlToText } from "./text";
import type { Draft } from "../core/types";

export interface HealthReport {
  ok: boolean;
  /** Names of required anchors that no selector matched. */
  missing: string[];
}

export interface DraftRead {
  draft: Draft;
  /** Reasons this message can't be sent through the extension (attachments…). Empty = fine. */
  problems: string[];
}

/**
 * What the rest of the extension knows about a compose window. The Gmail DOM is
 * only touched through this interface, so a Gmail change means fixing this file
 * and selectors.ts, nothing else.
 */
export interface ComposeHandle {
  readonly root: HTMLElement;
  health(): HealthReport;
  readDraft(): DraftRead;
  /** Is this click/keyboard target the Send control of this compose? */
  isSendTarget(target: EventTarget | null): boolean;
  /** Is this compose a reply/forward (as opposed to a new message)? */
  isReply(): boolean;
  /** Gmail's internal id (hex) of the newest message in the open conversation, if it can be found. */
  originalMessageRef(): string | null;
  /** Addresses of everyone visible in the conversation (for choosing the reply identity). */
  threadParticipants(): string[];
  /** Where the picker goes: before `anchor`, or floating over the compose if nothing matches. */
  mountPoint(): { anchor: HTMLElement; mode: "before" | "floating" };
  /** Closes the compose without Gmail's draft lingering. False if the button wasn't found. */
  discard(): boolean;
}

const ADDRESS = /[^\s<>(),;"']+@[^\s<>(),;"']+\.[^\s<>(),;"']+/g;

export function extractAddresses(text: string): string[] {
  return (text.match(ADDRESS) ?? []).map((a) => a.replace(/[.,;:]+$/, ""));
}

function unique(list: string[]): string[] {
  return [...new Map(list.map((a) => [a.toLowerCase(), a])).values()];
}

/** Finds the compose container for a body editor: the nearest ancestor that also holds a Send button. */
export function composeRootFor(body: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = body.parentElement;
  while (node && node !== node.ownerDocument.body) {
    if (first(node, SELECTORS.send)) return node;
    node = node.parentElement;
  }
  return null;
}

export function createCompose(root: HTMLElement): ComposeHandle {
  const body = () => first(root, SELECTORS.body);
  const subjectEl = () => first<HTMLInputElement>(root, SELECTORS.subject);

  function recipients(field: "to" | "cc" | "bcc"): string[] {
    const found: string[] = [];
    // Hidden inputs hold the committed recipients in several Gmail layouts.
    for (const input of root.querySelectorAll<HTMLInputElement>(`input[type="hidden"][name="${field}"]`)) {
      found.push(...extractAddresses(input.value));
    }
    for (const container of all(root, SELECTORS.recipientContainers[field])) {
      for (const attribute of SELECTORS.chipAttributes) {
        for (const chip of container.querySelectorAll(`[${attribute}]`)) {
          found.push(...extractAddresses(chip.getAttribute(attribute) ?? ""));
        }
        const own = container.getAttribute(attribute);
        if (own) found.push(...extractAddresses(own));
      }
      // Text typed but not yet turned into a chip.
      for (const input of container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input:not([type=hidden]), textarea",
      )) {
        found.push(...extractAddresses(input.value));
      }
    }
    return unique(found);
  }

  // Replies and forwards are inline (not a dialog), or carry a Re:/Fwd: subject when popped out.
  const isReply = () =>
    root.closest('[role="dialog"]') === null || /^(re|fw|fwd):/i.test(subjectEl()?.value.trim() ?? "");

  const handle: ComposeHandle = {
    root,

    health() {
      const missing: string[] = [];
      if (!body()) missing.push("message body");
      if (!first(root, SELECTORS.send)) missing.push("send button");
      // Recipients are required: without a container for "to" we can't read who it's for.
      if (!all(root, SELECTORS.recipientContainers.to).length && !root.querySelector('input[type="hidden"][name="to"]'))
        missing.push("recipients");
      return { ok: missing.length === 0, missing };
    },

    readDraft() {
      const editor = body();
      const problems: string[] = [];
      if (!editor)
        return {
          draft: { to: [], cc: [], bcc: [], subject: "", html: "", text: "" },
          problems: ["Couldn't read the message."],
        };
      if (first(root, SELECTORS.attachments))
        problems.push(
          "This message has Gmail attachments, which can't be read. Remove them and use “Attach files” in the Send As bar, or send with Gmail instead.",
        );
      if (first(editor, SELECTORS.inlineImages))
        problems.push(
          "Pasted or inline images aren't supported yet. Remove them, attach the image with “Attach files”, or send with Gmail instead.",
        );

      const clone = editor.cloneNode(true) as HTMLElement;
      for (const own of clone.querySelectorAll("[data-send-as]")) own.remove();
      let subject = subjectEl()?.value.trim() ?? "";
      if (!subject) {
        const thread = first(root.ownerDocument, SELECTORS.threadSubject)?.textContent?.trim();
        if (thread) subject = /^(re|fwd?):/i.test(thread) ? thread : `Re: ${thread}`;
      }
      return {
        draft: {
          to: recipients("to"),
          cc: recipients("cc"),
          bcc: recipients("bcc"),
          subject,
          html: clone.innerHTML,
          text: htmlToText(clone),
        },
        problems,
      };
    },

    isSendTarget(target) {
      if (!(target instanceof Element) || !root.contains(target)) return false;
      const button = target.closest<HTMLElement>('[role="button"]');
      if (!button) return false;
      return all(root, SELECTORS.send).some((send) => send === button || send.contains(button));
    },

    isReply,

    originalMessageRef() {
      const scope = first(root.ownerDocument, SELECTORS.thread) ?? root.ownerDocument;
      const ids = all(scope, SELECTORS.messageIds)
        .filter((element) => !root.contains(element))
        .map((element) => element.getAttribute("data-legacy-message-id") ?? "")
        .filter((id) => /^[0-9a-f]{8,20}$/i.test(id));
      return ids.at(-1) ?? null;
    },

    threadParticipants() {
      const scope = first(root.ownerDocument, SELECTORS.thread) ?? root.ownerDocument;
      const found: string[] = [];
      for (const element of all(scope, SELECTORS.threadParticipants)) {
        // Recipients of this very compose aren't conversation history.
        if (root.contains(element)) continue;
        for (const attribute of SELECTORS.chipAttributes)
          found.push(...extractAddresses(element.getAttribute(attribute) ?? ""));
      }
      return unique(found);
    },

    mountPoint() {
      const anchor = first(root, SELECTORS.pickerAnchor);
      return anchor ? { anchor, mode: "before" } : { anchor: root, mode: "floating" };
    },

    discard() {
      const button = first(root, SELECTORS.discard);
      if (!button) return false;
      button.click();
      return true;
    },
  };
  return handle;
}

/**
 * Calls `onCompose` once per compose window, now and whenever Gmail opens another.
 * If a message editor is on the page but no compose around it can be recognised
 * (usually: the Send button's markup changed), `onUnrecognised` is told once per editor
 * so the extension can report that Gmail's layout changed instead of silently doing nothing.
 */
export function watchComposes(
  doc: Document,
  onCompose: (handle: ComposeHandle) => void,
  onUnrecognised?: (missing: string[]) => void,
): () => void {
  const known = new WeakSet<HTMLElement>();
  const unrecognised = new WeakSet<HTMLElement>();
  const scan = () => {
    for (const editor of all(doc, SELECTORS.body)) {
      const root = composeRootFor(editor);
      if (!root) {
        if (!unrecognised.has(editor)) {
          unrecognised.add(editor);
          onUnrecognised?.(["send button"]);
        }
        continue;
      }
      if (!known.has(root)) {
        known.add(root);
        onCompose(createCompose(root));
      }
    }
  };
  scan();
  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      scan();
    });
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
