import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createHandler } from "../src/background/handler";
import { saveSettings } from "../src/core/settings";
import { memoryStore } from "../src/core/store";
import { DEFAULT_SETTINGS, type Draft, type SendOutcome } from "../src/core/types";
import { Vault } from "../src/core/vault";

const draft: Draft = { to: ["a@example.com"], cc: [], bcc: [], subject: "Hi", html: "<p>x</p>", text: "x" };
const page = { fromContentScript: false };
const gmail = { fromContentScript: true };

let calls = 0;
let release: (() => void) | null;
let handle: ReturnType<typeof createHandler>;
let vault: Vault;
let settings: ReturnType<typeof memoryStore>;
const openOptions = mock(async () => {});

beforeEach(async () => {
  calls = 0;
  release = null;
  settings = memoryStore();
  vault = new Vault(memoryStore(), memoryStore(), 1000);
  await vault.create("correct horse");
  await saveSettings(settings, {
    ...DEFAULT_SETTINGS,
    senders: [
      {
        id: "s1",
        email: "sam@biz.com",
        name: "Sam",
        gmailAddress: "sam@gmail.com",
        transport: { kind: "resend" },
        copy: "bcc",
        verifiedAt: 1,
      },
      {
        id: "s2",
        email: "untested@biz.com",
        name: "",
        gmailAddress: "sam@gmail.com",
        transport: { kind: "resend" },
        copy: "bcc",
      },
    ],
  });
  await vault.set("s1", "re_key");
  const slowFetch = (async () => {
    calls++;
    if (release === null) await new Promise<void>((r) => (release = r));
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  handle = createHandler({ settings, vault, fetch: slowFetch, openOptions });
});

describe("background handler", () => {
  test("state offers only addresses that passed the connection test (and never secrets)", async () => {
    const state = (await handle({ type: "state" }, gmail)) as any;
    expect(state).toEqual({
      senders: [{ id: "s1", email: "sam@biz.com", name: "Sam" }],
      locked: false,
      rememberLast: true,
      lastSenderId: null,
    });
  });

  test("concurrent sends with the same attempt id hit the network once", async () => {
    const first = handle({ type: "send", senderId: "s1", attemptId: "a1", draft }, gmail) as Promise<SendOutcome>;
    const second = handle({ type: "send", senderId: "s1", attemptId: "a1", draft }, gmail) as Promise<SendOutcome>;
    await new Promise((r) => setTimeout(r, 10));
    release!();
    const [one, two] = await Promise.all([first, second]);
    expect(one).toEqual(two);
    expect(calls).toBe(1);
    // …and a later retry of a completed attempt doesn't send again.
    await handle({ type: "send", senderId: "s1", attemptId: "a1", draft }, gmail);
    expect(calls).toBe(1);
  });

  test("a failed attempt can be retried with the same id", async () => {
    await vault.lock();
    expect(await handle({ type: "send", senderId: "s1", attemptId: "a2", draft }, gmail)).toMatchObject({
      ok: false,
      code: "locked",
    });
    await vault.unlock("correct horse");
    release = () => {};
    expect(await handle({ type: "send", senderId: "s1", attemptId: "a2", draft }, gmail)).toMatchObject({ ok: true });
  });

  test("Gmail pages can never unlock, lock or read secrets", async () => {
    await vault.lock();
    expect(await handle({ type: "unlock", passphrase: "correct horse" }, gmail)).toEqual({
      ok: false,
      message: "Not allowed.",
    });
    expect(await vault.isUnlocked()).toBe(false);
    expect(await handle({ type: "unlock", passphrase: "wrong wrong" }, page)).toMatchObject({
      ok: false,
      message: "That passphrase is wrong.",
    });
    expect(await handle({ type: "unlock", passphrase: "correct horse" }, page)).toEqual({ ok: true });
    expect(await handle({ type: "lock" }, gmail)).toEqual({ ok: false });
    expect(await vault.isUnlocked()).toBe(true);
    expect(await handle({ type: "lock" }, page)).toEqual({ ok: true });
    expect(await vault.isUnlocked()).toBe(false);
  });

  test("remember, health and openUnlock", async () => {
    await handle({ type: "remember", senderId: "s1" }, gmail);
    expect(((await handle({ type: "state" }, gmail)) as any).lastSenderId).toBe("s1");
    await handle({ type: "health", ok: false, missing: ["send button"] }, gmail);
    expect(await settings.get("health")).toMatchObject({ ok: false, missing: ["send button"] });
    await handle({ type: "openUnlock" }, gmail);
    expect(openOptions).toHaveBeenCalled();
  });
});

describe("account report", () => {
  test("stores a valid Gmail account, ignores junk", async () => {
    await handle({ type: "account", account: { email: "Sam@Gmail.com", name: "Sam\nS" } }, gmail);
    expect(await settings.get("gmailAccount")).toEqual({ email: "sam@gmail.com", name: "Sam S" });
    await handle({ type: "account", account: { email: "nope", name: "x" } }, gmail);
    expect(await settings.get("gmailAccount")).toEqual({ email: "sam@gmail.com", name: "Sam S" });
  });
});
