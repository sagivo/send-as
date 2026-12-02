import { beforeAll, describe, expect, test } from "bun:test";
import {
  allowedAddresses,
  getLicenceStatus,
  GRACE_DAYS,
  licensedSenders,
  LicenceError,
  monthlyCost,
  saveLicence,
  verifyLicence,
  type LicencePayload,
} from "./licence";
import { generateLicenceKeys, signLicence } from "./licence-sign";
import { memoryStore } from "./store";

let keys: Awaited<ReturnType<typeof generateLicenceKeys>>;
let other: Awaited<ReturnType<typeof generateLicenceKeys>>;
beforeAll(async () => {
  keys = await generateLicenceKeys();
  other = await generateLicenceKeys();
});

const NOW = Date.UTC(2027, 0, 15);
const payload = (over: Partial<LicencePayload> = {}): LicencePayload => ({
  v: 1,
  id: "sub_123",
  addresses: 3,
  iat: NOW / 1000 - 86_400,
  exp: NOW / 1000 + 20 * 86_400,
  ...over,
});

describe("pricing", () => {
  test("$10 per address per month, any quantity", () => {
    expect([1, 3, 10, 40].map(monthlyCost)).toEqual([10, 30, 100, 400]);
  });
});

describe("licence verification (offline)", () => {
  test("accepts a valid licence and carries no personal data", async () => {
    const token = await signLicence(keys.privateKeyJwk, payload());
    expect(token.startsWith("sab1.")).toBe(true);
    expect(await verifyLicence(token, keys.publicKey)).toEqual(payload());
    expect(JSON.stringify(payload())).not.toMatch(/@/);
  });
  test("rejects a signature from another key, tampering, junk, and an unconfigured build", async () => {
    const token = await signLicence(other.privateKeyJwk, payload());
    await expect(verifyLicence(token, keys.publicKey)).rejects.toThrow("signature");
    const good = await signLicence(keys.privateKeyJwk, payload({ addresses: 1 }));
    const [prefix, , sig] = good.split(".");
    const forged = await signLicence(keys.privateKeyJwk, payload({ addresses: 1 }));
    const bigger = `${prefix}.${forged.split(".")[1]!.replace(/.$/, "A")}.${sig}`;
    await expect(verifyLicence(bigger, keys.publicKey)).rejects.toBeInstanceOf(LicenceError);
    await expect(verifyLicence("nonsense", keys.publicKey)).rejects.toThrow("doesn't look like");
    await expect(verifyLicence(good, "")).rejects.toThrow("can't check licences");
  });
  test("rejects an impossible address count even if correctly signed", async () => {
    for (const addresses of [0, -1, 1.5, 100_000]) {
      await expect(
        verifyLicence(await signLicence(keys.privateKeyJwk, payload({ addresses })), keys.publicKey),
      ).rejects.toThrow("damaged");
    }
  });
});

describe("licence status and enforcement", () => {
  const opts = { live: true } as const;
  test("while billing isn't live nothing is enforced, with or without a licence", async () => {
    const store = memoryStore();
    const status = await getLicenceStatus(store, NOW, { live: false });
    expect(status).toEqual({ kind: "beta", licence: null });
    expect(allowedAddresses(status)).toBeNull();
    expect(licensedSenders([{ id: "a" }, { id: "b" }], status)).toHaveLength(2);
  });
  test("live: no licence means no addresses; a licence covers the first N added", async () => {
    const store = memoryStore();
    const none = await getLicenceStatus(store, NOW, { ...opts, publicKey: keys.publicKey });
    expect(none.kind).toBe("none");
    expect(licensedSenders([{ id: "a" }], none)).toEqual([]);

    await saveLicence(store, await signLicence(keys.privateKeyJwk, payload({ addresses: 2 })), keys.publicKey);
    const active = await getLicenceStatus(store, NOW, { ...opts, publicKey: keys.publicKey });
    expect(active).toMatchObject({ kind: "active", grace: false });
    expect(licensedSenders([{ id: "a" }, { id: "b" }, { id: "c" }], active).map((s) => s.id)).toEqual(["a", "b"]);
  });
  test("a lapsed licence has a grace window, then expires", async () => {
    const store = memoryStore();
    const token = await signLicence(keys.privateKeyJwk, payload({ exp: NOW / 1000 - 3600 }));
    await saveLicence(store, token, keys.publicKey);
    expect(await getLicenceStatus(store, NOW, { ...opts, publicKey: keys.publicKey })).toMatchObject({
      kind: "active",
      grace: true,
    });
    const later = NOW + (GRACE_DAYS + 1) * 86_400_000;
    expect((await getLicenceStatus(store, later, { ...opts, publicKey: keys.publicKey })).kind).toBe("expired");
  });
  test("an invalid stored key is reported (live) and never silently accepted", async () => {
    const store = memoryStore();
    await store.set("licence", "sab1.AAAA.BBBB");
    expect(await getLicenceStatus(store, NOW, { ...opts, publicKey: keys.publicKey })).toMatchObject({
      kind: "invalid",
    });
  });
  test("saveLicence refuses a bad key and stores nothing", async () => {
    const store = memoryStore();
    await expect(saveLicence(store, "sab1.AAAA.BBBB", keys.publicKey)).rejects.toBeInstanceOf(LicenceError);
    expect(await store.get("licence")).toBeUndefined();
  });
});

describe("hosted addresses", () => {
  test("are billed by the relay: always allowed and never use up a licence", () => {
    const list = [
      { id: "a", transport: { kind: "hosted" } },
      { id: "b", transport: { kind: "resend" } },
      { id: "c", transport: { kind: "resend" } },
    ];
    const one = { kind: "active", licence: { addresses: 1 } } as unknown as Parameters<typeof licensedSenders>[1];
    expect(licensedSenders(list, one).map((s) => s.id)).toEqual(["a", "b"]);
  });
});
