import { SESSION_SECRET_ID } from "./account";
import { beforeEach, describe, expect, test } from "bun:test";
import { senderForThread } from "./reply";
import { sendDraft, validateDraft } from "./send";
import { saveSettings } from "./settings";
import { memoryStore, type Store } from "./store";
import type { FetchFn } from "./transports";
import { DEFAULT_SETTINGS, type Draft, type Sender } from "./types";
import { Vault } from "./vault";

const draft: Draft = { to: ["client@example.com"], cc: [], bcc: [], subject: "Invoice", html: "<p>Hi</p>", text: "Hi" };

const base = { name: "Sam", gmailAddress: "sam@gmail.com", copy: "bcc" as const };
const senders: Record<string, Sender> = {
  relay: {
    ...base,
    id: "relay",
    email: "sam@biz.com",
    transport: { kind: "relay", url: "https://r.example.workers.dev/" },
  },
  hosted: { ...base, id: "hosted", email: "sam@biz.com", transport: { kind: "hosted" } },
  resend: { ...base, id: "resend", email: "sam@biz.com", transport: { kind: "resend" } },
  postmark: { ...base, id: "postmark", email: "sam@biz.com", transport: { kind: "postmark" } },
  sendgrid: { ...base, id: "sendgrid", email: "sam@biz.com", transport: { kind: "sendgrid" } },
  mailgun: {
    ...base,
    id: "mailgun",
    email: "sam@biz.com",
    transport: { kind: "mailgun", domain: "biz.com", region: "eu" },
  },
};

interface Call {
  url: string;
  init: RequestInit;
  json?: any;
}
let calls: Call[];
let respond: (call: Call) => Response;
const fetchStub: FetchFn = (async (url: string, init: RequestInit = {}) => {
  const call: Call = { url, init, json: typeof init.body === "string" ? JSON.parse(init.body) : undefined };
  calls.push(call);
  return respond(call);
}) as unknown as FetchFn;

let settings: Store;
let vault: Vault;
const deps = () => ({ settings, vault, fetch: fetchStub });

beforeEach(async () => {
  calls = [];
  respond = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  settings = memoryStore();
  vault = new Vault(memoryStore(), memoryStore(), 1000);
  await vault.create("correct horse");
  await saveSettings(settings, { ...DEFAULT_SETTINGS, senders: Object.values(senders) });
  for (const id of Object.keys(senders)) await vault.set(id, `secret-${id}`);
  // Hosted addresses share the account's session token (SESSION_SECRET_ID), not a per-address secret.
  await vault.set(SESSION_SECRET_ID, "session-token");
});

describe("Send As relay (hosted) transport", () => {
  test("posts the message as JSON to the Send As relay with the session token", async () => {
    const result = await sendDraft(deps(), "hosted", { ...draft, cc: ["cc@example.com"] });
    expect(result).toMatchObject({ ok: true });
    const call = calls[0]!;
    expect(call.url).toBe("https://relay.getsendas.com/v1/send");
    expect((call.init.headers as Record<string, string>).authorization).toBe("Bearer session-token");
    expect(call.json.message).toMatchObject({
      from: { email: "sam@biz.com", name: "Sam" },
      to: ["client@example.com"],
      cc: ["cc@example.com"],
      subject: "Invoice",
    });
    expect(call.json.message.bcc).toContain("sam@gmail.com");
  });
  test("surfaces the relay's message (e.g. billing) and marks 401 as an auth error", async () => {
    respond = () =>
      new Response(JSON.stringify({ ok: false, message: "Subscribe first", stage: "billing" }), { status: 402 });
    expect(await sendDraft(deps(), "hosted", draft)).toMatchObject({
      ok: false,
      code: "transport",
      message: "Subscribe first",
    });
    respond = () => new Response("{}", { status: 401 });
    expect(await sendDraft(deps(), "hosted", draft)).toMatchObject({ ok: false, retryable: false });
  });
});

describe("relay transport", () => {
  test("posts raw MIME + envelope to the user's relay with the bearer secret", async () => {
    const result = await sendDraft(deps(), "relay", draft);
    expect(result).toMatchObject({ ok: true, copy: "pending" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://r.example.workers.dev/v1/send");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer secret-relay");
    expect(calls[0]!.json.from).toBe("sam@biz.com");
    // BCC copy: the Gmail address is an envelope recipient but not a header.
    expect(calls[0]!.json.recipients).toEqual(["client@example.com", "sam@gmail.com"]);
    expect(calls[0]!.json.raw).toContain("From: Sam <sam@biz.com>");
    expect(calls[0]!.json.raw).not.toContain("sam@gmail.com");
    expect(calls[0]!.json.raw).toContain("Subject: Invoice");
  });

  test("relay errors become user-facing failures with retry hints", async () => {
    respond = () =>
      new Response(
        JSON.stringify({ ok: false, message: "The server rejected the username or password", retryable: false }),
        { status: 502 },
      );
    expect(await sendDraft(deps(), "relay", draft)).toEqual({
      ok: false,
      code: "transport",
      message: "The server rejected the username or password",
      retryable: false,
    });
    respond = () => new Response("{}", { status: 401 });
    expect(await sendDraft(deps(), "relay", draft)).toMatchObject({
      ok: false,
      retryable: false,
      message: expect.stringContaining("secret"),
    });
  });

  test("imap mode appends a copy (with Bcc visible) via the relay and reports it", async () => {
    await saveSettings(settings, { ...DEFAULT_SETTINGS, senders: [{ ...senders.relay!, copy: "imap" }] });
    const result = await sendDraft(deps(), "relay", { ...draft, bcc: ["hidden@example.com"] });
    expect(result).toMatchObject({ ok: true, copy: "filed" });
    expect(calls.map((c) => c.url.split("/v1/")[1])).toEqual(["send", "append"]);
    expect(calls[0]!.json.recipients).toEqual(["client@example.com", "hidden@example.com"]);
    expect(calls[0]!.json.raw).not.toContain("Bcc:");
    expect(calls[1]!.json.raw).toContain("Bcc: hidden@example.com");
  });

  test("a failed IMAP copy doesn't fail the (already sent) message", async () => {
    await saveSettings(settings, { ...DEFAULT_SETTINGS, senders: [{ ...senders.relay!, copy: "imap" }] });
    respond = (call) =>
      call.url.endsWith("/append")
        ? new Response(JSON.stringify({ ok: false, message: "Gmail rejected the app password." }), { status: 502 })
        : new Response("{}", { status: 200 });
    expect(await sendDraft(deps(), "relay", draft)).toMatchObject({
      ok: true,
      copy: "failed",
      copyError: "Gmail rejected the app password.",
    });
  });

  test("copy 'none' sends nothing extra", async () => {
    await saveSettings(settings, { ...DEFAULT_SETTINGS, senders: [{ ...senders.relay!, copy: "none" }] });
    const result = await sendDraft(deps(), "relay", draft);
    expect(result).toMatchObject({ ok: true, copy: "none" });
    expect(calls[0]!.json.recipients).toEqual(["client@example.com"]);
  });
});

describe("API transports", () => {
  test("Resend", async () => {
    await sendDraft(deps(), "resend", { ...draft, cc: ["cc@example.com"] });
    const call = calls[0]!;
    expect(call.url).toBe("https://api.resend.com/emails");
    expect((call.init.headers as Record<string, string>).authorization).toBe("Bearer secret-resend");
    expect(call.json).toMatchObject({
      from: "Sam <sam@biz.com>",
      to: ["client@example.com"],
      cc: ["cc@example.com"],
      bcc: ["sam@gmail.com"],
      subject: "Invoice",
    });
  });

  test("Postmark", async () => {
    await sendDraft(deps(), "postmark", { ...draft, inReplyTo: "<a@b>", references: ["<a@b>"] });
    const call = calls[0]!;
    expect(call.url).toBe("https://api.postmarkapp.com/email");
    expect((call.init.headers as Record<string, string>)["x-postmark-server-token"]).toBe("secret-postmark");
    expect(call.json).toMatchObject({
      From: "Sam <sam@biz.com>",
      To: "client@example.com",
      Bcc: "sam@gmail.com",
      HtmlBody: "<p>Hi</p>",
    });
    expect(call.json.Headers).toEqual([
      { Name: "In-Reply-To", Value: "<a@b>" },
      { Name: "References", Value: "<a@b>" },
    ]);
  });

  test("SendGrid dedupes addresses and keeps a To", async () => {
    await sendDraft(deps(), "sendgrid", { ...draft, to: [], bcc: ["x@example.com"] });
    const body = calls[0]!.json;
    expect(calls[0]!.url).toBe("https://api.sendgrid.com/v3/mail/send");
    expect(body.from).toEqual({ email: "sam@biz.com", name: "Sam" });
    // bcc-only mail is addressed To the sender; the recipients stay hidden in bcc.
    expect(body.personalizations[0].to).toEqual([{ email: "sam@biz.com" }]);
    expect(body.personalizations[0].bcc).toEqual([{ email: "x@example.com" }, { email: "sam@gmail.com" }]);
  });

  test("Mailgun posts the raw MIME to the right region with basic auth", async () => {
    await sendDraft(deps(), "mailgun", draft);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.eu.mailgun.net/v3/biz.com/messages.mime");
    expect((call.init.headers as Record<string, string>).authorization).toBe(`Basic ${btoa("api:secret-mailgun")}`);
    const form = call.init.body as FormData;
    expect(form.getAll("to")).toEqual(["client@example.com", "sam@gmail.com"]);
    expect(await (form.get("message") as File).text()).toContain("From: Sam <sam@biz.com>");
  });

  test("auth failures say the key was rejected and aren't retryable", async () => {
    respond = () => new Response(JSON.stringify({ message: "API key is invalid" }), { status: 403 });
    expect(await sendDraft(deps(), "resend", draft)).toMatchObject({
      ok: false,
      retryable: false,
      message: expect.stringContaining("rejected the API key"),
    });
  });

  test("network failures are retryable", async () => {
    const offline = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as FetchFn;
    expect(await sendDraft({ settings, vault, fetch: offline }, "resend", draft)).toMatchObject({
      ok: false,
      retryable: true,
    });
  });
});

describe("attachments and threading", () => {
  const withFile: Draft = {
    ...draft,
    inReplyTo: "<orig@x>",
    references: ["<orig@x>"],
    attachments: [{ filename: "a.pdf", contentType: "application/pdf", contentBase64: btoa("PDF!") }],
  };
  test("relay/Mailgun get them inside the MIME", async () => {
    await sendDraft(deps(), "relay", withFile);
    expect(calls[0]!.json.raw).toContain('Content-Disposition: attachment; filename="a.pdf"');
    expect(calls[0]!.json.raw).toContain("In-Reply-To: <orig@x>");
  });
  test("API providers get them in their own format", async () => {
    await sendDraft(deps(), "resend", withFile);
    expect(calls[0]!.json.attachments).toEqual([{ filename: "a.pdf", content: btoa("PDF!") }]);
    expect(calls[0]!.json.headers).toEqual({ "In-Reply-To": "<orig@x>", References: "<orig@x>" });
    await sendDraft(deps(), "postmark", withFile);
    expect(calls[1]!.json.Attachments).toEqual([
      { Name: "a.pdf", Content: btoa("PDF!"), ContentType: "application/pdf" },
    ]);
    await sendDraft(deps(), "sendgrid", withFile);
    expect(calls[2]!.json.attachments).toEqual([
      { content: btoa("PDF!"), filename: "a.pdf", type: "application/pdf", disposition: "attachment" },
    ]);
  });
  test("the 14 MB cap and file count are enforced", () => {
    const big = {
      filename: "big.bin",
      contentType: "application/octet-stream",
      contentBase64: "A".repeat(Math.ceil((15 * 1024 * 1024 * 4) / 3)),
    };
    expect(validateDraft({ ...draft, attachments: [big] })).toContain("14 MB");
    expect(validateDraft({ ...draft, attachments: Array(11).fill({ ...big, contentBase64: "AAAA" }) })).toContain(
      "at most 10",
    );
  });
});

describe("guards", () => {
  test("a locked vault asks to unlock instead of sending", async () => {
    await vault.lock();
    expect(await sendDraft(deps(), "resend", draft)).toMatchObject({ ok: false, code: "locked", retryable: true });
    expect(calls).toHaveLength(0);
  });
  test("unknown sender, bad recipients and missing recipients don't reach the network", async () => {
    expect(await sendDraft(deps(), "nope", draft)).toMatchObject({ ok: false, code: "not_found" });
    expect(await sendDraft(deps(), "resend", { ...draft, to: ["not an email"] })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(await sendDraft(deps(), "resend", { ...draft, to: [] })).toMatchObject({ ok: false, code: "invalid" });
    expect(calls).toHaveLength(0);
  });
  test("validateDraft limits recipients", () => {
    expect(validateDraft({ ...draft, to: Array.from({ length: 51 }, (_, i) => `a${i}@example.com`) })).toContain(
      "at most 50",
    );
    expect(validateDraft(draft)).toBeNull();
  });
  test("the Gmail address isn't added twice if it's already a recipient", async () => {
    await sendDraft(deps(), "relay", { ...draft, to: ["Sam@Gmail.com"] });
    expect(calls[0]!.json.recipients).toEqual(["Sam@Gmail.com"]);
  });
});

test("senderForThread picks the configured address that took part in the thread", () => {
  expect(senderForThread(["Client@x.com", "SAM@biz.com"], [senders.relay!])).toBe("relay");
  expect(senderForThread(["client@x.com"], [senders.relay!])).toBeNull();
});
