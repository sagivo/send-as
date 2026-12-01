import { REFERRAL_REWARDS } from "@fast/shared";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Db } from "../db";
import { referral, referralCode, subscription, user } from "../db/schema";
import { insertCreditQuery } from "./credits";

// No 0/O/1/I/L: codes get read aloud and retyped.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomCode(length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export const referralsEnabled = REFERRAL_REWARDS.referrer > 0 || REFERRAL_REWARDS.referee > 0;

export async function getReferralCode(db: Db, userId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [existing] = await db.select().from(referralCode).where(eq(referralCode.userId, userId));
    if (existing) return existing.code;
    // A clash on the code or a concurrent insert for this user is simply retried.
    await db.insert(referralCode).values({ userId, code: randomCode() }).onConflictDoNothing();
  }
  throw new Error("Could not create a referral code");
}

export type RedeemResult = { ok: true; credit: number } | { ok: false; status: 400 | 403 | 404; error: string };

/**
 * Links a new user to the owner of `code` and gives them their reward now, so
 * it applies at their checkout. The referrer is paid later, after the new
 * user's first real payment (see rewardReferrer).
 */
export async function redeemReferral(
  db: Db,
  me: { id: string; emailVerified: boolean },
  rawCode: string,
): Promise<RedeemResult> {
  if (!referralsEnabled) return { ok: false, status: 400, error: "Referrals aren't available right now." };
  if (!me.emailVerified) return { ok: false, status: 403, error: "Verify your email before using a referral code." };

  const code = rawCode.trim().toUpperCase();
  const [owner] = code
    ? await db
        .select({ id: referralCode.userId, banned: user.banned })
        .from(referralCode)
        .innerJoin(user, eq(user.id, referralCode.userId))
        .where(eq(referralCode.code, code))
    : [];
  if (!owner || owner.banned) return { ok: false, status: 404, error: "That referral code isn't valid." };
  if (owner.id === me.id) return { ok: false, status: 400, error: "You can't use your own referral code." };

  const [[already], [subs]] = await db.batch([
    db.select({ n: count() }).from(referral).where(eq(referral.refereeId, me.id)),
    db.select({ n: count() }).from(subscription).where(eq(subscription.referenceId, me.id)),
  ]);
  if (already!.n) return { ok: false, status: 400, error: "You've already used a referral code." };
  if (subs!.n) return { ok: false, status: 400, error: "Referral codes are for new customers only." };

  try {
    // One batch: the link and the reward land together or not at all.
    await db.batch([
      db.insert(referral).values({ refereeId: me.id, referrerId: owner.id }),
      insertCreditQuery(db, {
        userId: me.id,
        amount: REFERRAL_REWARDS.referee,
        kind: "referral",
        note: "Welcome credit from a referral",
        dedupeKey: `referral:in:${me.id}`,
      }),
    ]);
  } catch {
    return { ok: false, status: 400, error: "You've already used a referral code." };
  }
  return { ok: true, credit: REFERRAL_REWARDS.referee };
}

/**
 * Pays the referrer once, after their referral's first payment. Returns the
 * referrer's ID when a reward was granted. Idempotent, so webhook retries are safe.
 */
export async function rewardReferrer(db: Db, refereeId: string): Promise<string | null> {
  if (!REFERRAL_REWARDS.referrer) return null;
  const [row] = await db
    .select()
    .from(referral)
    .where(and(eq(referral.refereeId, refereeId), isNull(referral.rewardedAt)));
  if (!row) return null;

  await db.batch([
    insertCreditQuery(db, {
      userId: row.referrerId,
      amount: REFERRAL_REWARDS.referrer,
      kind: "referral",
      note: "Referral reward: a friend you invited subscribed",
      dedupeKey: `referral:out:${refereeId}`,
    }),
    db
      .update(referral)
      .set({ rewardedAt: new Date() })
      .where(and(eq(referral.refereeId, refereeId), isNull(referral.rewardedAt))),
  ]);
  return row.referrerId;
}

export async function countReferred(db: Db, referrerId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(referral).where(eq(referral.referrerId, referrerId));
  return row!.n;
}
