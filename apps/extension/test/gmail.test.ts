import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ContentApi } from "../src/content/controller";
import type { SendOutcome, StateResponse } from "../src/core/types";
import { brokenCompose, inlineReply, newCompose, withAttachment } from "./fixtures/gmail";

let startContent: typeof import("../src/content/controller").startContent;
let createCompose: typeof import("../src/gmail/compose").createCompose;
let composeRootFor: typeof import("../src/gmail/compose").composeRootFor;
let htmlToText: typeof import("../src/gmail/text").htmlToText;

beforeAll(async () => {
  GlobalRegistrator.register();
  ({ startContent } = await import("../src/content/controller"));
  ({ createCompose, composeRootFor } = await import("../src/gmail/compose"));
  ({ htmlToText } = await import("../src/gmail/text"));
});
afterAll(() => GlobalRegistrator.unregister());

const senders = [
  { id: "s1", email: "sam@biz.com", name: "Sam" },
  { id: "s2", email: "shop@biz.com", name: "" },
];

function fakeApi(overrides: Partial<ContentApi> = {}, state: Partial<StateResponse> = {}) {
  const api = {
    state: mock(async (): Promise<StateResponse> => ({
      senders,
      locked: false,
      rememberLast: true,
      lastSenderId: null,
      ...state,
    })),
    send: mock(async (): Promise<SendOutcome> => ({ ok: true, messageId: "<m@biz.com>", copy: "pending" })),
    remember: mock(async () => {}),
    openUnlock: mock(async () => {}),
    openSettings: mock(async () => {}),
    reportHealth: mock(async () => {}),
    ...overrides,
  };
  return api satisfies ContentApi;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const mount = (html: string) => {
  document.body.innerHTML = html;
};
const picker = () => document.querySelector("[data-sendas-bridge]")!.shadowRoot!;
const select = () => picker().querySelector("select")!;
const status = () => picker().querySelector(".status")!.textContent;

describe("adapter", () => {
  test("finds the compose root from the body editor and reads the draft", () => {
    mount(newCompose);
    const body = document.querySelector<HTMLElement>('[aria-label="Message Body"]')!;
    const root = composeRootFor(body)!;
    expect(root.id).toBe("c1");
    const handle = createCompose(root);
    expect(handle.health()).toEqual({ ok: true, missing: [] });
    const { draft, problems } = handle.readDraft();
    expect(problems).toEqual([]);
    expect(draft.to).toEqual(["Client@Example.com", "second@example.com"]);
    expect(draft.cc).toEqual(["cc@example.com"]);
    expect(draft.subject).toBe("Invoice 42");
    expect(draft.html).toContain("<b>there</b>");
    expect(draft.text).toContain("Hello there,");
    expect(draft.text).toContain("Pay here (https://pay.example.com/42)");
    expect(handle.isReply()).toBe(false);
  });

  test("an inline reply uses the thread subject and sees the thread's participants", () => {
    mount(inlineReply);
    const handle = createCompose(document.querySelector<HTMLElement>("#reply")!);
    expect(handle.isReply()).toBe(true);
    expect(handle.readDraft().draft.subject).toBe("Re: Quarterly numbers");
    expect(handle.threadParticipants()).toContain("sam@biz.com");
  });

  test("attachments and inline images are flagged instead of being silently dropped", () => {
    mount(withAttachment);
    const handle = createCompose(document.querySelector<HTMLElement>("#c1")!);
    expect(handle.readDraft().problems).toContain("Attachments aren't supported yet.");
    mount(newCompose.replace("<div>Hello", '<img src="blob:https://mail.google.com/x"><div>Hello'));
    expect(createCompose(document.querySelector<HTMLElement>("#c1")!).readDraft().problems.join()).toContain("images");
  });

  test("health names the anchors Gmail changed", () => {
    mount(brokenCompose);
    expect(composeRootFor(document.querySelector<HTMLElement>('[aria-label="Message Body"]')!)).toBeNull();
    mount(newCompose.replace('data-tooltip="Send (Ctrl-Enter)" aria-label="Send ‪(Ctrl-Enter)‬"', 'class="x"'));
    expect(composeRootFor(document.querySelector<HTMLElement>('[aria-label="Message Body"]')!)).toBeNull();
    mount(newCompose.replace('name="to" aria-label="To"', 'class="r"'));
    expect(createCompose(document.querySelector<HTMLElement>("#c1")!).health().missing).toEqual(["recipients"]);
  });

  test("htmlToText keeps paragraphs, lists and quotes readable", () => {
    const div = document.createElement("div");
    div.innerHTML =
      "<div>Hi</div><div><br></div><ul><li>one</li><li>two</li></ul><blockquote>quoted<br>line</blockquote>";
    expect(htmlToText(div)).toBe("Hi\n\none\ntwo\n> quoted\n> line");
  });
});

describe("controller", () => {
  let stop = () => {};
  beforeEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  async function open(html: string, api = fakeApi(), closeDelayMs = 0) {
    mount(html);
    stop = startContent(document, api, { closeDelayMs });
    await tick();
    return api;
  }
  const clickSend = (id = "send1") =>
    document.getElementById(id)!.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  test("mounts a From picker listing the addresses, defaulting to Gmail", async () => {
    await open(newCompose);
    expect([...select().options].map((o) => o.textContent)).toEqual([
      "Gmail address (default)",
      "Sam <sam@biz.com>",
      "shop@biz.com",
    ]);
    expect(select().value).toBe("");
  });

  test("with Gmail's own address selected, Send is untouched", async () => {
    const api = await open(newCompose);
    let reached = false;
    document.getElementById("send1")!.addEventListener("click", () => (reached = true));
    clickSend();
    await tick();
    expect(reached).toBe(true);
    expect(api.send).not.toHaveBeenCalled();
  });

  test("with a custom address selected, Send is intercepted and relayed, then the compose is discarded", async () => {
    const api = await open(newCompose);
    let gmailSaw = false;
    document.getElementById("send1")!.addEventListener("click", () => (gmailSaw = true));
    let discarded = false;
    document.getElementById("discard1")!.addEventListener("click", () => (discarded = true));
    select().value = "s1";
    clickSend();
    await tick();
    await tick();
    expect(gmailSaw).toBe(false);
    expect(api.send).toHaveBeenCalledTimes(1);
    const [senderId, attemptId, draft] = (api.send as any).mock.calls[0];
    expect(senderId).toBe("s1");
    expect(attemptId).toMatch(/^[0-9a-f-]{36}$/);
    expect(draft).toMatchObject({ to: ["Client@Example.com", "second@example.com"], subject: "Invoice 42" });
    expect(status()).toContain("Sent as sam@biz.com");
    expect(api.remember).toHaveBeenCalledWith("s1");
    expect(discarded).toBe(true);
  });

  test("a click on the label inside the Send button is intercepted too; Ctrl+Enter as well", async () => {
    const api = await open(newCompose);
    select().value = "s1";
    document
      .getElementById("send-label")!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await tick();
    expect(api.send).toHaveBeenCalledTimes(1);
    document
      .querySelector('[aria-label="Message Body"]')!
      .dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }),
      );
    await tick();
    expect(api.send).toHaveBeenCalledTimes(2);
  });

  test("a second click while sending doesn't send twice", async () => {
    let release!: (outcome: SendOutcome) => void;
    const api = fakeApi({ send: mock(() => new Promise<SendOutcome>((r) => (release = r))) as any });
    await open(newCompose, api);
    select().value = "s1";
    clickSend();
    await tick();
    clickSend();
    await tick();
    expect(api.send).toHaveBeenCalledTimes(1);
    release({ ok: true, messageId: "x", copy: "none" });
  });

  test("a failure keeps the compose open and offers Gmail as the fallback", async () => {
    const api = fakeApi({
      send: mock(async (): Promise<SendOutcome> => ({
        ok: false,
        code: "transport",
        message: "The server rejected the username or password",
        retryable: false,
      })) as any,
    });
    await open(newCompose, api);
    select().value = "s1";
    clickSend();
    await tick();
    expect(status()).toContain("rejected the username or password");
    expect(document.getElementById("c1")).not.toBeNull();
    (picker().querySelector(".status button") as HTMLButtonElement).click();
    expect(select().value).toBe("");
  });

  test("a retryable failure reuses the attempt id so a retry can't double send; success rotates it", async () => {
    const outcomes: SendOutcome[] = [
      { ok: false, code: "transport", message: "timeout", retryable: true },
      { ok: true, messageId: "m", copy: "none" },
    ];
    const api = fakeApi({ send: mock(async () => outcomes.shift()!) as any });
    await open(newCompose, api);
    select().value = "s1";
    clickSend();
    await tick();
    clickSend();
    await tick();
    const calls = (api.send as any).mock.calls;
    expect(calls[0][1]).toBe(calls[1][1]);
  });

  test("locked vault shows an Unlock action", async () => {
    const api = fakeApi({
      send: mock(async (): Promise<SendOutcome> => ({
        ok: false,
        code: "locked",
        message: "locked",
        retryable: true,
      })) as any,
    });
    await open(newCompose, api);
    select().value = "s1";
    clickSend();
    await tick();
    (picker().querySelector(".status button") as HTMLButtonElement).click();
    expect(api.openUnlock).toHaveBeenCalled();
  });

  test("attachments block interception and explain why", async () => {
    const api = await open(withAttachment);
    select().value = "s1";
    clickSend();
    await tick();
    expect(api.send).not.toHaveBeenCalled();
    expect(status()).toContain("Attachments aren't supported yet");
  });

  test("a reply preselects the address the conversation was sent to", async () => {
    await open(inlineReply);
    expect(select().value).toBe("s1");
  });

  test("new messages start with the last used address when enabled", async () => {
    await open(newCompose, fakeApi({}, { lastSenderId: "s2" }));
    expect(select().value).toBe("s2");
    stop();
    await open(newCompose, fakeApi({}, { lastSenderId: "s2", rememberLast: false }));
    expect(select().value).toBe("");
  });

  test("when Gmail's layout changed it fails open: no picker, health reported", async () => {
    const api = await open(newCompose.replace('name="to" aria-label="To"', 'class="r"'));
    expect(document.querySelector("[data-sendas-bridge]")).toBeNull();
    expect(api.reportHealth).toHaveBeenCalledWith(false, ["recipients"]);
    let reached = false;
    document.getElementById("send1")!.addEventListener("click", () => (reached = true));
    clickSend();
    expect(reached).toBe(true);
  });

  test("a compose opened later is picked up", async () => {
    const api = await open("<div id='host'></div>");
    document.getElementById("host")!.innerHTML = newCompose;
    await tick();
    expect(document.querySelector("[data-sendas-bridge]")).not.toBeNull();
    expect(api.reportHealth).toHaveBeenCalledWith(true, []);
  });
});
