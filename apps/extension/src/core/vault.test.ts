import { describe, expect, test } from "bun:test";
import { memoryStore } from "./store";
import { LockedError, Vault, WrongPassphraseError } from "./vault";

const make = () => {
  const local = memoryStore();
  const session = memoryStore();
  return { local, session, vault: new Vault(local, session, 1000) };
};

describe("vault", () => {
  test("stores secrets as ciphertext only", async () => {
    const { vault, local } = make();
    await vault.create("correct horse");
    await vault.set("sender1", "re_SUPERSECRET");
    expect(JSON.stringify(await local.get("vault"))).not.toContain("SUPERSECRET");
    expect(await vault.get("sender1")).toBe("re_SUPERSECRET");
  });

  test("is unlocked after create, locked after lock(), and refuses reads when locked", async () => {
    const { vault } = make();
    await vault.create("correct horse");
    expect(await vault.isUnlocked()).toBe(true);
    await vault.lock();
    expect(await vault.isUnlocked()).toBe(false);
    await expect(vault.get("x")).rejects.toBeInstanceOf(LockedError);
  });

  test("unlock needs the right passphrase", async () => {
    const { vault } = make();
    await vault.create("correct horse");
    await vault.set("a", "secret-a");
    await vault.lock();
    await expect(vault.unlock("wrong passphrase")).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(await vault.isUnlocked()).toBe(false);
    await vault.unlock("correct horse");
    expect(await vault.get("a")).toBe("secret-a");
  });

  test("a fresh service worker (new Vault instance) reuses the session key", async () => {
    const { vault, local, session } = make();
    await vault.create("correct horse");
    await vault.set("a", "secret-a");
    const reborn = new Vault(local, session, 1000);
    expect(await reborn.isUnlocked()).toBe(true);
    expect(await reborn.get("a")).toBe("secret-a");
  });

  test("an unlock expires", async () => {
    const local = memoryStore();
    const session = memoryStore();
    const vault = new Vault(local, session, 1000, -1);
    await vault.create("correct horse");
    expect(await vault.isUnlocked()).toBe(false);
  });

  test("rejects short passphrases and double creation", async () => {
    const { vault } = make();
    await expect(vault.create("short")).rejects.toThrow("at least 8");
    await vault.create("long enough");
    await expect(vault.create("another long one")).rejects.toThrow("already set");
  });

  test("changePassphrase keeps the secrets and invalidates the old passphrase", async () => {
    const { vault } = make();
    await vault.create("first passphrase");
    await vault.set("a", "secret-a");
    await vault.changePassphrase("second passphrase");
    await vault.lock();
    await expect(vault.unlock("first passphrase")).rejects.toBeInstanceOf(WrongPassphraseError);
    await vault.unlock("second passphrase");
    expect(await vault.get("a")).toBe("secret-a");
  });

  test("remove and reset", async () => {
    const { vault } = make();
    await vault.create("correct horse");
    await vault.set("a", "1");
    await vault.remove("a");
    expect(await vault.get("a")).toBeUndefined();
    await vault.reset();
    expect(await vault.exists()).toBe(false);
  });

  test("tampered ciphertext fails to unlock", async () => {
    const { vault, local } = make();
    await vault.create("correct horse");
    const record = (await local.get<{ data: string }>("vault"))!;
    await local.set("vault", { ...record, data: `${record.data.slice(0, -4)}AAAA` });
    await vault.lock();
    await expect(vault.unlock("correct horse")).rejects.toBeInstanceOf(WrongPassphraseError);
  });
});
