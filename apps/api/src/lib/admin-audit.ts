import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { getDb } from "../db";
import { user } from "../db/schema";
import type { AuthedEnv } from "../types";
import { capture } from "./analytics";

/** The user named by the `:id` route parameter, or undefined. */
export async function findTarget(c: Context<AuthedEnv>) {
  const id = c.req.param("id") ?? "";
  const [row] = await getDb(c.env.DB)
    .select({ id: user.id, email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return row;
}

/** Logs the admin action and mirrors it to analytics; never delays or fails the response. */
export function audit(
  c: Context<AuthedEnv>,
  action: string,
  target: { id: string; email: string } | null,
  extra: Record<string, unknown> = {},
) {
  console.log(`[admin] ${c.var.user.email} ${action} ${target ? `${target.id} (${target.email})` : ""}`.trimEnd());
  c.executionCtx.waitUntil(
    capture(c.env, {
      distinctId: c.var.user.id,
      event: "admin_action",
      properties: { action, ...(target && { targetUserId: target.id }), ...extra },
    }).catch((error) => console.error("[admin] audit capture failed", error)),
  );
}
