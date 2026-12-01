import type { Me } from "@fast/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "../db";
import { account, user } from "../db/schema";
import { isAdmin } from "../lib/admin";
import { requireAuth, withSession } from "../middleware/auth";
import { currentSubscriptionQuery, planOf } from "../lib/subscription";
import type { AuthedEnv } from "../types";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

// Scope middleware to this module's paths: a path-less `.use()` on a sub-app
// mounted at "/" would run for every /api route registered after it.
export const accountRoutes = new Hono<AuthedEnv>()
  .use("/me", withSession, requireAuth)
  .use("/account/*", withSession, requireAuth)

  /** Everything the dashboard needs about the current user, fresh from D1. */
  .get("/me", async (c) => {
    const db = getDb(c.env.DB);
    // c.var.user was just read from D1 (no cookie cache), so only the
    // subscription and linked accounts are left: one batched round trip.
    const { user: me } = c.var;
    const [[sub], accounts] = await db.batch([
      currentSubscriptionQuery(db, me.id),
      db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, me.id)),
    ]);

    const body: Me = {
      user: {
        id: me.id,
        name: me.name,
        email: me.email,
        emailVerified: me.emailVerified,
        image: me.image ?? null,
        createdAt: me.createdAt.toISOString(),
      },
      subscription: sub
        ? {
            id: sub.stripeSubscriptionId,
            plan: planOf(sub),
            status: sub.status,
            periodEnd: sub.periodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: !!sub.cancelAtPeriodEnd || !!sub.cancelAt,
          }
        : null,
      plan: planOf(sub),
      hasBillingAccount: "stripeCustomerId" in me && !!me.stripeCustomerId,
      providers: accounts.map((a) => a.providerId),
      isAdmin: isAdmin(c.env, me),
    };
    c.header("cache-control", "private, no-store");
    return c.json(body);
  })

  /** Upload a new avatar (raw image body) to R2. */
  .put("/account/avatar", async (c) => {
    const type = c.req.header("content-type")?.split(";")[0]?.trim() ?? "";
    const ext = AVATAR_TYPES[type];
    if (!ext) return c.json({ error: "Use a PNG, JPEG, WebP or GIF image." }, 415);
    const tooLarge = () => c.json({ error: "Images must be 2 MB or smaller." }, 413);
    if (Number(c.req.header("content-length") ?? 0) > MAX_AVATAR_BYTES) return tooLarge();
    const body = await readAtMost(c.req.raw.body, MAX_AVATAR_BYTES);
    if (!body) return tooLarge();
    if (body.byteLength === 0) return c.json({ error: "Empty file." }, 400);

    const { id: userId, image: previous } = c.var.user;
    const key = `avatars/${userId}/${crypto.randomUUID()}.${ext}`;
    await c.env.STORAGE.put(key, body, { httpMetadata: { contentType: type } });

    const image = `/api/files/${key}`;
    await getDb(c.env.DB).update(user).set({ image, updatedAt: new Date() }).where(eq(user.id, userId));
    c.executionCtx.waitUntil(deleteOwnedAvatar(c.env, userId, previous));
    return c.json({ image });
  })

  .delete("/account/avatar", async (c) => {
    const { id: userId, image: previous } = c.var.user;
    await getDb(c.env.DB).update(user).set({ image: null, updatedAt: new Date() }).where(eq(user.id, userId));
    c.executionCtx.waitUntil(deleteOwnedAvatar(c.env, userId, previous));
    return c.json({ image: null });
  });

/**
 * Reads a request body, keeping at most `max` bytes in memory (null if it's
 * larger). Oversized bodies are drained rather than abandoned mid-stream, which
 * can stall the proxy in front of the Worker.
 */
async function readAtMost(stream: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  if (!stream) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size <= max) chunks.push(chunk);
  }
  if (size > max) return null;
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function deleteOwnedAvatar(env: CloudflareBindings, userId: string, image: string | null | undefined) {
  const prefix = `/api/files/avatars/${userId}/`;
  if (image?.startsWith(prefix)) await env.STORAGE.delete(image.slice("/api/files/".length));
}
