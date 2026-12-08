import { beforeEach, describe, expect, mock, test } from "bun:test";
import { createHandler, PENDING_SIGN_IN_KEY, PENDING_TTL_MS, SYNC_EVERY_MS } from "../src/background/handler";
import { loadAccount, SESSION_SECRET_ID } from "../src/core/account";
import { loadSettings, saveSettings } from "../src/core/settings";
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

describe("Send As account: log in here, manage on the website", () => {
  const me = (addresses: { email: string; name: string; status: string }[]) =>
    Response.json({ ok: true, email: "sam@gmail.com", addresses, billing: { status: "active", quantity: 2 } });

  function setupAccount(
    respond: (url: string) => Response,
    clock = { t: 1_000_000 },
    opts: { customVault?: Vault; session?: ReturnType<typeof memoryStore> } = {},
  ) {
    const requests: string[] = [];
    const openApp = mock(async () => {});
    const onPendingChange = mock(() => {});
    const session = opts.session ?? memoryStore();
    const h = createHandler({
      settings,
      session,
      vault: opts.customVault ?? vault,
      openOptions,
      openApp,
      onPendingChange,
      now: () => clock.t,
      fetch: (async (url: string) => {
        requests.push(url);
        return respond(url);
      }) as unknown as typeof fetch,
      signIn: async () => ({ token: "tok-1", email: "sam@gmail.com" }),
    });
    return { h, requests, openApp, onPendingChange, session, clock };
  }

  test("login stores the session encrypted and pulls the website's addresses", async () => {
    const { h, openApp } = setupAccount(() => me([{ email: "sam@biz.com", name: "Sam", status: "verified" }]));
    const result = (await h({ type: "signIn" }, page)) as any;
    expect(result).toMatchObject({
      ok: true,
      email: "sam@gmail.com",
      sync: { ok: true, addresses: [{ email: "sam@biz.com", ready: true }] },
    });
    expect(await vault.get(SESSION_SECRET_ID)).toBe("tok-1");
    expect((await loadAccount(settings))?.email).toBe("sam@gmail.com");
    expect(openApp).not.toHaveBeenCalled();
    const state = (await h({ type: "state" }, gmail)) as any;
    expect(state.senders.map((s: { email: string }) => s.email)).toContain("sam@biz.com");
  });

  test("login with nothing set up yet continues on the website", async () => {
    const { h, openApp } = setupAccount(() => me([]));
    await h({ type: "signIn" }, page);
    expect(openApp).toHaveBeenCalled();
  });

  test("first-time sign-in runs Google first, holds session in memory only, then creates the vault on passphrase", async () => {
    const freshLocal = memoryStore();
    const freshSession = memoryStore();
    const freshVault = new Vault(freshLocal, freshSession, 1000);
    const { h, session, onPendingChange, openApp } = setupAccount(
      () => me([{ email: "sam@biz.com", name: "Sam", status: "verified" }]),
      { t: 1_000_000 },
      { customVault: freshVault, session: freshSession },
    );

    const started = (await h({ type: "signIn" }, page)) as any;
    expect(started).toEqual({ ok: true, email: "sam@gmail.com", needsPassphrase: true });
    expect(onPendingChange).toHaveBeenCalledWith(true);
    // Token is never written to local storage before encryption.
    expect(await settings.get(PENDING_SIGN_IN_KEY)).toBeUndefined();
    expect(await freshLocal.get("vault")).toBeUndefined();
    // pendingSignIn exposes only the email, never the token.
    expect(await h({ type: "pendingSignIn" }, page)).toEqual({ email: "sam@gmail.com" });

    // Too-short passphrase fails without dropping the pending sign-in.
    expect(await h({ type: "completeSignIn", passphrase: "short" }, page)).toMatchObject({ ok: false });
    expect(await h({ type: "pendingSignIn" }, page)).toEqual({ email: "sam@gmail.com" });

    // Valid passphrase creates the vault, encrypts and saves the token, clears pending, and syncs.
    const finished = (await h({ type: "completeSignIn", passphrase: "correct horse" }, page)) as any;
    expect(finished).toMatchObject({
      ok: true,
      email: "sam@gmail.com",
      sync: { ok: true, addresses: [{ email: "sam@biz.com", ready: true }] },
    });
    expect(await freshVault.get(SESSION_SECRET_ID)).toBe("tok-1");
    expect(await session.get(PENDING_SIGN_IN_KEY)).toBeUndefined();
    expect(onPendingChange).toHaveBeenLastCalledWith(false);
    expect(openApp).not.toHaveBeenCalled();
  });

  test("sign-in with a locked vault waits for unlock, rejects wrong passphrases, and supports cancel or expiry", async () => {
    const { h, session, clock } = setupAccount(() => me([{ email: "sam@biz.com", name: "Sam", status: "verified" }]));
    await vault.lock();

    expect(await h({ type: "signIn" }, page)).toEqual({ ok: true, email: "sam@gmail.com", needsPassphrase: true });
    // Wrong passphrase keeps pending alive so user can retry.
    expect(await h({ type: "completeSignIn", passphrase: "wrong wrong" }, page)).toMatchObject({
      ok: false,
      message: "That passphrase is wrong.",
    });
    expect(await h({ type: "pendingSignIn" }, page)).toEqual({ email: "sam@gmail.com" });

    // Cancel clears pending state.
    expect(await h({ type: "cancelSignIn" }, page)).toEqual({ ok: true });
    expect(await session.get(PENDING_SIGN_IN_KEY)).toBeUndefined();

    // Pending sign-in expires after PENDING_TTL_MS.
    await h({ type: "signIn" }, page);
    clock.t += PENDING_TTL_MS + 1;
    expect(await h({ type: "pendingSignIn" }, page)).toEqual({ email: null });
    expect(await h({ type: "completeSignIn", passphrase: "correct horse" }, page)).toMatchObject({
      ok: false,
      code: "expired",
    });

    // Fresh sign-in + right passphrase unlocks and completes.
    await h({ type: "signIn" }, page);
    expect(await h({ type: "completeSignIn", passphrase: "correct horse" }, page)).toMatchObject({
      ok: true,
      email: "sam@gmail.com",
    });
    expect(await vault.isUnlocked()).toBe(true);
    expect(await vault.get(SESSION_SECRET_ID)).toBe("tok-1");
  });

  test("Gmail pages can't log in, finish/cancel sign-in, read pending state, log out or sync", async () => {
    const { h } = setupAccount(() => me([]));
    await vault.lock();
    await h({ type: "signIn" }, page);
    expect(await h({ type: "signIn" }, gmail)).toMatchObject({ ok: false });
    expect(await h({ type: "pendingSignIn" }, gmail)).toEqual({ email: null });
    expect(await h({ type: "completeSignIn", passphrase: "correct horse" }, gmail)).toMatchObject({ ok: false });
    expect(await h({ type: "cancelSignIn" }, gmail)).toEqual({ ok: false });
    expect(await h({ type: "signOut" }, gmail)).toEqual({ ok: false });
    expect(await h({ type: "sync" }, gmail)).toMatchObject({ ok: false });
  });

  test("Gmail's state request refreshes the addresses at most every few minutes", async () => {
    let addresses = [{ email: "sam@biz.com", name: "", status: "verified" }];
    const { h, requests, clock } = setupAccount(() => me(addresses));
    await h({ type: "signIn" }, page);
    const before = requests.length;
    addresses = [...addresses, { email: "new@biz.com", name: "", status: "verified" }];
    await h({ type: "state" }, gmail);
    expect(requests.length).toBe(before); // just synced at login
    clock.t += SYNC_EVERY_MS + 1;
    const state = (await h({ type: "state" }, gmail)) as any;
    expect(requests.length).toBe(before + 1);
    expect(state.senders.map((s: { email: string }) => s.email)).toContain("new@biz.com");
  });

  test("an expired session signs out and removes the hosted addresses", async () => {
    let expired = false;
    const { h } = setupAccount(() =>
      expired ? new Response("{}", { status: 401 }) : me([{ email: "sam@biz.com", name: "", status: "verified" }]),
    );
    await h({ type: "signIn" }, page);
    expired = true;
    expect(await h({ type: "sync" }, page)).toMatchObject({ ok: false, code: "expired" });
    expect(await loadAccount(settings)).toBeUndefined();
    expect((await loadSettings(settings)).senders.some((s) => s.transport.kind === "hosted")).toBe(false);
  });
});
