import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createTestDb } from "../test/d1";
import { createAuth } from "./auth";

const user = {
  id: "deletion-fixture",
  name: "Audit User",
  email: "audit@example.com",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  image: null,
};

afterEach(() => mock.restore());

async function fixture(customerId: string | null = null, stripeKey = "") {
  const db = await createTestDb();
  db.sqlite.run(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at, stripe_customer_id) VALUES (?, ?, ?, 1, ?, ?, ?)",
    user.id,
    user.name,
    user.email,
    Date.now(),
    Date.now(),
    customerId,
  );
  const remaining = new Set(Array.from({ length: 1001 }, (_, i) => `avatars/${user.id}/${i}.png`));
  const storage = {
    list: mock(async ({ cursor }: { cursor?: string }) => ({
      objects: [...remaining].slice(0, 1000).map((key) => ({ key })),
      truncated: !cursor && remaining.size > 1000,
      cursor: !cursor && remaining.size > 1000 ? "next-page" : undefined,
    })),
    delete: mock(async (keys: string[]) => {
      keys.forEach((key) => remaining.delete(key));
    }),
  };
  const auth = createAuth({
    DB: db.binding,
    STORAGE: storage,
    APP_URL: "http://localhost:4321",
    BETTER_AUTH_SECRET: "audit-only-secret-with-at-least-32-characters",
    STRIPE_SECRET_KEY: stripeKey,
    STRIPE_PRICE_PRO: "price_fixture",
    STRIPE_WEBHOOK_SECRET: "whsec_fixture",
  } as unknown as CloudflareBindings);
  const context = await auth.$context;
  const remove = () =>
    context.options.user!.deleteUser!.beforeDelete!(user, new Request("http://localhost:4321/api/auth/delete-user"));
  return { ...db, storage, remaining, remove };
}

describe("account deletion", () => {
  test("removes every page of owned avatars", async () => {
    const f = await fixture();
    try {
      await f.remove();
      expect(f.remaining.size).toBe(0);
    } finally {
      f.sqlite.close();
    }
  });

  test("keeps a billed account when Stripe is disabled, even if the parsed user lacks billing fields", async () => {
    const f = await fixture("cus_existing");
    try {
      await expect(f.remove()).rejects.toThrow(/billing/i);
      expect(f.storage.delete).not.toHaveBeenCalled();
    } finally {
      f.sqlite.close();
    }
  });

  test("cancels billing using the stored customer before removing uploads", async () => {
    const sent = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "cus_existing", deleted: true }), {
        headers: { "content-type": "application/json" },
      }),
    );
    const f = await fixture("cus_existing", "sk_test_fixture");
    try {
      await f.remove();
      expect(sent).toHaveBeenCalledTimes(1);
      expect(String(sent.mock.calls[0]![0])).toBe("https://api.stripe.com/v1/customers/cus_existing");
      expect(sent.mock.calls[0]![1]!.method).toBe("DELETE");
      expect(f.remaining.size).toBe(0);
    } finally {
      f.sqlite.close();
    }
  });

  test("keeps uploads intact when Stripe refuses customer deletion", async () => {
    spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { type: "invalid_request_error", code: "account_invalid", message: "Billing fixture unavailable" },
        }),
        { status: 400 },
      ),
    );
    const f = await fixture("cus_existing", "sk_test_fixture");
    try {
      await expect(f.remove()).rejects.toThrow("Billing fixture unavailable");
      expect(f.storage.list).not.toHaveBeenCalled();
      expect(f.remaining.size).toBe(1001);
    } finally {
      f.sqlite.close();
    }
  });

  test("allows cleanup when the Stripe customer was already deleted", async () => {
    spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { type: "invalid_request_error", code: "resource_missing", message: "No such customer" },
        }),
        { status: 404 },
      ),
    );
    const f = await fixture("cus_existing", "sk_test_fixture");
    try {
      await f.remove();
      expect(f.remaining.size).toBe(0);
    } finally {
      f.sqlite.close();
    }
  });
});
