import { beforeAll, describe, expect, test } from "bun:test";
import { createHandler } from "../src/background/handler";
import { saveLicence } from "../src/core/licence";
import { generateLicenceKeys, signLicence } from "../src/core/licence-sign";
import { saveSettings } from "../src/core/settings";
import { memoryStore } from "../src/core/store";
import { DEFAULT_SETTINGS, type Draft, type Sender } from "../src/core/types";
import { Vault } from "../src/core/vault";

const draft: Draft = { to: ["a@example.com"], cc: [], bcc: [], subject: "Hi", html: "<p>x</p>", text: "x" };
const gmail = { fromContentScript: true };
const sender = (id: string): Sender => ({
  id,
  email: `${id}@biz.com`,
  name: "",
  gmailAddress: "me@gmail.com",
  transport: { kind: "resend" },
  copy: "bcc",
  verifiedAt: 1,
});

let keys: Awaited<ReturnType<typeof generateLicenceKeys>>;
beforeAll(async () => {
  keys = await generateLicenceKeys();
});

async function setup(live: boolean, addresses?: number) {
  const settings = memoryStore();
  const vault = new Vault(memoryStore(), memoryStore(), 1000);
  await vault.create("correct horse");
  await saveSettings(settings, { ...DEFAULT_SETTINGS, senders: ["one", "two", "three"].map(sender) });
  for (const id of ["one", "two", "three"]) await vault.set(id, "key");
  if (addresses) {
    const now = Date.now() / 1000;
    await saveLicence(
      settings,
      await signLicence(keys.privateKeyJwk, { v: 1, id: "sub_1", addresses, iat: now, exp: now + 86_400 }),
      keys.publicKey,
    );
  }
  let calls = 0;
  const handle = createHandler({
    settings,
    vault,
    fetch: (async () => (calls++, new Response("{}"))) as unknown as typeof fetch,
    openOptions: async () => {},
    licence: { live, publicKey: keys.publicKey },
  });
  return { handle, calls: () => calls };
}

describe("billing: $10 per address, quantity = licensed addresses", () => {
  test("not live: all addresses are offered and send without a licence", async () => {
    const { handle, calls } = await setup(false);
    expect(((await handle({ type: "state" }, gmail)) as any).senders).toHaveLength(3);
    expect(await handle({ type: "send", senderId: "three", attemptId: "a", draft }, gmail)).toMatchObject({ ok: true });
    expect(calls()).toBe(1);
  });

  test("live without a licence: nothing is offered and nothing sends", async () => {
    const { handle, calls } = await setup(true);
    expect(((await handle({ type: "state" }, gmail)) as any).senders).toEqual([]);
    expect(await handle({ type: "send", senderId: "one", attemptId: "b", draft }, gmail)).toMatchObject({
      ok: false,
      code: "invalid",
      message: expect.stringContaining("licence"),
    });
    expect(calls()).toBe(0);
  });

  test("live with a 2-address licence: the first two addresses work, the third doesn't", async () => {
    const { handle, calls } = await setup(true, 2);
    expect(((await handle({ type: "state" }, gmail)) as any).senders.map((s: any) => s.id)).toEqual(["one", "two"]);
    expect(await handle({ type: "send", senderId: "two", attemptId: "c", draft }, gmail)).toMatchObject({ ok: true });
    expect(await handle({ type: "send", senderId: "three", attemptId: "d", draft }, gmail)).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(calls()).toBe(1);
  });
});
