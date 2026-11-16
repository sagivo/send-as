import { ENTITLED_SUBSCRIPTION_STATUSES, type PlanId } from "@fast/shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db";
import { subscription } from "../db/schema";

/**
 * Query for the user's current subscription (active, trialing or past due).
 * Returned unawaited so callers can run it inside `db.batch()`. If there are
 * several rows, a live one wins over a past-due one.
 */
export function currentSubscriptionQuery(db: Db, userId: string) {
  return db
    .select()
    .from(subscription)
    .where(and(eq(subscription.referenceId, userId), inArray(subscription.status, [...ENTITLED_SUBSCRIPTION_STATUSES])))
    .orderBy(sql`${subscription.status} = 'past_due'`, desc(subscription.periodEnd))
    .limit(1);
}

export async function getCurrentSubscription(db: Db, userId: string) {
  const [row] = await currentSubscriptionQuery(db, userId);
  return row ?? null;
}

/** The plan a subscription entitles its user to. */
export function planOf(sub: { plan: string } | null | undefined): PlanId {
  return (sub?.plan as PlanId | undefined) ?? "free";
}

/** The plan a user is entitled to right now. */
export async function getEffectivePlan(db: Db, userId: string): Promise<PlanId> {
  return planOf(await getCurrentSubscription(db, userId));
}
