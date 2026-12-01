import { REFERRAL_REWARDS, type MyCredits } from "@fast/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "../db";
import { referral } from "../db/schema";
import { getCreditSummary } from "../lib/credits";
import { countReferred, getReferralCode, redeemReferral, referralsEnabled } from "../lib/referrals";
import { createStripe } from "../lib/stripe";
import { requireAuth, withSession } from "../middleware/auth";
import type { AuthedEnv } from "../types";

export const creditRoutes = new Hono<AuthedEnv>()
  .use("/credits", withSession, requireAuth)
  .use("/referral/*", withSession, requireAuth)

  /** The signed-in user's credit, history and referral link. */
  .get("/credits", async (c) => {
    const db = getDb(c.env.DB);
    const { id } = c.var.user;
    const [summary, referred, [link]] = await Promise.all([
      getCreditSummary(createStripe(c.env), db, id),
      countReferred(db, id),
      db.select({ id: referral.refereeId }).from(referral).where(eq(referral.refereeId, id)),
    ]);
    const code = referralsEnabled ? await getReferralCode(db, id) : "";
    const body: MyCredits = {
      ...summary,
      referral: {
        code,
        path: code ? `/signup?ref=${code}` : "",
        rewards: { ...REFERRAL_REWARDS },
        referred,
        redeemed: !!link,
      },
    };
    return c.json(body);
  })

  .post("/referral/redeem", async (c) => {
    const body = await c.req.json<{ code?: unknown }>().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.slice(0, 32) : "";
    const result = await redeemReferral(getDb(c.env.DB), c.var.user, code);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ ok: true, credit: result.credit });
  });
