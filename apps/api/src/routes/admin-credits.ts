import { formatMoney, MAX_CREDIT_ADJUSTMENT, type AdminPromoCode } from "@fast/shared";
import { Hono } from "hono";
import type Stripe from "stripe";
import { getDb } from "../db";
import { audit, findTarget } from "../lib/admin-audit";
import { addCredit, CREDIT_CURRENCY, getCreditSummary, syncCredits } from "../lib/credits";
import { createStripe } from "../lib/stripe";
import type { AuthedEnv } from "../types";

const MAX_NOTE = 200;
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

/**
 * Credits and promo codes. Mounted inside adminRoutes, which already requires a
 * session and a verified admin email for everything under /admin.
 */
export const adminCreditRoutes = new Hono<AuthedEnv>()
  /** A user's spendable credit and its history. */
  .get("/admin/users/:id/credits", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    return c.json(await getCreditSummary(createStripe(c.env), getDb(c.env.DB), target.id));
  })

  /** Add or remove credit. `amount` is in whole currency units; negative deducts. */
  .post("/admin/users/:id/credits", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    const body = await c.req.json<{ amount?: unknown; note?: unknown }>().catch(() => null);

    const amount = typeof body?.amount === "number" ? Math.round(body.amount * 100) : NaN;
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > MAX_CREDIT_ADJUSTMENT * 100) {
      return c.json({ error: `Enter an amount between -${MAX_CREDIT_ADJUSTMENT} and ${MAX_CREDIT_ADJUSTMENT}.` }, 400);
    }
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "";
    if (!note) return c.json({ error: "Add a note so there's a record of why." }, 400);

    const db = getDb(c.env.DB);
    const stripe = createStripe(c.env);
    if (amount < 0) {
      const { balance } = await getCreditSummary(stripe, db, target.id, 0);
      if (balance + amount < 0) {
        return c.json({ error: `They only have ${formatMoney(balance, CREDIT_CURRENCY)} of credit.` }, 400);
      }
    }

    await addCredit(db, { userId: target.id, amount, kind: "admin", note, createdBy: c.var.user.email });
    audit(c, "adjust_credit", target, { amount, note });

    // Push to Stripe now when the customer already exists; otherwise checkout will.
    if (stripe) {
      try {
        await syncCredits(stripe, db, target.id);
      } catch (error) {
        console.error("[admin] credit sync failed; checkout will retry", error);
      }
    }
    return c.json(await getCreditSummary(stripe, db, target.id));
  })

  /** Discount codes customers type in at Stripe Checkout (allow_promotion_codes). */
  .get("/admin/promo-codes", async (c) => {
    const stripe = createStripe(c.env);
    if (!stripe) return c.json({ error: "Billing isn't configured: add your Stripe keys." }, 503);
    const list = await stripe.promotionCodes.list({ limit: 50, expand: ["data.promotion.coupon"] });
    return c.json({ codes: list.data.map(toPromoCode) });
  })

  .post("/admin/promo-codes", async (c) => {
    const stripe = createStripe(c.env);
    if (!stripe) return c.json({ error: "Billing isn't configured: add your Stripe keys." }, 503);
    const body = await c.req
      .json<{
        code?: unknown;
        percentOff?: unknown;
        amountOff?: unknown;
        duration?: unknown;
        months?: unknown;
        maxRedemptions?: unknown;
        expiresAt?: unknown;
      }>()
      .catch(() => null);

    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!CODE_PATTERN.test(code)) {
      return c.json({ error: "Codes are 3-30 characters: letters, numbers, - and _." }, 400);
    }

    const percentOff = typeof body?.percentOff === "number" ? body.percentOff : null;
    const amountOff = typeof body?.amountOff === "number" ? Math.round(body.amountOff * 100) : null;
    if ((percentOff === null) === (amountOff === null)) {
      return c.json({ error: "Set either a percentage or a fixed amount off." }, 400);
    }
    if (percentOff !== null && !(percentOff > 0 && percentOff <= 100)) {
      return c.json({ error: "Percentage must be between 0 and 100." }, 400);
    }
    if (amountOff !== null && !(amountOff > 0 && amountOff <= 100_000_00)) {
      return c.json({ error: "Enter a valid amount off." }, 400);
    }

    const duration = body?.duration === "forever" || body?.duration === "repeating" ? body.duration : "once";
    const months = typeof body?.months === "number" ? Math.floor(body.months) : 0;
    if (duration === "repeating" && !(months >= 1 && months <= 36)) {
      return c.json({ error: "Repeating discounts last 1-36 months." }, 400);
    }

    let maxRedemptions: number | undefined;
    if (body?.maxRedemptions != null && body.maxRedemptions !== "") {
      maxRedemptions = Number(body.maxRedemptions);
      if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1) {
        return c.json({ error: "Max redemptions must be a whole number of at least 1." }, 400);
      }
    }
    let expiresAt: number | undefined;
    if (typeof body?.expiresAt === "string" && body.expiresAt) {
      const ms = Date.parse(body.expiresAt);
      if (!Number.isFinite(ms) || ms <= Date.now()) return c.json({ error: "The expiry must be in the future." }, 400);
      expiresAt = Math.floor(ms / 1000);
    }

    const coupon = await stripe.coupons.create({
      name: code,
      duration,
      ...(duration === "repeating" && { duration_in_months: months }),
      ...(percentOff !== null
        ? { percent_off: percentOff }
        : { amount_off: amountOff!, currency: CREDIT_CURRENCY.toLowerCase() }),
    });
    try {
      const created = await stripe.promotionCodes.create({
        promotion: { type: "coupon", coupon: coupon.id },
        code,
        max_redemptions: maxRedemptions,
        expires_at: expiresAt,
      });
      audit(c, "create_promo_code", null, { code });
      return c.json(toPromoCode({ ...created, promotion: { ...created.promotion, coupon } }));
    } catch (error) {
      await stripe.coupons.del(coupon.id).catch(() => {});
      if ((error as { code?: string }).code === "resource_already_exists") {
        return c.json({ error: "That code already exists." }, 400);
      }
      throw error;
    }
  })

  /** Stops a code from being used. Codes can't be deleted in Stripe, only deactivated. */
  .post("/admin/promo-codes/:id/deactivate", async (c) => {
    const stripe = createStripe(c.env);
    if (!stripe) return c.json({ error: "Billing isn't configured: add your Stripe keys." }, 503);
    const id = c.req.param("id");
    if (!id.startsWith("promo_")) return c.json({ error: "Promo code not found" }, 404);
    const updated = await stripe.promotionCodes.update(id, { active: false }).catch((error) => {
      if ((error as { code?: string }).code === "resource_missing") return null;
      throw error;
    });
    if (!updated) return c.json({ error: "Promo code not found" }, 404);
    audit(c, "deactivate_promo_code", null, { code: updated.code });
    return c.json({ ok: true });
  });

function toPromoCode(promo: Stripe.PromotionCode): AdminPromoCode {
  const coupon = typeof promo.promotion.coupon === "object" ? promo.promotion.coupon : null;
  const discount = coupon?.percent_off
    ? `${coupon.percent_off}% off`
    : coupon?.amount_off
      ? `${formatMoney(coupon.amount_off, (coupon.currency ?? CREDIT_CURRENCY).toUpperCase())} off`
      : "Discount";
  const duration =
    coupon?.duration === "repeating"
      ? `${coupon.duration_in_months} months`
      : coupon?.duration === "forever"
        ? "Forever"
        : "First payment";
  return {
    id: promo.id,
    code: promo.code,
    active: promo.active,
    discount,
    duration,
    timesRedeemed: promo.times_redeemed,
    maxRedemptions: promo.max_redemptions,
    expiresAt: promo.expires_at ? new Date(promo.expires_at * 1000).toISOString() : null,
    createdAt: new Date(promo.created * 1000).toISOString(),
  };
}
