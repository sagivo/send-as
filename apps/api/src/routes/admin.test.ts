import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Hono } from "hono";
import { createTestDb } from "../../test/d1";
import type { AppEnv } from "../types";

// The real auth module needs the Workers runtime; swap in a fake session lookup.
let sessionUser: { id: string; email: string; emailVerified: boolean } | null = null;
mock.module("../lib/auth", () => ({
  getAuth: () => ({
    api: {
      getSession: async () => ({
        headers: new Headers(),
        response: sessionUser && { user: sessionUser, session: { id: "s" } },
      }),
      sendVerificationEmail: async () => ({ status: true }),
    },
  }),
}));
const { adminRoutes } = await import("./admin");

const ADMIN = { id: "admin", email: "boss@example.com", emailVerified: true };
let db: Awaited<ReturnType<typeof createTestDb>>;

function insertUser(id: string, email: string, { verified = 1, createdAt = Date.now() } = {}) {
  db.sqlite.run(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    `Name ${id}`,
    email,
    verified,
    createdAt,
    createdAt,
  );
}

beforeEach(async () => {
  db = await createTestDb();
  sessionUser = ADMIN;
  insertUser("admin", ADMIN.email);
  insertUser("u1", "ann@example.com");
  insertUser("u2", "bob_50%@example.com", { createdAt: Date.now() - 3 * 86_400_000 });
  db.sqlite.run(
    "INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('s1', 9e15, 't1', 0, 0, 'u1')",
  );
  db.sqlite.run(
    "INSERT INTO subscription (id, plan, reference_id, status, period_start) VALUES ('sub1', 'pro', 'u1', 'active', ?)",
    Date.now(),
  );
});

function call(path: string, method = "GET", body?: unknown) {
  const app = new Hono<AppEnv>().basePath("/api").route("/", adminRoutes);
  return app.request(
    `http://localhost/api${path}`,
    { method, body: body ? JSON.stringify(body) : undefined },
    {
      DB: db.binding,
      ADMIN_EMAILS: " Boss@Example.com , other@example.com",
    } as unknown as CloudflareBindings,
    { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
  );
}

describe("admin access", () => {
  test("signed-out requests get 401", async () => {
    sessionUser = null;
    expect((await call("/admin/stats")).status).toBe(401);
  });
  test("signed-in users outside ADMIN_EMAILS get 403 on every endpoint", async () => {
    sessionUser = { id: "u1", email: "ann@example.com", emailVerified: true };
    for (const [path, method] of [
      ["/admin/stats", "GET"],
      ["/admin/users", "GET"],
      ["/admin/users/u2/deactivate", "POST"],
      ["/admin/users/u2/revoke-sessions", "POST"],
      ["/admin/users/u2/credits", "GET"],
      ["/admin/users/u2/credits", "POST"],
      ["/admin/promo-codes", "GET"],
      ["/admin/promo-codes", "POST"],
    ] as const) {
      expect((await call(path, method)).status).toBe(403);
    }
  });
  test("an admin email that isn't verified is refused", async () => {
    sessionUser = { ...ADMIN, emailVerified: false };
    expect((await call("/admin/stats")).status).toBe(403);
  });
  test("the email match ignores case and surrounding spaces", async () => {
    expect((await call("/admin/stats")).status).toBe(200);
  });
});

describe("stats", () => {
  test("counts users, signups and subscribers", async () => {
    const stats = await (await call("/admin/stats")).json<any>();
    expect(stats.users).toMatchObject({ total: 3, today: 2, last7Days: 3, verified: 3, deactivated: 0 });
    expect(stats.signupsByDay).toHaveLength(30);
    expect(stats.signupsByDay.reduce((n: number, d: any) => n + d.count, 0)).toBe(3);
    expect(stats.billing).toMatchObject({ activeSubscribers: 1, mrr: 19, pastDue: 0 });
    expect(stats.billing.recent[0]).toMatchObject({ email: "ann@example.com", plan: "pro" });
  });
});

describe("user list", () => {
  test("lists newest first with plans", async () => {
    const list = await (await call("/admin/users")).json<any>();
    expect(list.total).toBe(3);
    expect(list.users.at(-1).id).toBe("u2");
    expect(list.users.find((u: any) => u.id === "u1")).toMatchObject({ plan: "pro", isAdmin: false });
    expect(list.users.find((u: any) => u.id === "admin").isAdmin).toBe(true);
  });
  test("search treats LIKE wildcards literally", async () => {
    expect((await (await call("/admin/users?q=50%25")).json<any>()).total).toBe(1);
    expect((await (await call("/admin/users?q=%25")).json<any>()).total).toBe(1);
    expect((await (await call("/admin/users?q=ANN")).json<any>()).total).toBe(1);
  });
  test("a bad page number falls back to the first page", async () => {
    expect((await (await call("/admin/users?page=abc")).json<any>()).page).toBe(1);
  });
});

describe("deactivation", () => {
  test("deactivating blocks the user and removes their sessions; reactivating restores", async () => {
    const res = await call("/admin/users/u1/deactivate", "POST", { reason: "spam" });
    expect(res.status).toBe(200);
    expect(db.sqlite.query("SELECT banned, ban_reason FROM user WHERE id='u1'").get()).toEqual({
      banned: 1,
      ban_reason: "spam",
    });
    expect(db.sqlite.query("SELECT count(*) AS n FROM session WHERE user_id='u1'").get()).toEqual({ n: 0 });

    expect((await call("/admin/users/u1/reactivate", "POST")).status).toBe(200);
    expect(db.sqlite.query("SELECT banned, ban_reason FROM user WHERE id='u1'").get()).toEqual({
      banned: 0,
      ban_reason: null,
    });
  });
  test("admins can't deactivate themselves or each other", async () => {
    expect((await call("/admin/users/admin/deactivate", "POST")).status).toBe(400);
    insertUser("other", "other@example.com");
    expect((await call("/admin/users/other/deactivate", "POST")).status).toBe(400);
  });
  test("unknown users are 404", async () => {
    expect((await call("/admin/users/nope/deactivate", "POST")).status).toBe(404);
  });
  test("resending verification only works for unverified emails", async () => {
    expect((await call("/admin/users/u1/resend-verification", "POST")).status).toBe(400);
    insertUser("u3", "new@example.com", { verified: 0 });
    expect((await call("/admin/users/u3/resend-verification", "POST")).status).toBe(200);
  });
});

describe("credits", () => {
  const grant = (amount: unknown, note: unknown = "goodwill", id = "u1") =>
    call(`/admin/users/${id}/credits`, "POST", { amount, note });

  test("grants are recorded in the ledger with the admin and a note", async () => {
    const res = await grant(12.5);
    expect(res.status).toBe(200);
    const summary = await res.json<any>();
    expect(summary.balance).toBe(1250);
    expect(summary.entries[0]).toMatchObject({ amount: 1250, kind: "admin", note: "goodwill", createdBy: ADMIN.email });
    expect((await (await call("/admin/users/u1/credits")).json<any>()).balance).toBe(1250);
  });

  test("validates amount and requires a note", async () => {
    for (const amount of [0, "5", null, 1001, -1001, NaN]) expect((await grant(amount)).status).toBe(400);
    expect((await grant(5, "  ")).status).toBe(400);
    expect((await grant(5, 42)).status).toBe(400);
    expect((await call("/admin/users/nope/credits", "POST", { amount: 5, note: "x" })).status).toBe(404);
  });

  test("can't deduct more than the balance", async () => {
    await grant(10);
    expect((await grant(-10.01)).status).toBe(400);
    expect((await (await grant(-4)).json<any>()).balance).toBe(600);
  });

  test("promo codes report missing billing instead of failing", async () => {
    expect((await call("/admin/promo-codes")).status).toBe(503);
  });
});
