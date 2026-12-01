import { lt } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "./db";
import { session, verification } from "./db/schema";
import { getAuth } from "./lib/auth";
import { accountRoutes } from "./routes/account";
import { adminRoutes } from "./routes/admin";
import { creditRoutes } from "./routes/credits";
import { fileRoutes } from "./routes/files";
import { proRoutes } from "./routes/pro";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>().basePath("/api");

app.onError((error, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path}`, error);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});
app.notFound((c) => c.json({ error: "Not found" }, 404));

app.get("/health", (c) => c.json({ ok: true }));

// Endpoints that email an address the caller chooses: also limited per
// recipient, so rotating IPs can't flood someone's inbox.
const EMAIL_SENDING_PATHS = new Set(["/api/auth/request-password-reset", "/api/auth/send-verification-email"]);

// Throttle auth mutations (sign-in, sign-up, password reset…) per client using
// Cloudflare's native rate limiter. Stripe webhooks and sign-out are exempt.
app.use("/auth/*", async (c, next) => {
  const { path } = c.req;
  if (c.req.method !== "POST" || path.endsWith("/stripe/webhook") || path.endsWith("/sign-out")) return next();

  const keys = [`${clientKey(c.req.header("cf-connecting-ip") ?? "local")}:${path}`];
  if (EMAIL_SENDING_PATHS.has(path)) {
    const body = await c.req.raw
      .clone()
      .json<{ email?: unknown }>()
      .catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email) keys.push(`email:${email}`);
  }
  for (const key of keys) {
    const { success } = await c.env.AUTH_RATE_LIMITER.limit({ key });
    if (!success) {
      return c.json(
        { code: "TOO_MANY_REQUESTS", message: "Too many attempts. Please wait a minute and try again." },
        429,
      );
    }
  }
  await next();
});

// Better Auth: sessions, email/password, Google OAuth, Stripe billing & webhooks.
app.on(["GET", "POST"], "/auth/*", (c) => getAuth(c.env).handler(c.req.raw));

app.route("/", fileRoutes);
app.route("/", accountRoutes);
app.route("/", creditRoutes);
app.route("/", adminRoutes);
app.route("/", proRoutes);

export default {
  fetch: app.fetch,

  // Daily housekeeping (see "triggers" in wrangler.jsonc).
  async scheduled(_controller, env) {
    const db = getDb(env.DB);
    const now = new Date();
    await db.delete(session).where(lt(session.expiresAt, now));
    await db.delete(verification).where(lt(verification.expiresAt, now));
  },
} satisfies ExportedHandler<CloudflareBindings>;

/** Rate-limit key for a client IP. IPv6 clients usually control a whole /64. */
function clientKey(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip; // IPv4 (or IPv4-mapped)
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).join(":")}::/64`;
}
