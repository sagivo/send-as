/**
 * Send As hosted relay: the optional default, $10 per send-as address per month.
 *
 * Sign in with Google (identity only), verify your domain, send through our upstream
 * provider. Stores accounts, domains and subscription state; never message content
 * (nothing is logged or persisted from a send). Not used by the custom relay or by
 * the API-key providers, which stay fully user-owned.
 */
import {
  applyUrl,
  DEFAULT_KEY_LABEL,
  discover,
  signedQuery,
  templateValues,
  type ProviderRecord,
} from "./domain-connect";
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
  /** Stripe Customer Portal configuration (bpc_…) for the Send As relay: invoices, card, cancel, no quantity changes (scripts/stripe-setup.ts creates it). */
  STRIPE_PORTAL_CONFIG_ID?: string;
  /** Optional pre-created Stripe coupon ID for the welcome credit (only used when WELCOME_CREDIT_CENTS enables one); if unset, a single-use coupon is created per user. */
  STRIPE_CREDIT_COUPON_ID?: string;
  /** Welcome credit policy: unset or "0" (default: no credit), "first_month" ($0 first checkout), or an integer in cents (e.g. "500"). */
  WELCOME_CREDIT_CENTS?: string;
  GOOGLE_CLIENT_ID: string;
  BILLING_ENFORCED: string;
  /** PKCS#8 PEM key that signs one-click DNS links (Domain Connect). Unset = the feature is off and the site shows records to copy. */
  DOMAIN_CONNECT_PRIVATE_KEY?: string;
  /** DNS label of its public key (TXT at <label>.getsendas.com); default _dcpubkeyv1. */
  DOMAIN_CONNECT_KEY?: string;
  /** Optional: an address that gets an email each time a new account registers (the operator's own inbox). Unset = no notification. */
  NEW_USER_NOTIFY_TO?: string;
  /** Sender of that notification; must be on a domain verified with the upstream provider. Default "Send As <noreply@getsendas.com>". */
  NEW_USER_NOTIFY_FROM?: string;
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
export const PRICE_PER_ADDRESS_CENTS = 1000;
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

/** Tells the operator a new account registered. Best effort: a failure never blocks the sign-in. */
async function notifyNewUser(env: Env, deps: Deps, email: string): Promise<void> {
  const to = env.NEW_USER_NOTIFY_TO?.trim();
  if (!to) return;
  const text = `A new user registered on Send As: ${email}`;
  await resend(env, deps, "/emails", {
    method: "POST",
    body: JSON.stringify({
      from: env.NEW_USER_NOTIFY_FROM?.trim() || "Send As <noreply@getsendas.com>",
      to: [to],
      subject: "New Send As user",
      text,
    }),
  }).catch(() => undefined);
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
  const created = await deps.store.upsertUser(identity.sub, identity.email, deps.now);
  if (created) await notifyNewUser(env, deps, identity.email);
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
 * The account's addresses (not the archived ones). An address removed on a paid plan keeps working until the end of the
 * period already paid for (`removeAt`); once that has passed it is archived here, so every read sees the same list.
 */
async function liveAddresses(env: Env, deps: Deps, userId: string) {
  const all = await deps.store.listAddresses(userId);
  const expired = all.filter((a) => a.archivedAt == null && a.removeAt != null && a.removeAt <= deps.now);
  for (const a of expired) await archiveAddress(env, deps, userId, a.email, a.removeAt!);
  return all.filter((a) => a.archivedAt == null && !expired.includes(a));
}

/** The addresses the plan pays for: not the ones leaving at the next renewal. */
const billable = <T extends { removeAt?: number | null }>(list: T[]) => list.filter((a) => a.removeAt == null);

/** Releases the address's domain if nothing live uses it and it never verified (so a typo doesn't block another account). */
async function releaseDomain(env: Env, deps: Deps, userId: string, email: string) {
  const domainName = email.slice(email.lastIndexOf("@") + 1);
  if (!domainName) return;
  const remaining = (await deps.store.listAddresses(userId)).filter((a) => a.archivedAt == null);
  if (remaining.some((a) => a.email.slice(a.email.lastIndexOf("@") + 1) === domainName)) return;
  const row = await deps.store.getDomain(domainName);
  if (row && row.userId === userId && row.status !== "verified") {
    await deps.store.deleteDomain(domainName);
    await resend(env, deps, `/domains/${row.resendId}`, { method: "DELETE" }).catch(() => undefined);
  }
}

/** Deletes an address outright (it was never paid for), and releases its domain if nothing else uses it. */
async function dropAddress(env: Env, deps: Deps, userId: string, email: string) {
  await deps.store.deleteAddress(userId, email);
  await releaseDomain(env, deps, userId, email);
}

/** Moves an address to the archive: it stops sending and counting, but the account keeps seeing it. */
async function archiveAddress(env: Env, deps: Deps, userId: string, email: string, at = deps.now) {
  await deps.store.archiveAddress(userId, email, at);
  await releaseDomain(env, deps, userId, email);
}

/**
 * Website flow: sign in → choose addresses → pay → set up DNS → install the extension. Addresses are chosen before
 * paying (up to MAX_UNPAID_ADDRESSES); once subscribed, the plan's quantity is the limit.
 */
async function allowance(deps: Deps, userId: string): Promise<number> {
  return (await activeSubscription(deps, userId))?.quantity ?? MAX_UNPAID_ADDRESSES;
}

/**
 * Domains are registered with the provider only once the account's payment has cleared (when billing is enforced),
 * so unpaid sign-ups never create provider domains.
 */
async function mayRegisterDomains(env: Env, deps: Deps, userId: string): Promise<boolean> {
  return !billingEnforced(env) || !!(await activeSubscription(deps, userId));
}

const ACTIVATE_FIRST = "Activate your plan first. DNS setup starts once your payment has gone through.";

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
      message: "The Send As relay needs a subscription ($10 per address per month). Subscribe at getsendas.com/app.",
    };
  const used = billable(await liveAddresses(env, deps, userId)).length;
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
  if (!(await liveAddresses(env, deps, userId)).some((a) => a.email === email))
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

/** Checks a domain can be used by this account, without registering anything with the provider. */
async function usableDomain(deps: Deps, userId: string, domain: string): Promise<Outcome<{ registered: boolean }>> {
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
  return { ok: true, data: { registered: !!existing } };
}

/** Registers the domain with the provider on first use; afterwards reports its state. Callers check payment first. */
async function ensureDomain(env: Env, deps: Deps, userId: string, domain: string): Promise<Outcome<DomainState>> {
  const usable = await usableDomain(deps, userId, domain);
  if (!usable.ok) return usable;
  if (usable.data.registered) return domainStatus(env, deps, domain, userId);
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

/**
 * One-click DNS: if the zone's DNS host supports Domain Connect and the domain's records fit our template, returns the
 * signed link where the user approves them. Any other case is a plain 404 and the site falls back to copying records.
 */
async function domainConnect(
  request: Request,
  env: Env,
  deps: Deps,
  userId: string,
  domain: string,
  origin: string | null,
): Promise<Response> {
  const none = () => reply({ ok: false, message: "One-click setup isn't available for this domain." }, 404, origin);
  if (!env.DOMAIN_CONNECT_PRIVATE_KEY) return none();
  const body = await readJson(request);
  const zone = (typeof body?.zone === "string" ? body.zone : "").trim().toLowerCase();
  if (!DOMAIN_RE.test(zone) || !(domain === zone || domain.endsWith(`.${zone}`))) return none();
  const state = await domainStatus(env, deps, domain, userId);
  if (!state.ok) return reply({ ok: false, message: state.message }, state.status, origin);
  const host = domain === zone ? "" : domain.slice(0, -(zone.length + 1));
  if (state.data.status === "verified") return none();
  const records = state.data.records as ProviderRecord[];
  // Only clients that show a separate manual step can use v1 alongside Resend Forge.
  const manualCname =
    body?.supportsManualCname === true && records.length === 4
      ? records.find(
          (r) =>
            r.type === "CNAME" &&
            r.name === (host ? `rsend.${host}` : "rsend") &&
            r.value?.toLowerCase().replace(/\.$/, "") === "send.forge.rmta.net",
        )
      : undefined;
  const values = templateValues(
    records.filter((r) => r !== manualCname),
    host,
  );
  if (!values) return none();
  const found = await discover(zone, deps.fetch);
  if (!found || (manualCname && found.syncUrl !== "https://dash.cloudflare.com/domainconnect")) return none();
  const query = await signedQuery(
    env.DOMAIN_CONNECT_PRIVATE_KEY,
    env.DOMAIN_CONNECT_KEY || DEFAULT_KEY_LABEL,
    zone,
    host,
    values,
  );
  if (!query) return none();
  return reply(
    { ok: true, provider: found.provider, url: applyUrl(found.syncUrl, query), manualCname: manualCname?.name },
    200,
    origin,
  );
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
    if (!(await mayRegisterDomains(env, deps, userId)))
      return reply({ ok: false, message: ACTIVATE_FIRST, stage: "billing" }, 402, origin);
    return answer(await ensureDomain(env, deps, userId, domain), origin);
  }
  const connect = /^\/v1\/domains\/([^/]+)\/connect$/.exec(path);
  if (request.method === "POST" && connect)
    return domainConnect(request, env, deps, userId, decodeURIComponent(connect[1]!).toLowerCase(), origin);
  const match = /^\/v1\/domains\/([^/]+)$/.exec(path);
  if (request.method === "GET" && match)
    return answer(await domainStatus(env, deps, decodeURIComponent(match[1]!).toLowerCase(), userId), origin);
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/** Validates an address and display name from a request body. */
function parseAddress(body: Json | null): { email: string; name: string } | null {
  const email = (typeof body?.email === "string" ? body.email : "").trim().toLowerCase();
  const name = (typeof body?.name === "string" ? body.name : "")
    .replace(/[\r\n<>"]/g, " ")
    .trim()
    .slice(0, 100);
  return EMAIL_RE.test(email) && email.length <= 254 ? { email, name } : null;
}

const BAD_ADDRESS = "Enter an address like you@yourbiz.com.";

interface StripePaymentMethod {
  card?: { brand?: string; last4?: string };
}

interface StripeSubscriptionDetail {
  status?: string;
  /** Before Stripe API 2025-03-31 the period is on the subscription; since then it's on each item. */
  current_period_end?: number;
  cancel_at_period_end?: boolean;
  cancel_at?: number | null;
  items?: { data?: { id?: string; quantity?: number; current_period_end?: number }[] };
  default_payment_method?: StripePaymentMethod | string | null;
  customer?: { invoice_settings?: { default_payment_method?: StripePaymentMethod | string | null } } | string | null;
}

/** The account's subscription as Stripe has it now; `withCard` also expands the payment method. Null if Stripe can't say. */
const subscriptionDetail = (env: Env, deps: Deps, subscription: string | null, withCard = false) =>
  subscription
    ? stripeGet<StripeSubscriptionDetail>(
        env,
        deps,
        `/v1/subscriptions/${encodeURIComponent(subscription)}${
          withCard ? "?expand[]=default_payment_method&expand[]=customer.invoice_settings.default_payment_method" : ""
        }`,
      )
    : Promise.resolve(null);

/** When the current billing period ends (and the next invoice is made), in ms. */
const periodEnd = (detail: StripeSubscriptionDetail | null): number | null => {
  const seconds = detail?.items?.data?.[0]?.current_period_end ?? detail?.current_period_end;
  return typeof seconds === "number" && seconds > 0 ? seconds * 1000 : null;
};

/** Sets the quantity on the account's (single-item) subscription. `proration` decides whether the change is charged now or just lowers future invoices. */
async function setQuantity(
  env: Env,
  deps: Deps,
  sub: { subscription: string | null },
  quantity: number,
  proration: "none" | "always_invoice",
  itemId?: string,
): Promise<boolean> {
  const item = itemId ?? (await subscriptionDetail(env, deps, sub.subscription))?.items?.data?.[0]?.id;
  if (!item || !sub.subscription) return false;
  const updated = await stripePost<{ id?: string }>(
    env,
    deps,
    `/v1/subscriptions/${encodeURIComponent(sub.subscription)}`,
    new URLSearchParams({
      "items[0][id]": item,
      "items[0][quantity]": String(quantity),
      proration_behavior: proration,
      // A card that can't be charged fails the change instead of leaving an unpaid invoice behind.
      ...(proration === "always_invoice" ? { payment_behavior: "error_if_incomplete" } : {}),
    }),
  );
  return !!updated?.id;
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
    const parsed = parseAddress(await readJson(request));
    if (!parsed) return reply({ ok: false, message: BAD_ADDRESS }, 400, origin);
    const { email, name } = parsed;
    const current = await liveAddresses(env, deps, userId);
    const isNew = !current.some((a) => a.email === email);
    const allowed = await allowance(deps, userId);
    if (isNew && billable(current).length >= allowed)
      return reply(
        {
          ok: false,
          message:
            allowed === MAX_UNPAID_ADDRESSES
              ? `You can set up ${MAX_UNPAID_ADDRESSES} addresses before activating. Activate these first, then add more.`
              : `Your plan covers ${plural(allowed)}. Buy another address at getsendas.com/app.`,
          stage: "billing",
        },
        402,
        origin,
      );
    const domainName = email.slice(email.lastIndexOf("@") + 1);
    // Before payment the address is only saved (the domain is checked, not registered); DNS setup comes after paying.
    if (!(await mayRegisterDomains(env, deps, userId))) {
      const usable = await usableDomain(deps, userId, domainName);
      if (!usable.ok) return answer(usable, origin);
      await deps.store.putAddress({ userId, email, name, createdAt: deps.now });
      const row = usable.data.registered ? await deps.store.getDomain(domainName) : null;
      const status = row?.status === "verified" ? "verified" : "pending";
      return reply({ ok: true, address: { email, name, status }, domain: null }, 200, origin);
    }
    const domain = await ensureDomain(env, deps, userId, domainName);
    if (!domain.ok) return answer(domain, origin);
    await deps.store.putAddress({ userId, email, name, createdAt: deps.now });
    return reply({ ok: true, address: { email, name, status: domain.data.status }, domain: domain.data }, 200, origin);
  }
  const restore = /^\/v1\/addresses\/([^/]+)\/restore$/.exec(path);
  if (request.method === "POST" && restore) {
    const email = decodeURIComponent(restore[1]!).toLowerCase();
    const current = await liveAddresses(env, deps, userId);
    const target = current.find((a) => a.email === email);
    if (!target)
      return reply({ ok: false, message: "That address has already been removed. Add it again." }, 404, origin);
    if (target.removeAt == null) return reply({ ok: true }, 200, origin);
    const stored = await deps.store.getSubscription(userId);
    if (stored && (stored.status === "past_due" || stored.status === "unpaid"))
      return reply(
        {
          ok: false,
          message: "Your subscription has an unpaid invoice. Update your payment method first.",
          stage: "portal",
        },
        409,
        origin,
      );
    const sub = await activeSubscription(deps, userId);
    const quantity = billable(current).length + 1;
    if (sub && sub.quantity < quantity) {
      // This period is already paid for, so keeping it charges nothing now; the next invoice includes it again.
      if (!(await setQuantity(env, deps, sub, quantity, "none")))
        return reply({ ok: false, message: "Couldn't update your plan. Try again." }, 502, origin);
      await deps.store.putSubscription({ ...sub, quantity });
    }
    await deps.store.setAddressRemoval(userId, email, null);
    return reply({ ok: true }, 200, origin);
  }
  const match = /^\/v1\/addresses\/([^/]+)$/.exec(path);
  if (request.method === "DELETE" && match) {
    const email = decodeURIComponent(match[1]!).toLowerCase();
    const current = await liveAddresses(env, deps, userId);
    const target = current.find((a) => a.email === email);
    const sub = await activeSubscription(deps, userId);
    if (sub && target) {
      if (target.removeAt != null) return reply({ ok: true, removeAt: target.removeAt }, 200, origin);
      const staying = billable(current);
      if (staying.length <= 1)
        return reply(
          {
            ok: false,
            message: "This is your last address. To stop paying, cancel your plan with Manage billing instead.",
            stage: "billing",
          },
          409,
          origin,
        );
      // Removing never refunds or credits: the address keeps working until the end of the period already paid for,
      // and the next invoice covers one address fewer.
      const detail = await subscriptionDetail(env, deps, sub.subscription);
      const removeAt = periodEnd(detail);
      const item = detail?.items?.data?.[0]?.id;
      if (!removeAt || !item)
        return reply({ ok: false, message: "Couldn't update your plan. Try again." }, 502, origin);
      const remaining = staying.length - 1;
      if (sub.quantity > remaining) {
        if (!(await setQuantity(env, deps, sub, remaining, "none", item)))
          return reply({ ok: false, message: "Couldn't update your plan. Try again." }, 502, origin);
        await deps.store.putSubscription({ ...sub, quantity: remaining });
      }
      await deps.store.setAddressRemoval(userId, email, removeAt);
      return reply({ ok: true, removeAt }, 200, origin);
    }
    // Not on a paid plan: it stops now. With no subscription at all (still choosing addresses) nothing was ever
    // paid for, so it is simply deleted; an account that has had a plan keeps it in the archive.
    if (!target) return reply({ ok: true, removeAt: null }, 200, origin);
    if (await deps.store.getSubscription(userId)) await archiveAddress(env, deps, userId, email);
    else await dropAddress(env, deps, userId, email);
    return reply({ ok: true, removeAt: null }, 200, origin);
  }
  return reply({ ok: false, message: "Not found" }, 404, origin);
}

/**
 * Computes the one-time welcome credit (in cents) for a user's initial checkout.
 * Off by default (unset, "", "0"): there is no free plan or credit unless an admin opts in.
 * "first_month" covers the full first month ($0 first checkout); an integer is a fixed credit in cents.
 * One-off credits for individual customers are given in the Stripe dashboard (promotion codes or customer balance).
 */
export function availableCreditCents(
  env: Env,
  quantity: number,
  sub: { status: string } | null,
  credit: { appliedAt: number | null } | null,
): number {
  if (sub || credit?.appliedAt) return 0;
  const raw = (env.WELCOME_CREDIT_CENTS ?? "").trim().toLowerCase();
  if (raw === "" || raw === "0" || raw === "false" || raw === "none") return 0;
  const monthly = Math.max(1, quantity) * PRICE_PER_ADDRESS_CENTS;
  if (raw === "first_month") return monthly;
  const fixed = Number.parseInt(raw, 10);
  if (!Number.isFinite(fixed) || fixed <= 0) return 0;
  return quantity > 0 ? Math.min(fixed, monthly) : fixed;
}

/** Marks a pending welcome credit as used. Accounts that were never offered a credit have no row and stay that way. */
async function markCreditApplied(deps: Deps, userId: string, customer: string | null) {
  const existing = await deps.store.getCredit(userId);
  if (!existing || existing.appliedAt) return;
  await deps.store.putCredit({
    ...existing,
    stripeCustomer: customer ?? existing.stripeCustomer,
    appliedAt: deps.now,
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
  const quantity = billable(await liveAddresses(env, deps, session.sub)).length;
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
    }
    // The pending row is what marks the credit as used once the subscription is active.
    await deps.store.putCredit({
      userId: session.sub,
      amountCents: creditCents,
      stripeCustomer: credit?.stripeCustomer ?? existing?.customer ?? null,
      stripeCoupon: couponId,
      appliedAt: null,
      createdAt: credit?.createdAt ?? deps.now,
    });
  }

  const customerId = existing?.customer ?? credit?.stripeCustomer ?? null;
  const form = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": env.STRIPE_PRICE_ID,
    "line_items[0][quantity]": String(quantity),
    ...(customerId ? { customer: customerId } : { customer_email: session.email }),
    client_reference_id: session.sub,
    "subscription_data[metadata][user_id]": session.sub,
    // A $0 initial invoice (e.g. covered by a credit or promotion code) activates without asking for a card.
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
  if (activeStatus(sub.status)) await markCreditApplied(deps, session.sub, customer);
  return reply({ ok: true, status: sub.status, quantity }, 200, origin);
}

interface StripeInvoicePreview {
  lines?: {
    data?: {
      amount?: number;
      proration?: boolean;
      parent?: { subscription_item_details?: { proration?: boolean } | null } | null;
    }[];
  };
}

/** Where a subscribed account buys one more address: what it costs now (preview), and the purchase itself. */
async function addressPurchase(
  request: Request,
  env: Env,
  deps: Deps,
  userId: string,
  mode: "preview" | "buy",
  origin: string | null,
): Promise<Response> {
  const sub = await deps.store.getSubscription(userId);
  if (sub && (sub.status === "past_due" || sub.status === "unpaid"))
    return reply(
      {
        ok: false,
        message: "Your subscription has an unpaid invoice. Update your payment method first.",
        stage: "portal",
      },
      409,
      origin,
    );
  if (!sub || !activeStatus(sub.status))
    return reply({ ok: false, message: "Activate your plan first.", stage: "billing" }, 402, origin);
  const current = await liveAddresses(env, deps, userId);
  const staying = billable(current).length;
  if (sub.quantity > staying)
    return reply({ ok: false, message: "Your plan already has room for another address." }, 409, origin);
  const quantity = staying + 1;
  const monthlyCents = quantity * PRICE_PER_ADDRESS_CENTS;

  if (mode === "preview") {
    // What you'd be charged right now: the prorated part of this billing period for the extra address.
    const item = (await subscriptionDetail(env, deps, sub.subscription))?.items?.data?.[0]?.id;
    const invoice =
      item && sub.customer && sub.subscription
        ? await stripePost<StripeInvoicePreview>(
            env,
            deps,
            "/v1/invoices/create_preview",
            new URLSearchParams({
              customer: sub.customer,
              subscription: sub.subscription,
              "subscription_details[items][0][id]": item,
              "subscription_details[items][0][quantity]": String(quantity),
              "subscription_details[proration_behavior]": "always_invoice",
            }),
          )
        : null;
    const lines = invoice?.lines?.data ?? [];
    const prorations = lines.filter((l) => l.proration === true || l.parent?.subscription_item_details?.proration);
    const dueTodayCents = prorations.length
      ? Math.max(
          0,
          prorations.reduce((sum, l) => sum + (l.amount ?? 0), 0),
        )
      : null;
    return reply({ ok: true, quantity, monthlyCents, dueTodayCents }, 200, origin);
  }

  const parsed = parseAddress(await readJson(request));
  if (!parsed) return reply({ ok: false, message: BAD_ADDRESS }, 400, origin);
  const { email, name } = parsed;
  const existing = current.find((a) => a.email === email);
  if (existing)
    return reply(
      {
        ok: false,
        message:
          existing.removeAt != null
            ? "That address is leaving at your next renewal. Choose Keep on it instead of buying it again."
            : "That address is already on your account.",
      },
      409,
      origin,
    );
  const domainName = email.slice(email.lastIndexOf("@") + 1);
  const usable = await usableDomain(deps, userId, domainName);
  if (!usable.ok) return answer(usable, origin);
  if (!(await setQuantity(env, deps, sub, quantity, "always_invoice")))
    return reply(
      {
        ok: false,
        message:
          "We couldn't charge your card for this address, so nothing was added. Update your payment method with Manage billing and try again.",
        stage: "portal",
      },
      402,
      origin,
    );
  await deps.store.putSubscription({ ...sub, quantity });
  await deps.store.putAddress({ userId, email, name, createdAt: deps.now });
  // Paid for: the address stays even if the provider is briefly unavailable; the DNS step retries the registration.
  const domain = await ensureDomain(env, deps, userId, domainName);
  return reply(
    {
      ok: true,
      address: { email, name, status: domain.ok ? domain.data.status : "pending" },
      domain: domain.ok ? domain.data : null,
      quantity,
    },
    200,
    origin,
  );
}

/**
 * Stripe's customer portal: invoices, the card, cancelling. The number of addresses is changed only on the website
 * (buying or removing an address), so the portal configuration doesn't offer quantity changes.
 */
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

/**
 * What the dashboard shows about billing: renewal date, a pending cancellation, the card on file. Read live from
 * Stripe each time and never stored; fields are null when Stripe can't say right now.
 */
async function billingSummary(env: Env, deps: Deps, userId: string, origin: string | null) {
  const sub = await deps.store.getSubscription(userId);
  if (!sub?.subscription) return reply({ ok: false, message: "No subscription yet." }, 404, origin);
  const detail = await subscriptionDetail(env, deps, sub.subscription, true);
  const customer = detail && typeof detail.customer === "object" ? detail.customer : null;
  const method = [detail?.default_payment_method, customer?.invoice_settings?.default_payment_method].find(
    (m): m is StripePaymentMethod => !!m && typeof m === "object",
  );
  const card = method?.card?.last4 ? { brand: method.card.brand ?? "card", last4: method.card.last4 } : null;
  const end = periodEnd(detail);
  const cancelAt = detail?.cancel_at ? detail.cancel_at * 1000 : detail?.cancel_at_period_end ? end : null;
  return reply(
    {
      ok: true,
      status: sub.status,
      quantity: sub.quantity,
      monthlyCents: sub.quantity * PRICE_PER_ADDRESS_CENTS,
      renewsAt: cancelAt ? null : end,
      cancelAt,
      card,
    },
    200,
    origin,
  );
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
  if (activeStatus(status)) await markCreditApplied(deps, userId, sub.customer);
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
      liveAddresses(env, deps, session.sub),
      deps.store.getCredit(session.sub),
    ]);
    // After liveAddresses, so addresses that just expired are in the archive.
    const archived = (await deps.store.listAddresses(session.sub))
      .filter((a) => a.archivedAt != null)
      .sort((a, b) => b.archivedAt! - a.archivedAt!);
    const paying = billable(configured).length;
    const verified = new Set(list.filter((d) => d.status === "verified").map((d) => d.domain));
    const creditCents = availableCreditCents(env, paying, sub, credit);
    const monthlyCents = paying * PRICE_PER_ADDRESS_CENTS;
    const dueTodayCents = paying > 0 ? Math.max(0, monthlyCents - creditCents) : 0;
    return reply(
      {
        ok: true,
        email: session.email,
        domains: list.map((d) => ({ domain: d.domain, status: d.status })),
        addresses: configured.map((a) => ({
          email: a.email,
          name: a.name,
          status: verified.has(a.email.slice(a.email.lastIndexOf("@") + 1)) ? "verified" : "pending",
          removeAt: a.removeAt ?? null,
        })),
        archived: archived.map((a) => ({ email: a.email, name: a.name, archivedAt: a.archivedAt })),
        billing: {
          enforced: billingEnforced(env),
          status: sub?.status ?? "none",
          quantity: sub?.quantity ?? 0,
          addresses: paying,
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
  if (url.pathname === "/v1/billing/summary" && request.method === "GET")
    return billingSummary(env, deps, session.sub, origin);
  if (request.method !== "POST") return reply({ ok: false, message: "Method not allowed" }, 405, origin);
  if (url.pathname === "/v1/billing/checkout") return billing(env, deps, session, origin);
  if (url.pathname === "/v1/billing/confirm") return confirmCheckout(request, env, deps, session, origin);
  if (url.pathname === "/v1/billing/portal") return portal(env, deps, session.sub, origin);
  if (url.pathname === "/v1/billing/address-preview")
    return addressPurchase(request, env, deps, session.sub, "preview", origin);
  if (url.pathname === "/v1/billing/address") return addressPurchase(request, env, deps, session.sub, "buy", origin);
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
