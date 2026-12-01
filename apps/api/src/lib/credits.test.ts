import { beforeEach, describe, expect, test } from "bun:test";
import type Stripe from "stripe";
import { createTestDb } from "../../test/d1";
import { getDb } from "../db";
import { addCredit, getCreditSummary, syncCredits } from "./credits";
import { redeemReferral, rewardReferrer } from "./referrals";

let t: Awaited<ReturnType<typeof createTestDb>>;
let db: ReturnType<typeof getDb>;
let transactions: { customer: string; amount: number; key?: string }[];
let customerBalance: number;

const stripe = {
  customers: {
    createBalanceTransaction: async (
      customer: string,
      params: { amount: number },
      options?: { idempotencyKey?: string },
    ) => {
      transactions.push({ customer, amount: params.amount, key: options?.idempotencyKey });
      customerBalance += params.amount;
    },
    retrieve: async () => ({ deleted: false, balance: customerBalance }),
  },
} as unknown as Stripe;

function insertUser(id: string, { verified = 1, customer = null as string | null } = {}) {
  t.sqlite.run(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at, stripe_customer_id) VALUES (?, ?, ?, ?, 0, 0, ?)",
    id,
    id,
    `${id}@example.com`,
    verified,
    customer,
  );
}

beforeEach(async () => {
  t = await createTestDb();
  db = getDb(t.binding);
  transactions = [];
  customerBalance = 0;
  insertUser("ann");
  insertUser("bob");
});

describe("credit sync", () => {
  test("waits for a Stripe customer, then pushes each credit once as a negative balance", async () => {
    await addCredit(db, { userId: "ann", amount: 1500, kind: "admin", note: "welcome" });
    await syncCredits(stripe, db, "ann");
    expect(transactions).toEqual([]);

    t.sqlite.run("UPDATE user SET stripe_customer_id='cus_1' WHERE id='ann'");
    await syncCredits(stripe, db, "ann");
    await syncCredits(stripe, db, "ann");
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({ customer: "cus_1", amount: -1500 });
    expect(transactions[0]!.key).toStartWith("credit_");
  });

  test("balance is the Stripe balance plus unsynced credit, never below zero", async () => {
    t.sqlite.run("UPDATE user SET stripe_customer_id='cus_1' WHERE id='ann'");
    await addCredit(db, { userId: "ann", amount: 1000, kind: "admin", note: "a" });
    await syncCredits(stripe, db, "ann");
    customerBalance += 400; // an invoice used $4
    await addCredit(db, { userId: "ann", amount: 250, kind: "admin", note: "b" });
    expect((await getCreditSummary(stripe, db, "ann")).balance).toBe(850);
    expect((await getCreditSummary(null, db, "bob")).balance).toBe(0);
  });
});

describe("referrals", () => {
  const ann = { id: "ann", emailVerified: true };
  const bob = { id: "bob", emailVerified: true };

  beforeEach(() => {
    t.sqlite.run("INSERT INTO referral_code (user_id, code) VALUES ('ann', 'ANNCODE1')");
  });

  test("redeeming gives the new user credit now and the referrer credit after a payment, once", async () => {
    expect(await redeemReferral(db, bob, " anncode1 ")).toMatchObject({ ok: true });
    expect((await getCreditSummary(null, db, "bob")).balance).toBe(1000);
    expect((await getCreditSummary(null, db, "ann")).balance).toBe(0);

    expect(await rewardReferrer(db, "bob")).toBe("ann");
    expect(await rewardReferrer(db, "bob")).toBeNull();
    expect((await getCreditSummary(null, db, "ann")).balance).toBe(1000);
  });

  test("rejects own, unknown, repeated, unverified and existing-customer redemptions", async () => {
    expect(await redeemReferral(db, ann, "ANNCODE1")).toMatchObject({ ok: false, status: 400 });
    expect(await redeemReferral(db, bob, "NOPE")).toMatchObject({ ok: false, status: 404 });
    expect(await redeemReferral(db, { ...bob, emailVerified: false }, "ANNCODE1")).toMatchObject({ status: 403 });

    t.sqlite.run("INSERT INTO subscription (id, plan, reference_id, status) VALUES ('s', 'pro', 'bob', 'canceled')");
    expect(await redeemReferral(db, bob, "ANNCODE1")).toMatchObject({ ok: false, status: 400 });
    t.sqlite.run("DELETE FROM subscription");

    expect(await redeemReferral(db, bob, "ANNCODE1")).toMatchObject({ ok: true });
    expect(await redeemReferral(db, bob, "ANNCODE1")).toMatchObject({ ok: false, status: 400 });
    expect((await getCreditSummary(null, db, "bob")).balance).toBe(1000);
  });
});
