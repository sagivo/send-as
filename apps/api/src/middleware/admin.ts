import { createMiddleware } from "hono/factory";
import { isAdmin } from "../lib/admin";
import type { AuthedEnv } from "../types";

/** 403 unless the signed-in user is a verified admin email. Use after requireAuth. */
export const requireAdmin = createMiddleware<AuthedEnv>(async (c, next) => {
  if (!isAdmin(c.env, c.var.user)) return c.json({ error: "Forbidden" }, 403);
  await next();
});
