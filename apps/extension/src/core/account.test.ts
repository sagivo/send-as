import { describe, expect, test } from "bun:test";
import { addHostedSender, loadAccount, saveSession, SESSION_SECRET_ID, signOut } from "./account";
import { loadSettings } from "./settings";
import { memoryStore } from "./store";
import { Vault } from "./vault";

async function setup() {
  const store = memoryStore();
  const vault = new Vault(store, memoryStore());
  await vault.create("correct horse battery");
  return { store, vault };
}

describe("account", () => {
  test("session token is kept for the account and every hosted address", async () => {
    const { store, vault } = await setup();
    await saveSession(store, vault, "me@gmail.com", "tok-1");
    const sender = await addHostedSender(
      store,
      vault,
      { email: " Me@Biz.com ", name: "Me\nX", gmailAddress: "me@gmail.com" },
      "tok-1",
    );
    expect(sender).toMatchObject({ email: "me@biz.com", name: "Me X", transport: { kind: "hosted" }, copy: "bcc" });
    expect(sender.verifiedAt).toBeGreaterThan(0);
    await saveSession(store, vault, "me@gmail.com", "tok-2");
    expect(await vault.get(sender.id)).toBe("tok-2");
    expect(await vault.get(SESSION_SECRET_ID)).toBe("tok-2");
    expect((await loadAccount(store))?.email).toBe("me@gmail.com");
  });
  test("sign out forgets the session but keeps the addresses", async () => {
    const { store, vault } = await setup();
    await saveSession(store, vault, "me@gmail.com", "tok-1");
    const sender = await addHostedSender(
      store,
      vault,
      { email: "a@biz.com", name: "", gmailAddress: "me@gmail.com" },
      "tok-1",
    );
    await signOut(store, vault);
    expect(await loadAccount(store)).toBeUndefined();
    expect(await vault.get(sender.id)).toBeUndefined();
    expect((await loadSettings(store)).senders).toHaveLength(1);
  });
});
