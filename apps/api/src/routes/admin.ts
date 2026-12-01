import {
  ENTITLED_SUBSCRIPTION_STATUSES,
  getPlan,
  PAID_PLANS,
  type AdminStats,
  type AdminUser,
  type AdminUserList,
} from "@fast/shared";
import { and, count, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { getDb } from "../db";
import { session, subscription, user } from "../db/schema";
import { adminEmails, isAdmin } from "../lib/admin";
import { capture } from "../lib/analytics";
import { getAuth } from "../lib/auth";
import { planOf } from "../lib/subscription";
import { requireAdmin } from "../middleware/admin";
import { requireAuth, withSession } from "../middleware/auth";
import type { AuthedEnv } from "../types";

const PAGE_SIZE = 25;
const DAY = 24 * 60 * 60 * 1000;
const MAX_REASON = 200;

// Everything under /admin needs a session AND a verified admin email.
export const adminRoutes = new Hono<AuthedEnv>()
  .use("/admin/*", withSession, requireAuth, requireAdmin)
  .use("/admin/*", async (c, next) => {
    c.header("cache-control", "private, no-store");
    await next();
  })

  /** Headline numbers for the overview. */
  .get("/admin/stats", async (c) => {
    const db = getDb(c.env.DB);
    const now = Date.now();
    const startOfToday = new Date(now).setUTCHours(0, 0, 0, 0);
    const since30 = startOfToday - 29 * DAY; // 30 UTC days including today
    const countWhere = (condition?: ReturnType<typeof gte>) => db.select({ n: count() }).from(user).where(condition);
    const day = sql<string>`strftime('%Y-%m-%d', ${user.createdAt} / 1000, 'unixepoch')`;

    const [[total], [today], [last7], [last30], [verified], [deactivated], perDay, subs, recent] = await db.batch([
      countWhere(),
      countWhere(gte(user.createdAt, new Date(startOfToday))),
      countWhere(gte(user.createdAt, new Date(startOfToday - 6 * DAY))),
      countWhere(gte(user.createdAt, new Date(since30))),
      countWhere(eq(user.emailVerified, true)),
      countWhere(eq(user.banned, true)),
      db
        .select({ date: day, n: count() })
        .from(user)
        .where(gte(user.createdAt, new Date(since30)))
        .groupBy(day),
      db
        .select({
          plan: subscription.plan,
          status: subscription.status,
          cancel: subscription.cancelAtPeriodEnd,
          cancelAt: subscription.cancelAt,
          n: count(),
        })
        .from(subscription)
        .where(inArray(subscription.status, [...ENTITLED_SUBSCRIPTION_STATUSES]))
        .groupBy(subscription.plan, subscription.status, subscription.cancelAtPeriodEnd, subscription.cancelAt),
      db
        .select({
          userId: subscription.referenceId,
          email: user.email,
          plan: subscription.plan,
          status: subscription.status,
          periodStart: subscription.periodStart,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          cancelAt: subscription.cancelAt,
        })
        .from(subscription)
        .leftJoin(user, eq(user.id, subscription.referenceId))
        .where(inArray(subscription.status, [...ENTITLED_SUBSCRIPTION_STATUSES]))
        .orderBy(desc(subscription.periodStart))
        .limit(10),
    ]);

    const counts = new Map(perDay.map((row) => [row.date, row.n]));
    const signupsByDay = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(since30 + i * DAY).toISOString().slice(0, 10);
      return { date, count: counts.get(date) ?? 0 };
    });

    let activeSubscribers = 0;
    let trialing = 0;
    let pastDue = 0;
    let canceling = 0;
    let mrr = 0;
    const byPlan = new Map<string, number>();
    for (const row of subs) {
      const price = getPlan(row.plan).price;
      if (row.status === "trialing") trialing += row.n;
      else {
        if (row.status === "past_due") pastDue += row.n;
        else activeSubscribers += row.n;
        mrr += price * row.n; // past-due customers are still billed
      }
      if (row.cancel || row.cancelAt) canceling += row.n;
      byPlan.set(row.plan, (byPlan.get(row.plan) ?? 0) + row.n);
    }

    const body: AdminStats = {
      users: {
        total: total!.n,
        today: today!.n,
        last7Days: last7!.n,
        last30Days: last30!.n,
        verified: verified!.n,
        deactivated: deactivated!.n,
      },
      signupsByDay,
      billing: {
        activeSubscribers,
        trialing,
        pastDue,
        canceling,
        mrr,
        currency: PAID_PLANS[0]?.currency ?? "USD",
        byPlan: [...byPlan].map(([plan, n]) => ({ plan, count: n })),
        recent: recent.map((row) => ({
          userId: row.userId,
          email: row.email,
          plan: row.plan,
          status: row.status,
          periodStart: row.periodStart?.toISOString() ?? null,
          cancelAtPeriodEnd: !!row.cancelAtPeriodEnd || !!row.cancelAt,
        })),
      },
    };
    return c.json(body);
  })

  /** Newest users first. `?q=` matches name or email, `?page=` is 1-based. */
  .get("/admin/users", async (c) => {
    const db = getDb(c.env.DB);
    const q = (c.req.query("q") ?? "").trim().slice(0, 100);
    const page = Math.max(1, Math.floor(Number(c.req.query("page"))) || 1);
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const filter = q
      ? or(sql`${user.email} LIKE ${pattern} ESCAPE '\\'`, sql`${user.name} LIKE ${pattern} ESCAPE '\\'`)
      : undefined;

    const [[total], rows] = await db.batch([
      db.select({ n: count() }).from(user).where(filter),
      db
        .select()
        .from(user)
        .where(filter)
        .orderBy(desc(user.createdAt), desc(user.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE),
    ]);

    const subs = rows.length
      ? await db
          .select({ userId: subscription.referenceId, plan: subscription.plan, status: subscription.status })
          .from(subscription)
          .where(
            and(
              inArray(
                subscription.referenceId,
                rows.map((row) => row.id),
              ),
              inArray(subscription.status, [...ENTITLED_SUBSCRIPTION_STATUSES]),
            ),
          )
      : [];
    const subByUser = new Map(subs.map((sub) => [sub.userId, sub]));

    const users: AdminUser[] = rows.map((row) => {
      const sub = subByUser.get(row.id);
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        emailVerified: row.emailVerified,
        createdAt: row.createdAt.toISOString(),
        deactivated: !!row.banned,
        deactivatedReason: row.banReason ?? null,
        plan: planOf(sub),
        subscriptionStatus: sub?.status ?? null,
        isAdmin: isAdmin(c.env, row),
      };
    });
    const body: AdminUserList = { users, total: total!.n, page, pageSize: PAGE_SIZE };
    return c.json(body);
  })

  /** Deactivate: blocks sign-in and signs the user out everywhere. Reversible. */
  .post("/admin/users/:id/deactivate", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    if (target.id === c.var.user.id) return c.json({ error: "You can't deactivate your own account." }, 400);
    if (adminEmails(c.env).has(target.email.toLowerCase())) {
      return c.json({ error: "Admins can't be deactivated. Remove the email from ADMIN_EMAILS first." }, 400);
    }
    const body = await c.req.json<{ reason?: unknown }>().catch(() => null);
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, MAX_REASON) : "";

    const db = getDb(c.env.DB);
    await db.batch([
      db
        .update(user)
        .set({ banned: true, banReason: reason || null, banExpires: null, updatedAt: new Date() })
        .where(eq(user.id, target.id)),
      db.delete(session).where(eq(session.userId, target.id)),
    ]);
    audit(c, "deactivate_user", target, { reason });
    return c.json({ ok: true });
  })

  .post("/admin/users/:id/reactivate", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    const db = getDb(c.env.DB);
    await db
      .update(user)
      .set({ banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
      .where(eq(user.id, target.id));
    audit(c, "reactivate_user", target);
    return c.json({ ok: true });
  })

  /** Sign the user out of every device (they can sign back in). */
  .post("/admin/users/:id/revoke-sessions", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    await getDb(c.env.DB).delete(session).where(eq(session.userId, target.id));
    audit(c, "revoke_sessions", target);
    return c.json({ ok: true });
  })

  .post("/admin/users/:id/resend-verification", async (c) => {
    const target = await findTarget(c);
    if (!target) return c.json({ error: "User not found" }, 404);
    if (target.emailVerified) return c.json({ error: "This email is already verified." }, 400);
    await getAuth(c.env).api.sendVerificationEmail({ body: { email: target.email } });
    audit(c, "resend_verification", target);
    return c.json({ ok: true });
  });

async function findTarget(c: Context<AuthedEnv>) {
  const id = c.req.param("id") ?? "";
  const [row] = await getDb(c.env.DB)
    .select({ id: user.id, email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return row;
}

/** Logs the admin action and mirrors it to analytics; never delays or fails the response. */
function audit(
  c: Context<AuthedEnv>,
  action: string,
  target: { id: string; email: string },
  extra: Record<string, unknown> = {},
) {
  console.log(`[admin] ${c.var.user.email} ${action} ${target.id} (${target.email})`);
  c.executionCtx.waitUntil(
    capture(c.env, {
      distinctId: c.var.user.id,
      event: "admin_action",
      properties: { action, targetUserId: target.id, ...extra },
    }).catch((error) => console.error("[admin] audit capture failed", error)),
  );
}
