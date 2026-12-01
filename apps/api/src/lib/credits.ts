import { PAID_PLANS, type CreditEntry, type CreditKind, type CreditSummary } from "@fast/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type Stripe from "stripe";
import type { Db } from "../db";
import { credit, user } from "../db/schema";

export const CREDIT_CURRENCY = PAID_PLANS[0]?.currency ?? "USD";

interface NewCredit {
  userId: string;
  /** Minor units; negative deducts. */
  amount: number;
  kind: CreditKind;
  note?: string | null;
  createdBy?: string | null;
  /** Makes the grant idempotent: a second insert with the same key is ignored. */
  dedupeKey?: string;
}

/** The statement that records a credit, unawaited so it can run inside `db.batch()`. */
export function insertCreditQuery(db: Db, input: NewCredit) {
  return db
    .insert(credit)
    .values({
      userId: input.userId,
      amount: input.amount,
      kind: input.kind,
      note: input.note ?? null,
      createdBy: input.createdBy ?? null,
      dedupeKey: input.dedupeKey ?? null,
    })
    .onConflictDoNothing({ target: credit.dedupeKey });
}

export async function addCredit(db: Db, input: NewCredit) {
  await insertCreditQuery(db, input);
}

/**
 * Pushes credits that aren't in Stripe yet to the customer's balance, where
 * Stripe applies them to the next invoice automatically (a checkout's first
 * invoice included). A negative Stripe balance is credit. Safe to repeat: each
 * transaction carries an idempotency key. Does nothing until the user has a
 * Stripe customer; checkout calls this right after creating one.
 * Throws if Stripe fails, so callers can decide whether that blocks them.
 */
export async function syncCredits(stripe: Stripe, db: Db, userId: string): Promise<void> {
  const [owner] = await db.select({ customerId: user.stripeCustomerId }).from(user).where(eq(user.id, userId));
  if (!owner?.customerId) return;

  const pending = await db
    .select()
    .from(credit)
    .where(and(eq(credit.userId, userId), isNull(credit.syncedAt)))
    .orderBy(credit.createdAt);
  for (const entry of pending) {
    await stripe.customers.createBalanceTransaction(
      owner.customerId,
      {
        amount: -entry.amount,
        currency: CREDIT_CURRENCY.toLowerCase(),
        description: entry.note || `${entry.kind} credit`,
        metadata: { creditId: entry.id },
      },
      { idempotencyKey: `credit_${entry.id}` },
    );
    await db.update(credit).set({ syncedAt: new Date() }).where(eq(credit.id, entry.id));
  }
}

/**
 * Credit the user can still spend: what is left on the Stripe balance (invoices
 * consume it) plus anything not pushed there yet. Falls back to the ledger total
 * if Stripe can't be reached or the user has no customer yet.
 */
export async function getCreditSummary(
  stripe: Stripe | null,
  db: Db,
  userId: string,
  limit = 50,
): Promise<CreditSummary> {
  const [[owner], entries, [totals]] = await db.batch([
    db.select({ customerId: user.stripeCustomerId }).from(user).where(eq(user.id, userId)),
    db
      .select()
      .from(credit)
      .where(eq(credit.userId, userId))
      .orderBy(desc(credit.createdAt), desc(credit.id))
      .limit(limit),
    db
      .select({
        all: sql<number>`coalesce(sum(${credit.amount}), 0)`,
        unsynced: sql<number>`coalesce(sum(case when ${credit.syncedAt} is null then ${credit.amount} else 0 end), 0)`,
      })
      .from(credit)
      .where(eq(credit.userId, userId)),
  ]);

  let balance = totals?.all ?? 0;
  if (stripe && owner?.customerId) {
    try {
      const customer = await stripe.customers.retrieve(owner.customerId);
      if (!customer.deleted) balance = -(customer.balance ?? 0) + (totals?.unsynced ?? 0);
    } catch (error) {
      console.error("[credits] Stripe balance lookup failed", error);
    }
  }

  const list: CreditEntry[] = entries.map((row) => ({
    id: row.id,
    amount: row.amount,
    kind: row.kind,
    note: row.note,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  }));
  return { balance: Math.max(0, balance), currency: CREDIT_CURRENCY, entries: list };
}
