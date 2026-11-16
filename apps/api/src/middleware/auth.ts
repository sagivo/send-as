import type { PlanId } from "@fast/shared";
import { createMiddleware } from "hono/factory";
import { getDb } from "../db";
import { getAuth } from "../lib/auth";
import { getEffectivePlan } from "../lib/subscription";
import type { AppEnv, AuthedEnv } from "../types";

/**
 * Resolves the session (if any) and exposes it as c.var.user / c.var.session.
 * Better Auth slides the session's expiry once a day (`updateAge`); its
 * refreshed cookie is forwarded so active users stay signed in.
 */
export const withSession = createMiddleware<AppEnv>(async (c, next) => {
  if (c.var.session !== undefined) return next(); // already resolved
  const { headers, response } = await getAuth(c.env).api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  c.set("user", response?.user ?? null);
  c.set("session", response?.session ?? null);
  await next();
  for (const cookie of headers.getSetCookie()) c.res.headers.append("set-cookie", cookie);
});

/** 401 unless signed in. Use after withSession. */
export const requireAuth = createMiddleware<AuthedEnv>(async (c, next) => {
  if (!c.var.user) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

/**
 * 402 unless the user has one of the given plans. Use after requireAuth:
 *   app.get("/reports", requirePlan("pro"), handler)
 */
export const requirePlan = (...plans: PlanId[]) =>
  createMiddleware<AuthedEnv>(async (c, next) => {
    const plan = await getEffectivePlan(getDb(c.env.DB), c.var.user.id);
    if (!plans.includes(plan)) {
      return c.json({ error: "Upgrade required", requiredPlans: plans, currentPlan: plan }, 402);
    }
    await next();
  });
