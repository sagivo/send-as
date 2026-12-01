/**
 * Send As hosted relay: the optional default, $5 per send-as address per month.
 *
 * Sign in with Google (identity only), verify your domain, send through our upstream
 * provider. Stores accounts, domains and subscription state; never message content
 * (nothing is logged or persisted from a send). Not used by the custom relay or by
 * the API-key providers, which stay fully user-owned.
 */
import { issueSession, readSession, verifyGoogleIdToken, type Jwks } from "./auth";
import { D1Store, type Store } from "./store";
import { verifyStripeSignature } from "./stripe";

export interface Env {
  DB: D1Database;
  SESSION_SECRET: string;
  RESEND_API_KEY: string;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  STRIPE_PRICE_ID: string;
  GOOGLE_CLIENT_ID: string;
  BILLING_ENFORCED: string;
  SUCCESS_URL: string;
  CANCEL_URL: string;
}

export interface Deps {
  store: Store;
  fetch: typeof fetch;
  now: number;
  jwks?: Jwks;
}

const VERSION = "0.1.0";
const MAX_RECIPIENTS = 50;
export const DAILY_SEND_LIMIT = 500;
const EMAIL_RE = /^[\x21-\x7e]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
/** Browser extension redirect URLs (chrome.identity.getRedirectURL): Chrome and Firefox. */
const RETURN_URL_RE = /^https:\/\/[a-z0-9]{8,64}\.(chromiumapp\.org|extensions\.allizom\.org)\/$/;
const MAX_BODY_BYTES = 30 * 1024 * 1024;

type Json = Record<string, unknown>;

function reply(body: Json, status = 200, origin?: string | null): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  if (origin && /^(chrome|moz)-extension:\/\//.test(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

const named = (a: { name?: string; email: string }) =>
  a.name ? `${a.name.replace(/["\r\n<>]/g, "")} <${a.email}>` : a.email;
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => String(v).trim()) : []);
const validList = (list: string[]) => list.every((e) => EMAIL_RE.test(e) && e.length <= 254);

export const billingEnforced = (env: Env) => env.BILLING_ENFORCED === "true";
const activeStatus = (status: string) => status === "active" || status === "trialing";

async function resend(env: Env, deps: Deps, path: string, init: RequestInit = {}): Promise<Response> {
  return deps.fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json", ...init.headers },
  });
}

async function readJson(request: Request): Promise<Json | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? (value as Json) : null;
  } catch {
    return null;
  }
}

interface ResendDomain {
  id?: string;
  status?: string;
  records?: unknown[];
}

async function sign_in(request: Request, env: Env, deps: Deps, origin: string | null): Promise<Response> {
  const body = await readJson(request);
  const idToken = typeof body?.idToken === "string" ? body.idToken : "";
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  let jwks = deps.jwks;
  if (!jwks) {
    const response = await deps.fetch("https://www.googleapis.com/oauth2/v3/certs");
    if (!response.ok) return reply({ ok: false, message: "Couldn't reach Google. Try again." }, 502, origin);
    jwks = (await response.json()) as Jwks;
  }
  const nowSeconds = Math.floor(deps.now / 1000);
  const identity = await verifyGoogleIdToken(idToken, { clientId: env.GOOGLE_CLIENT_ID, nonce, jwks, nowSeconds });
  if (!identity) return reply({ ok: false, message: "Google sign-in couldn't be verified. Try again." }, 401, origin);
  await deps.store.upsertUser(identity.sub, identity.email, deps.now);
  const token = await issueSession(env.SESSION_SECRET, identity.sub, identity.email, nowSeconds);
  return reply({ ok: true, token, email: identity.email }, 200, origin);
}

async function entitlement(
  env: Env,
  deps: Deps,
  userId: string,
  email: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!billingEnforced(env)) return { ok: true };
  const sub = await deps.store.getSubscription(userId);
  if (!sub || !activeStatus(sub.status))
    return {
      ok: false,
      message: "The Send As relay needs a subscription ($5 per address per month). Subscribe in Send As settings.",
    };
  const used = await deps.store.touchAddress(userId, email);
  if (used > sub.quantity)
    return {
      ok: false,
      message: `Your subscription covers ${sub.quantity} address${sub.quantity === 1 ? "" : "es"}. Add more in Send As settings.`,
    };
  return { ok: true };
}

async function send(env: Env, deps: Deps, userId: string, body: Json, origin: string | null): Promise<Response> {
  const m = (body.message ?? null) as Json | null;
  const from = (m?.from ?? null) as { email?: string; name?: string } | null;
  const email = (from?.email ?? "").trim().toLowerCase();
  if (!m || !EMAIL_RE.test(email)) return reply({ ok: false, message: "Missing sender." }, 400, origin);
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const row = await deps.store.getDomain(domain);
  if (!row || row.userId !== userId || row.status !== "verified")
    return reply(
      { ok: false, message: `${domain} isn't verified on your account yet. Verify it in Send As settings.` },
      403,
      origin,
    );

  const to = strings(m.to),
    cc = strings(m.cc),
    bcc = strings(m.bcc);
  const all = [...to, ...cc, ...bcc];
  if (!all.length || all.length > MAX_RECIPIENTS || !validList(all))
    return reply({ ok: false, message: "Invalid recipients." }, 400, origin);

  const pay = await entitlement(env, deps, userId, email);
  if (!pay.ok) return reply({ ok: false, message: pay.message, stage: "billing" }, 402, origin);
  const day = new Date(deps.now).toISOString().slice(0, 10);
  if ((await deps.store.bumpUsage(userId, day)) > DAILY_SEND_LIMIT)
    return reply(
      { ok: false, message: "Daily sending limit reached. Try again tomorrow.", retryable: false },
      429,
      origin,
    );

  const headers: Record<string, string> = {};
  if (typeof m.inReplyTo === "string" && m.inReplyTo) headers["In-Reply-To"] = m.inReplyTo;
  const refs = strings(m.references);
  if (refs.length) headers.References = refs.join(" ");
  const attachments = (Array.isArray(m.attachments) ? m.attachments : []) as {
    filename?: string;
    contentBase64?: string;
  }[];

  const response = await resend(env, deps, "/emails", {
    method: "POST",
    body: JSON.stringify({
      from: named({ name: from?.name, email }),
      to: to.length ? to : undefined,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject: String(m.subject ?? "").slice(0, 998),
      html: String(m.html ?? ""),
      text: String(m.text ?? ""),
      headers,
      attachments: attachments.length
        ? attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 }))
        : undefined,
    }),
  });
  if (!response.ok)
    return reply(
      {
        ok: false,
        message:
          response.status === 429
            ? "The relay is busy. Try again in a moment."
            : "The relay couldn't send this message.",
        retryable: response.status >= 429,
      },
      502,
      origin,
    );
  return reply({ ok: true }, 200, origin);
}

async function domains(
  request: Request,
  env: Env,
  deps: Deps,
  userId: string,
  path: string,
  origin: string | null,
): Promise<Response> {
  if (request.method === "POST" && path === "/v1/domains") {
    const body = await readJson(request);
    const domain = (typeof body?.domain === "string" ? body.domain : "").trim().toLowerCase();
    if (!DOMAIN_RE.test(domain)) return reply({ ok: false, message: "Enter a domain like yourbiz.com." }, 400, origin);
    const existing = await deps.store.getDomain(domain);
    if (existing && existing.userId !== userId)
      return reply({ ok: false, message: "That domain is already registered to another account." }, 409, origin);
    if (existing) return domainStatus(env, deps, existing.domain, userId, origin);
    const created = await resend(env, deps, "/domains", { method: "POST", body: JSON.stringify({ name: domain }) });
    const data = (await created.json().catch(() => ({}))) as ResendDomain;
    if (!created.ok || !data.id)
      return reply({ ok: false, message: "Couldn't register that domain. Check the name." }, 502, origin);
    await deps.store.putDomain({ domain, userId, resendId: data.id, status: "pending" });
    return reply({ ok: true, domain, status: "pending", records: data.records ?? [] }, 200, origin);
  }
  const match = /^\/v1\/domains\/([^/]+)$/.exec(path);
  if (request.method === "GET" && match)
    return domainStatus(env, deps, decodeURIComponent(match[1]!).toLowerCase(), userId, origin);
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/** Asks the provider to re-check DNS, then reports the current state and the records to add. */
async function domainStatus(
  env: Env,
  deps: Deps,
  domain: string,
  userId: string,
  origin: string | null,
): Promise<Response> {
  const row = await deps.store.getDomain(domain);
  if (!row || row.userId !== userId) return reply({ ok: false, message: "Unknown domain." }, 404, origin);
  if (row.status !== "verified") await resend(env, deps, `/domains/${row.resendId}/verify`, { method: "POST" });
  const response = await resend(env, deps, `/domains/${row.resendId}`);
  const data = (await response.json().catch(() => ({}))) as ResendDomain;
  if (!response.ok) return reply({ ok: false, message: "Couldn't check the domain. Try again." }, 502, origin);
  const status = data.status === "verified" ? "verified" : "pending";
  if (status !== row.status) await deps.store.putDomain({ ...row, status });
  return reply({ ok: true, domain, status, records: data.records ?? [] }, 200, origin);
}

async function billing(
  request: Request,
  env: Env,
  deps: Deps,
  session: { sub: string; email: string },
  origin: string | null,
): Promise<Response> {
  const body = await readJson(request);
  const quantity = Number(body?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500)
    return reply({ ok: false, message: "Choose how many addresses (1 or more)." }, 400, origin);
  // The extension passes its own browser redirect URL so checkout returns to the page that started it.
  const returnUrl = typeof body?.returnUrl === "string" && RETURN_URL_RE.test(body.returnUrl) ? body.returnUrl : null;
  const existing = await deps.store.getSubscription(session.sub);
  if (existing && activeStatus(existing.status))
    return reply(
      { ok: false, message: "You already have a subscription. Use Manage billing to change it." },
      409,
      origin,
    );
  const form = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": env.STRIPE_PRICE_ID,
    "line_items[0][quantity]": String(quantity),
    "line_items[0][adjustable_quantity][enabled]": "true",
    "line_items[0][adjustable_quantity][minimum]": "1",
    customer_email: session.email,
    client_reference_id: session.sub,
    "subscription_data[metadata][user_id]": session.sub,
    success_url: returnUrl ? `${returnUrl}billing/success` : env.SUCCESS_URL,
    cancel_url: returnUrl ? `${returnUrl}billing/cancel` : env.CANCEL_URL,
  });
  const response = await deps.fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const data = (await response.json().catch(() => ({}))) as { url?: string };
  if (!response.ok || !data.url)
    return reply({ ok: false, message: "Couldn't start checkout. Try again." }, 502, origin);
  return reply({ ok: true, url: data.url }, 200, origin);
}

/** Stripe's customer portal: change the number of addresses, update the card, cancel. */
async function portal(env: Env, deps: Deps, userId: string, body: Json | null, origin: string | null) {
  const sub = await deps.store.getSubscription(userId);
  if (!sub?.customer) return reply({ ok: false, message: "No subscription yet." }, 404, origin);
  const returnUrl = typeof body?.returnUrl === "string" && RETURN_URL_RE.test(body.returnUrl) ? body.returnUrl : null;
  const response = await deps.fetch("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ customer: sub.customer, return_url: returnUrl ?? env.SUCCESS_URL }),
  });
  const data = (await response.json().catch(() => ({}))) as { url?: string };
  if (!response.ok || !data.url) return reply({ ok: false, message: "Couldn't open billing. Try again." }, 502, origin);
  return reply({ ok: true, url: data.url }, 200, origin);
}

interface StripeSubscription {
  id: string;
  status: string;
  customer: string;
  metadata?: { user_id?: string };
  items: { data: { quantity?: number }[] };
}

async function stripeWebhook(request: Request, env: Env, deps: Deps): Promise<Response> {
  const raw = await request.text();
  if (
    !(await verifyStripeSignature(
      raw,
      request.headers.get("stripe-signature"),
      env.STRIPE_WEBHOOK_SECRET,
      Math.floor(deps.now / 1000),
    ))
  )
    return reply({ error: "bad signature" }, 400);
  let event: { type: string; data: { object: StripeSubscription } };
  try {
    event = JSON.parse(raw);
  } catch {
    return reply({ error: "bad payload" }, 400);
  }
  if (!event.type.startsWith("customer.subscription.")) return reply({ received: true, ignored: event.type });
  const sub = event.data.object;
  const userId = sub.metadata?.user_id;
  if (!userId) return reply({ received: true, ignored: "no user" });
  const quantity = sub.items.data.reduce((sum, item) => sum + (item.quantity ?? 0), 0);
  await deps.store.putSubscription({
    userId,
    customer: sub.customer,
    subscription: sub.id,
    quantity,
    status: event.type === "customer.subscription.deleted" ? "canceled" : sub.status,
  });
  return reply({ received: true });
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");

  if (request.method === "OPTIONS") {
    const headers = new Headers();
    if (origin && /^(chrome|moz)-extension:\/\//.test(origin)) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-allow-headers", "authorization, content-type");
      headers.set("access-control-allow-methods", "GET, POST");
      headers.set("access-control-max-age", "86400");
      headers.set("vary", "origin");
    }
    return new Response(null, { status: 204, headers });
  }
  if (url.pathname === "/" && request.method === "GET")
    return reply({ name: "send-as-hosted", version: VERSION, ok: true }, 200, origin);
  if (url.pathname === "/stripe/webhook" && request.method === "POST") return stripeWebhook(request, env, deps);
  if (url.pathname === "/auth/google" && request.method === "POST") return sign_in(request, env, deps, origin);
  if (!url.pathname.startsWith("/v1/")) return reply({ ok: false, message: "Not found" }, 404, origin);

  const token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const session = await readSession(env.SESSION_SECRET, token, Math.floor(deps.now / 1000));
  if (!session) return reply({ ok: false, message: "Unauthorized" }, 401, origin);

  if (
    (url.pathname === "/v1/me" && request.method === "GET") ||
    (url.pathname === "/v1/verify" && request.method === "POST")
  ) {
    const list = await deps.store.listDomains(session.sub);
    const sub = await deps.store.getSubscription(session.sub);
    return reply(
      {
        ok: true,
        email: session.email,
        domains: list.map((d) => ({ domain: d.domain, status: d.status })),
        billing: {
          enforced: billingEnforced(env),
          status: sub?.status ?? "none",
          quantity: sub?.quantity ?? 0,
          addresses: await deps.store.countAddresses(session.sub),
        },
      },
      200,
      origin,
    );
  }
  if (url.pathname.startsWith("/v1/domains")) return domains(request, env, deps, session.sub, url.pathname, origin);
  if (request.method !== "POST") return reply({ ok: false, message: "Method not allowed" }, 405, origin);
  if (url.pathname === "/v1/billing/checkout") return billing(request, env, deps, session, origin);
  if (url.pathname === "/v1/billing/portal") return portal(env, deps, session.sub, await readJson(request), origin);
  if (url.pathname === "/v1/send") {
    const body = await readJson(request);
    if (!body) return reply({ ok: false, message: "Invalid or too large request." }, 400, origin);
    return send(env, deps, session.sub, body, origin);
  }
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env, { store: new D1Store(env.DB), fetch, now: Date.now() }),
} satisfies ExportedHandler<Env>;
