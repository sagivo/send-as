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
  /** Stripe Customer Portal configuration (bpc_…) for Send As. Needed when the Stripe account hosts other products. */
  STRIPE_PORTAL_CONFIG_ID?: string;
  /** Optional pre-created Stripe coupon ID for the welcome credit; if unset, a single-use coupon is created per user. */
  STRIPE_CREDIT_COUPON_ID?: string;
  /** Welcome credit policy: "first_month" (default, $0 first checkout), an integer in cents (e.g. "500"), or "0" to disable. */
  WELCOME_CREDIT_CENTS?: string;
  GOOGLE_CLIENT_ID: string;
  BILLING_ENFORCED: string;
  /** The account page on the website (Stripe returns here). */
  APP_URL: string;
  /** Comma-separated web origins allowed to call the API (the website; localhost in development). */
  WEB_ORIGINS: string;
}

export interface Deps {
  store: Store;
  fetch: typeof fetch;
  now: number;
  jwks?: Jwks;
}

const VERSION = "0.2.0";
const MAX_RECIPIENTS = 50;
export const DAILY_SEND_LIMIT = 500;
export const PRICE_PER_ADDRESS_CENTS = 500;
const EMAIL_RE = /^[\x21-\x7e]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const CHECKOUT_SESSION_RE = /^cs_[a-zA-Z0-9_]+$/;
const MAX_BODY_BYTES = 30 * 1024 * 1024;

/** Free consumer webmail domains users don't own DNS for. */
export const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
]);

type Json = Record<string, unknown>;

function reply(body: Json, status = 200, origin?: string | null): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

/** CORS: the extension (any install) and the website. Everything else gets no CORS headers. */
export function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  if (/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/.test(origin)) return origin;
  const web = (env.WEB_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return web.includes(origin) ? origin : null;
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
  message?: string;
  status?: string;
  records?: unknown[];
}

async function sign_in(request: Request, env: Env, deps: Deps, origin: string | null): Promise<Response> {
  const body = await readJson(request);
  const idToken = typeof body?.idToken === "string" ? body.idToken : "";
  const nonce = typeof body?.nonce === "string" ? body.nonce : "";
  let jwks = deps.jwks;
  if (!jwks) {
    try {
      const response = await deps.fetch("https://www.googleapis.com/oauth2/v3/certs");
      if (!response.ok) return reply({ ok: false, message: "Couldn't reach Google. Try again." }, 502, origin);
      jwks = (await response.json()) as Jwks;
    } catch {
      return reply({ ok: false, message: "Couldn't reach Google. Try again." }, 502, origin);
    }
  }
  const nowSeconds = Math.floor(deps.now / 1000);
  const identity = await verifyGoogleIdToken(idToken, { clientId: env.GOOGLE_CLIENT_ID, nonce, jwks, nowSeconds });
  if (!identity) return reply({ ok: false, message: "Google sign-in couldn't be verified. Try again." }, 401, origin);
  await deps.store.upsertUser(identity.sub, identity.email, deps.now);
  const token = await issueSession(env.SESSION_SECRET, identity.sub, identity.email, nowSeconds);
  return reply({ ok: true, token, email: identity.email }, 200, origin);
}

const plural = (n: number) => `${n} address${n === 1 ? "" : "es"}`;

/** Addresses an account may set up before it pays (they can't send until then). Limits domain-registration abuse. */
export const MAX_UNPAID_ADDRESSES = 50;

const activeSubscription = async (deps: Deps, userId: string) => {
  const sub = await deps.store.getSubscription(userId);
  return sub && activeStatus(sub.status) ? sub : null;
};

/**
 * Website flow: sign in → choose how many → set them up → pay → install the extension. So addresses are set up
 * before paying (up to MAX_UNPAID_ADDRESSES); once subscribed, the plan's quantity is the limit.
 */
async function allowance(deps: Deps, userId: string): Promise<number> {
  return (await activeSubscription(deps, userId))?.quantity ?? MAX_UNPAID_ADDRESSES;
}

async function entitlement(
  env: Env,
  deps: Deps,
  userId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!billingEnforced(env)) return { ok: true };
  const sub = await activeSubscription(deps, userId);
  const allowed = sub?.quantity ?? 0;
  if (!sub)
    return {
      ok: false,
      message: "The Send As relay needs a subscription ($5 per address per month). Subscribe at getsendas.com/app.",
    };
  const used = (await deps.store.listAddresses(userId)).length;
  if (used > allowed)
    return {
      ok: false,
      message: `Your plan covers ${plural(allowed)} but ${plural(used)} are set up. Remove some or change your plan at getsendas.com/app.`,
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
      { ok: false, message: `${domain} isn't verified on your account yet. Finish it at getsendas.com/app.` },
      403,
      origin,
    );
  if (!(await deps.store.listAddresses(userId)).some((a) => a.email === email))
    return reply(
      { ok: false, message: `${email} isn't set up on your account. Add it at getsendas.com/app.` },
      403,
      origin,
    );

  const to = strings(m.to),
    cc = strings(m.cc),
    bcc = strings(m.bcc);
  const all = [...to, ...cc, ...bcc];
  if (!all.length || all.length > MAX_RECIPIENTS || !validList(all))
    return reply({ ok: false, message: "Invalid recipients." }, 400, origin);

  const pay = await entitlement(env, deps, userId);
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

  let response: Response;
  try {
    response = await resend(env, deps, "/emails", {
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
  } catch {
    return reply(
      { ok: false, message: "The relay couldn't reach the mail provider. Try again.", retryable: true },
      502,
      origin,
    );
  }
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

type Outcome<T> = { ok: true; data: T } | { ok: false; status: number; message: string };
interface DomainState {
  domain: string;
  status: "verified" | "pending";
  records: unknown[];
}
const answer = <T extends object>(o: Outcome<T>, origin: string | null) =>
  o.ok ? reply({ ok: true, ...o.data }, 200, origin) : reply({ ok: false, message: o.message }, o.status, origin);

/** Registers the domain with the provider on first use; afterwards reports its state. */
async function ensureDomain(env: Env, deps: Deps, userId: string, domain: string): Promise<Outcome<DomainState>> {
  if (!DOMAIN_RE.test(domain)) return { ok: false, status: 400, message: "Enter a domain like yourbiz.com." };
  if (FREE_WEBMAIL_DOMAINS.has(domain))
    return {
      ok: false,
      status: 400,
      message: `Enter your own domain (like you@yourbiz.com), not ${domain} — you can't add DNS records to a free webmail domain.`,
    };
  const existing = await deps.store.getDomain(domain);
  if (existing && existing.userId !== userId)
    return { ok: false, status: 409, message: "That domain is already registered to another account." };
  if (existing) return domainStatus(env, deps, domain, userId);
  let created: Response;
  try {
    created = await resend(env, deps, "/domains", { method: "POST", body: JSON.stringify({ name: domain }) });
  } catch {
    return { ok: false, status: 502, message: "Couldn't reach the mail provider. Try again." };
  }
  const data = (await created.json().catch(() => ({}))) as ResendDomain;
  if (!created.ok || !data.id) {
    // Provider errors carry no user content (just a reason such as "domain limit reached"); show it so the cause is visible.
    const reason = typeof data.message === "string" ? data.message.slice(0, 200) : "";
    return {
      ok: false,
      status: 502,
      message: `Couldn't register that domain${reason ? `: ${reason}` : ". Check the name."}`,
    };
  }
  await deps.store.putDomain({ domain, userId, resendId: data.id, status: "pending" });
  return { ok: true, data: { domain, status: "pending", records: data.records ?? [] } };
}

/** Asks the provider to re-check DNS, then reports the current state and the records to add. */
async function domainStatus(env: Env, deps: Deps, domain: string, userId: string): Promise<Outcome<DomainState>> {
  const row = await deps.store.getDomain(domain);
  if (!row || row.userId !== userId) return { ok: false, status: 404, message: "Unknown domain." };
  let response: Response;
  try {
    if (row.status !== "verified") await resend(env, deps, `/domains/${row.resendId}/verify`, { method: "POST" });
    response = await resend(env, deps, `/domains/${row.resendId}`);
  } catch {
    return { ok: false, status: 502, message: "Couldn't check the domain. Try again." };
  }
  const data = (await response.json().catch(() => ({}))) as ResendDomain;
  if (!response.ok) return { ok: false, status: 502, message: "Couldn't check the domain. Try again." };
  const status = data.status === "verified" ? "verified" : "pending";
  if (status !== row.status) await deps.store.putDomain({ ...row, status });
  return { ok: true, data: { domain, status, records: data.records ?? [] } };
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
    return answer(await ensureDomain(env, deps, userId, domain), origin);
  }
  const match = /^\/v1\/domains\/([^/]+)$/.exec(path);
  if (request.method === "GET" && match)
    return answer(await domainStatus(env, deps, decodeURIComponent(match[1]!).toLowerCase(), userId), origin);
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/** The send-as addresses on an account: added and removed on the website, read by the extension. */
async function addresses(
  request: Request,
  env: Env,
  deps: Deps,
  userId: string,
  path: string,
  origin: string | null,
): Promise<Response> {
  if (request.method === "POST" && path === "/v1/addresses") {
    const body = await readJson(request);
    const email = (typeof body?.email === "string" ? body.email : "").trim().toLowerCase();
    const name = (typeof body?.name === "string" ? body.name : "")
      .replace(/[\r\n<>"]/g, " ")
      .trim()
      .slice(0, 100);
    if (!EMAIL_RE.test(email) || email.length > 254)
      return reply({ ok: false, message: "Enter an address like you@yourbiz.com." }, 400, origin);
    const current = await deps.store.listAddresses(userId);
    const isNew = !current.some((a) => a.email === email);
    const allowed = await allowance(deps, userId);
    if (isNew && current.length >= allowed)
      return reply(
        {
          ok: false,
          message:
            allowed === MAX_UNPAID_ADDRESSES
              ? `You can set up ${MAX_UNPAID_ADDRESSES} addresses before activating. Activate these first, then add more.`
              : `Your plan covers ${plural(allowed)}. Change your plan to add another.`,
          stage: "billing",
        },
        402,
        origin,
      );
    const domain = await ensureDomain(env, deps, userId, email.slice(email.lastIndexOf("@") + 1));
    if (!domain.ok) return answer(domain, origin);
    await deps.store.putAddress({ userId, email, name, createdAt: deps.now });
    return reply({ ok: true, address: { email, name, status: domain.data.status }, domain: domain.data }, 200, origin);
  }
  const match = /^\/v1\/addresses\/([^/]+)$/.exec(path);
  if (request.method === "DELETE" && match) {
    const email = decodeURIComponent(match[1]!).toLowerCase();
    await deps.store.deleteAddress(userId, email);
    // Clean up an orphaned unverified domain so a typo doesn't permanently block another user.
    const domainName = email.slice(email.lastIndexOf("@") + 1);
    if (domainName) {
      const remaining = await deps.store.listAddresses(userId);
      const stillUsed = remaining.some((a) => a.email.slice(a.email.lastIndexOf("@") + 1) === domainName);
      if (!stillUsed) {
        const row = await deps.store.getDomain(domainName);
        if (row && row.userId === userId && row.status !== "verified") {
          await deps.store.deleteDomain(domainName);
          await resend(env, deps, `/domains/${row.resendId}`, { method: "DELETE" }).catch(() => undefined);
        }
      }
    }
    return reply({ ok: true }, 200, origin);
  }
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/**
 * Computes the one-time welcome credit (in cents) for a user's initial checkout.
 * Default ("first_month" or unset) covers the full first month so initial checkout is a $0 charge.
 * Can also be set to a fixed integer in cents (e.g. "500") or "0" to disable.
 */
export function availableCreditCents(
  env: Env,
  quantity: number,
  sub: { status: string } | null,
  credit: { appliedAt: number | null } | null,
): number {
  if (sub || credit?.appliedAt) return 0;
  const raw = (env.WELCOME_CREDIT_CENTS ?? "first_month").trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "none") return 0;
  const monthly = Math.max(1, quantity) * PRICE_PER_ADDRESS_CENTS;
  if (raw === "" || raw === "first_month") return monthly;
  const fixed = Number.parseInt(raw, 10);
  if (!Number.isFinite(fixed) || fixed <= 0) return 0;
  return quantity > 0 ? Math.min(fixed, monthly) : fixed;
}

async function markCreditApplied(deps: Deps, userId: string, customer: string | null, fallbackCents = 0) {
  const existing = await deps.store.getCredit(userId);
  if (existing?.appliedAt) return;
  await deps.store.putCredit({
    userId,
    amountCents: existing?.amountCents || fallbackCents,
    stripeCustomer: customer ?? existing?.stripeCustomer ?? null,
    stripeCoupon: existing?.stripeCoupon ?? null,
    appliedAt: deps.now,
    createdAt: existing?.createdAt ?? deps.now,
  });
}

async function stripePost<T>(env: Env, deps: Deps, path: string, form: URLSearchParams): Promise<T | null> {
  try {
    const response = await deps.fetch(`https://api.stripe.com${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form,
    });
    if (!response.ok) return null;
    return (await response.json().catch(() => null)) as T | null;
  } catch {
    return null;
  }
}

async function stripeGet<T>(env: Env, deps: Deps, path: string): Promise<T | null> {
  try {
    const response = await deps.fetch(`https://api.stripe.com${path}`, {
      headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    });
    if (!response.ok) return null;
    return (await response.json().catch(() => null)) as T | null;
  } catch {
    return null;
  }
}

async function billing(
  env: Env,
  deps: Deps,
  session: { sub: string; email: string },
  origin: string | null,
): Promise<Response> {
  // You pay for the addresses you set up: the quantity is the number on the account, not a number the page sends.
  const quantity = (await deps.store.listAddresses(session.sub)).length;
  if (quantity < 1) return reply({ ok: false, message: "Set up at least one address first." }, 400, origin);
  const existing = await deps.store.getSubscription(session.sub);
  if (existing && activeStatus(existing.status))
    return reply(
      { ok: false, message: "You already have a subscription. Use Manage billing to change it." },
      409,
      origin,
    );
  if (existing && (existing.status === "past_due" || existing.status === "unpaid"))
    return reply(
      {
        ok: false,
        message: "Your subscription has an unpaid invoice. Open Manage billing to update your payment method.",
        stage: "portal",
      },
      409,
      origin,
    );

  const credit = await deps.store.getCredit(session.sub);
  const creditCents = availableCreditCents(env, quantity, existing, credit);
  const monthlyCents = quantity * PRICE_PER_ADDRESS_CENTS;
  const dueTodayCents = Math.max(0, monthlyCents - creditCents);

  let couponId: string | null = null;
  if (creditCents > 0) {
    if (env.STRIPE_CREDIT_COUPON_ID) {
      couponId = env.STRIPE_CREDIT_COUPON_ID;
    } else if (credit && !credit.appliedAt && credit.stripeCoupon && credit.amountCents === creditCents) {
      couponId = credit.stripeCoupon;
    } else {
      const coupon = await stripePost<{ id?: string }>(
        env,
        deps,
        "/v1/coupons",
        new URLSearchParams({
          amount_off: String(creditCents),
          currency: "usd",
          duration: "once",
          max_redemptions: "1",
          name: "Welcome credit",
        }),
      );
      if (!coupon?.id)
        return reply({ ok: false, message: "Couldn't apply your welcome credit. Try again." }, 502, origin);
      couponId = coupon.id;
      await deps.store.putCredit({
        userId: session.sub,
        amountCents: creditCents,
        stripeCustomer: credit?.stripeCustomer ?? existing?.customer ?? null,
        stripeCoupon: couponId,
        appliedAt: null,
        createdAt: credit?.createdAt ?? deps.now,
      });
    }
  }

  const customerId = existing?.customer ?? credit?.stripeCustomer ?? null;
  const form = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": env.STRIPE_PRICE_ID,
    "line_items[0][quantity]": String(quantity),
    ...(customerId ? { customer: customerId } : { customer_email: session.email }),
    client_reference_id: session.sub,
    "subscription_data[metadata][user_id]": session.sub,
    // A $0 initial invoice (covered by welcome credit) activates immediately without charging a card today.
    payment_method_collection: "if_required",
    ...(couponId ? { "discounts[0][coupon]": couponId } : { allow_promotion_codes: "true" }),
    success_url: `${env.APP_URL}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.APP_URL}?checkout=cancel`,
  });
  const data = await stripePost<{ url?: string }>(env, deps, "/v1/checkout/sessions", form);
  if (!data?.url) return reply({ ok: false, message: "Couldn't start checkout. Try again." }, 502, origin);
  return reply({ ok: true, url: data.url, creditCents, dueTodayCents }, 200, origin);
}

interface StripeCheckoutSession {
  status?: string;
  client_reference_id?: string | null;
  customer?: string | null;
  subscription?: StripeSubscription | string | null;
}

/** Confirms a completed Stripe Checkout session immediately on return, without waiting on the webhook. */
async function confirmCheckout(
  request: Request,
  env: Env,
  deps: Deps,
  session: { sub: string; email: string },
  origin: string | null,
): Promise<Response> {
  const body = await readJson(request);
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
  if (!CHECKOUT_SESSION_RE.test(sessionId))
    return reply({ ok: false, message: "Invalid checkout session." }, 400, origin);
  const cs = await stripeGet<StripeCheckoutSession>(
    env,
    deps,
    `/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`,
  );
  if (!cs) return reply({ ok: false, message: "Couldn't verify your checkout yet. Try again." }, 502, origin);
  if (cs.client_reference_id !== session.sub) return reply({ ok: false, message: "Forbidden" }, 403, origin);
  const sub = cs.subscription && typeof cs.subscription === "object" ? cs.subscription : null;
  if (cs.status !== "complete" || !sub)
    return reply({ ok: false, message: "Checkout isn't complete yet." }, 409, origin);
  const quantity = sub.items?.data?.reduce((sum, item) => sum + (item.quantity ?? 0), 0) ?? 0;
  const customer = typeof sub.customer === "string" ? sub.customer : (cs.customer ?? null);
  await deps.store.putSubscription({
    userId: session.sub,
    customer,
    subscription: sub.id,
    quantity,
    status: sub.status,
  });
  if (activeStatus(sub.status))
    await markCreditApplied(deps, session.sub, customer, quantity * PRICE_PER_ADDRESS_CENTS);
  return reply({ ok: true, status: sub.status, quantity }, 200, origin);
}

/** Stripe's customer portal: change the number of addresses, update the card, cancel. */
async function portal(env: Env, deps: Deps, userId: string, origin: string | null) {
  const sub = await deps.store.getSubscription(userId);
  if (!sub?.customer) return reply({ ok: false, message: "No subscription yet." }, 404, origin);
  const data = await stripePost<{ url?: string }>(
    env,
    deps,
    "/v1/billing_portal/sessions",
    new URLSearchParams({
      customer: sub.customer,
      return_url: env.APP_URL,
      ...(env.STRIPE_PORTAL_CONFIG_ID ? { configuration: env.STRIPE_PORTAL_CONFIG_ID } : {}),
    }),
  );
  if (!data?.url) return reply({ ok: false, message: "Couldn't open billing. Try again." }, 502, origin);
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
  const status = event.type === "customer.subscription.deleted" ? "canceled" : sub.status;
  await deps.store.putSubscription({
    userId,
    customer: sub.customer,
    subscription: sub.id,
    quantity,
    status,
  });
  if (activeStatus(status)) await markCreditApplied(deps, userId, sub.customer, quantity * PRICE_PER_ADDRESS_CENTS);
  return reply({ received: true });
}

/** Never lets an exception escape without CORS headers (the browser would report it as a network error). No details, no logging. */
export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    return await route(request, env, deps);
  } catch {
    return reply(
      { ok: false, message: "Something went wrong on our side. Try again." },
      500,
      allowedOrigin(request.headers.get("origin"), env),
    );
  }
}

async function route(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  const origin = allowedOrigin(request.headers.get("origin"), env);

  if (request.method === "OPTIONS") {
    const headers = new Headers();
    if (origin) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-allow-headers", "authorization, content-type");
      headers.set("access-control-allow-methods", "GET, POST, DELETE");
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
    const [list, sub, configured, credit] = await Promise.all([
      deps.store.listDomains(session.sub),
      deps.store.getSubscription(session.sub),
      deps.store.listAddresses(session.sub),
      deps.store.getCredit(session.sub),
    ]);
    const verified = new Set(list.filter((d) => d.status === "verified").map((d) => d.domain));
    const creditCents = availableCreditCents(env, configured.length, sub, credit);
    const monthlyCents = configured.length * PRICE_PER_ADDRESS_CENTS;
    const dueTodayCents = configured.length > 0 ? Math.max(0, monthlyCents - creditCents) : 0;
    return reply(
      {
        ok: true,
        email: session.email,
        domains: list.map((d) => ({ domain: d.domain, status: d.status })),
        addresses: configured.map((a) => ({
          email: a.email,
          name: a.name,
          status: verified.has(a.email.slice(a.email.lastIndexOf("@") + 1)) ? "verified" : "pending",
        })),
        billing: {
          enforced: billingEnforced(env),
          status: sub?.status ?? "none",
          quantity: sub?.quantity ?? 0,
          addresses: configured.length,
          pricePerAddressCents: PRICE_PER_ADDRESS_CENTS,
          creditCents,
          creditApplied: !!credit?.appliedAt,
          dueTodayCents,
        },
      },
      200,
      origin,
    );
  }
  if (url.pathname.startsWith("/v1/domains")) return domains(request, env, deps, session.sub, url.pathname, origin);
  if (url.pathname.startsWith("/v1/addresses")) return addresses(request, env, deps, session.sub, url.pathname, origin);
  if (request.method !== "POST") return reply({ ok: false, message: "Method not allowed" }, 405, origin);
  if (url.pathname === "/v1/billing/checkout") return billing(env, deps, session, origin);
  if (url.pathname === "/v1/billing/confirm") return confirmCheckout(request, env, deps, session, origin);
  if (url.pathname === "/v1/billing/portal") return portal(env, deps, session.sub, origin);
  if (url.pathname === "/v1/send") {
    const body = await readJson(request);
    if (!body) return reply({ ok: false, message: "Invalid or too large request." }, 400, origin);
    return send(env, deps, session.sub, body, origin);
  }
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/**
 * Real dependencies. `fetch` must be called unbound-safe: the Workers runtime throws "Illegal invocation" when the
 * global is invoked as a method of another object (`deps.fetch(...)`), so it's wrapped, not passed bare.
 */
export function productionDeps(env: Env, now = Date.now()): Deps {
  return { store: new D1Store(env.DB), fetch: (input, init) => fetch(input, init), now };
}
