import { describe, expect, test } from "bun:test";
import { loadAccount, saveSession, secretIdFor, SESSION_SECRET_ID, signOut, syncHosted } from "./account";
import type { AccountState } from "./hosted-api";
import { loadSettings, saveSettings } from "./settings";
import { memoryStore } from "./store";
import { DEFAULT_SETTINGS } from "./types";
import { Vault } from "./vault";

async function setup() {
  const store = memoryStore();
  const vault = new Vault(store, memoryStore());
  await vault.create("correct horse battery");
  return { store, vault };
}
const account = (addresses: AccountState["addresses"]): AccountState => ({
  email: "me@gmail.com",
  addresses,
  billing: { enforced: false, status: "active", quantity: 2, addresses: addresses.length },
});

describe("account", () => {
  test("one session token, stored encrypted, is the secret for every hosted address", async () => {
    const { store, vault } = await setup();
    await saveSession(store, vault, "me@gmail.com", "tok-1");
    expect(await vault.get(SESSION_SECRET_ID)).toBe("tok-1");
    expect(JSON.stringify(await store.get("vault"))).not.toContain("tok-1");
    expect((await loadAccount(store))?.email).toBe("me@gmail.com");
    expect(secretIdFor({ id: "x", transport: { kind: "hosted" } })).toBe(SESSION_SECRET_ID);
    expect(secretIdFor({ id: "x", transport: { kind: "resend" } })).toBe("x");
  });

  test("sync mirrors the website's addresses, keeps ids, and only verified ones are pickable", async () => {
    const { store, vault } = await setup();
    await saveSettings(store, {
      ...DEFAULT_SETTINGS,
      senders: [
        {
          id: "own",
          email: "x@own.com",
          name: "",
          gmailAddress: "me@gmail.com",
          transport: { kind: "resend" },
          copy: "bcc",
        },
      ],
    });
    await saveSession(store, vault, "me@gmail.com", "tok");
    const first = await syncHosted(
      store,
      account([
        { email: "me@biz.com", name: "Me", status: "verified" },
        { email: "new@other.com", name: "", status: "pending" },
      ]),
      100,
    );
    expect(first.map((s) => [s.email, s.verifiedAt])).toEqual([
      ["me@biz.com", 100],
      ["new@other.com", undefined],
    ]);
    expect(first[0]).toMatchObject({ gmailAddress: "me@gmail.com", transport: { kind: "hosted" }, copy: "bcc" });
    // Removed on the website → gone here; renamed → updated; the manual sender is untouched.
    const second = await syncHosted(
      store,
      account([{ email: "me@biz.com", name: "Renamed", status: "verified" }]),
      200,
    );
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ id: first[0]!.id, name: "Renamed", verifiedAt: 100 });
    expect((await loadSettings(store)).senders.map((s) => s.email)).toEqual(["x@own.com", "me@biz.com"]);
    expect((await loadAccount(store))?.syncedAt).toBe(200);
  });

  test("sign out forgets the session and the hosted addresses", async () => {
    const { store, vault } = await setup();
    await saveSession(store, vault, "me@gmail.com", "tok-1");
    await syncHosted(store, account([{ email: "a@biz.com", name: "", status: "verified" }]));
    await signOut(store, vault);
    expect(await loadAccount(store)).toBeUndefined();
    expect(await vault.get(SESSION_SECRET_ID)).toBeUndefined();
    expect((await loadSettings(store)).senders).toHaveLength(0);
  });
});
