import { Hono } from "hono";
import { requireAuth, requirePlan, withSession } from "../middleware/auth";
import type { AuthedEnv } from "../types";

/**
 * Example of a plan-gated endpoint. Free users get a 402, which the
 * dashboard turns into an upgrade prompt. Replace with your product's API.
 */
export const proRoutes = new Hono<AuthedEnv>()
  .use("/pro/*", withSession, requireAuth)
  .get("/pro/example", requirePlan("pro"), (c) =>
    c.json({
      message: `Hi ${c.var.user.name.split(" ")[0]}, this response is only served to Pro subscribers.`,
      generatedAt: new Date().toISOString(),
    }),
  );
