/**
 * Send As relay.
 *
 * A stateless Worker that you deploy to YOUR OWN Cloudflare account. The browser
 * extension sends it a finished RFC 5322 message; the relay opens an SMTP
 * connection to your provider (cloudflare:sockets), sends it, and forgets it.
 *
 * - No database, no KV/R2, no logs (observability is off, nothing is console.log'd).
 * - SMTP credentials are Worker secrets in your account.
 * - Every call needs `Authorization: Bearer <RELAY_SECRET>`.
 * - No cookies and no CORS for web pages, so other sites can't use it from a browser.
 */
import { imapAppendSent, imapCheck } from "./imap";
import { MailError } from "./net";
import { smtpSession, type SmtpConfig } from "./smtp";

const MAX_BODY_BYTES = 30 * 1024 * 1024;
const MAX_RECIPIENTS = 100;
const EMAIL_RE = /^[\x21-\x7e]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const VERSION = "0.1.0";
const ALLOWED_PORTS = [465, 587, 2465, 2525];
/** IMAP server for the Sent copy: Gmail unless IMAP_HOST says otherwise (used to test against another server). */
const imapHost = (env: Env) => env.IMAP_HOST?.trim() || "imap.gmail.com";

type Json = Record<string, unknown>;

function reply(body: Json, status = 200, origin?: string | null): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  // Only browser extensions may read responses cross-origin (never web pages).
  if (origin && /^(chrome|moz)-extension:\/\//.test(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Constant-time comparison of two secrets (compares their SHA-256 digests). */
export async function secretsMatch(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Address in the first From header of a raw message (null if none). */
export function fromAddress(raw: string): string | null {
  const end = raw.search(/\r?\n\r?\n/);
  const head = (end === -1 ? raw : raw.slice(0, end)).replace(/\r?\n[ \t]+/g, " ");
  const line = /^From:\s*(.*)$/im.exec(head)?.[1];
  if (!line) return null;
  const angle = /<([^<>]+)>\s*$/.exec(line)?.[1];
  return (angle ?? line).trim().toLowerCase() || null;
}

function allowedFrom(env: Env): string[] {
  const list = (env.ALLOWED_FROM || env.SMTP_USER || "")
    .split(",")
    .map((address) => address.trim().toLowerCase())
    .filter((address) => EMAIL_RE.test(address));
  return list;
}

function smtpConfig(env: Env, from: string): SmtpConfig {
  const port = Number(env.SMTP_PORT || 465);
  if (!ALLOWED_PORTS.includes(port)) {
    throw new MailError(
      "connect",
      "SMTP_PORT must be 465 (SSL/TLS) or 587, 2465 or 2525 (STARTTLS). Port 25 isn't supported on Cloudflare Workers.",
    );
  }
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new MailError(
      "connect",
      "The relay's SMTP settings are incomplete. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS.",
    );
  }
  return {
    host: env.SMTP_HOST.trim(),
    port,
    security: env.SMTP_SECURITY === "starttls" ? "starttls" : "tls",
    username: env.SMTP_USER,
    password: env.SMTP_PASS,
    clientName: from.slice(from.lastIndexOf("@") + 1),
  };
}

function failure(error: unknown, origin: string | null): Response {
  if (error instanceof MailError) {
    return reply({ ok: false, stage: error.stage, message: error.message, retryable: !error.permanent }, 502, origin);
  }
  // Deliberately not logged: error text could contain message data.
  return reply({ ok: false, message: "The relay hit an unexpected error.", retryable: true }, 500, origin);
}

async function readJson(request: Request): Promise<Json | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? (value as Json) : null;
  } catch {
    return null;
  }
}

export async function handle(request: Request, env: Env): Promise<Response> {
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

  // Public, information-free health check (confirms the deploy worked).
  if (url.pathname === "/" && request.method === "GET") {
    return reply({ name: "send-as-relay", version: VERSION, ok: true }, 200, origin);
  }
  if (!url.pathname.startsWith("/v1/")) return reply({ ok: false, message: "Not found" }, 404, origin);

  if (!env.RELAY_SECRET || env.RELAY_SECRET.length < 24) {
    return reply({ ok: false, message: "RELAY_SECRET isn't set (it needs at least 24 characters)." }, 500, origin);
  }
  const token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!(await secretsMatch(token, env.RELAY_SECRET))) return reply({ ok: false, message: "Unauthorized" }, 401, origin);

  const senders = allowedFrom(env);

  // What this relay is configured for (no secrets).
  if (url.pathname === "/v1/info" && request.method === "GET") {
    return reply(
      {
        ok: true,
        version: VERSION,
        from: senders,
        smtpHost: env.SMTP_HOST,
        smtpPort: Number(env.SMTP_PORT || 465),
        imap: !!(env.GMAIL_ADDRESS && env.GMAIL_APP_PASSWORD),
      },
      200,
      origin,
    );
  }

  if (request.method !== "POST") return reply({ ok: false, message: "Method not allowed" }, 405, origin);

  if (url.pathname === "/v1/verify") {
    const result: Json = { ok: true };
    try {
      await smtpSession(smtpConfig(env, senders[0] ?? env.SMTP_USER ?? "relay.invalid"));
      result.smtp = { ok: true };
    } catch (error) {
      if (!(error instanceof MailError)) return failure(error, origin);
      return reply({ ok: false, smtp: { ok: false, stage: error.stage, message: error.message } }, 200, origin);
    }
    if (env.GMAIL_ADDRESS && env.GMAIL_APP_PASSWORD) {
      try {
        const mailbox = await imapCheck({
          host: imapHost(env),
          port: 993,
          username: env.GMAIL_ADDRESS,
          password: env.GMAIL_APP_PASSWORD,
        });
        result.imap = { ok: true, mailbox };
      } catch (error) {
        if (!(error instanceof MailError)) return failure(error, origin);
        result.ok = false;
        result.imap = { ok: false, stage: error.stage, message: error.message };
      }
    }
    return reply(result, 200, origin);
  }

  const body = await readJson(request);
  if (!body) return reply({ ok: false, message: "Invalid or too large request." }, 400, origin);
  const raw = typeof body.raw === "string" ? body.raw : "";
  if (!raw) return reply({ ok: false, message: "Missing message." }, 400, origin);
  const header = fromAddress(raw);

  if (url.pathname === "/v1/send") {
    const from = typeof body.from === "string" ? body.from.trim().toLowerCase() : "";
    if (!senders.includes(from))
      return reply(
        { ok: false, message: `${from || "That address"} isn't allowed on this relay. Add it to ALLOWED_FROM.` },
        403,
        origin,
      );
    if (header !== from)
      return reply({ ok: false, message: "The message's From header doesn't match the sender." }, 400, origin);
    const recipients = Array.isArray(body.recipients) ? body.recipients.map((r) => String(r).trim()) : [];
    if (
      !recipients.length ||
      recipients.length > MAX_RECIPIENTS ||
      !recipients.every((r) => EMAIL_RE.test(r) && r.length <= 254)
    ) {
      return reply({ ok: false, message: "Invalid recipients." }, 400, origin);
    }
    try {
      const result = await smtpSession(smtpConfig(env, from), { from, recipients, raw });
      return reply({ ok: true, ...result }, 200, origin);
    } catch (error) {
      return failure(error, origin);
    }
  }

  if (url.pathname === "/v1/append") {
    if (!env.GMAIL_ADDRESS || !env.GMAIL_APP_PASSWORD) {
      return reply({ ok: false, message: "This relay has no Gmail app password configured." }, 400, origin);
    }
    if (!header || !senders.includes(header))
      return reply({ ok: false, message: "The message's From address isn't allowed on this relay." }, 403, origin);
    try {
      await imapAppendSent(
        { host: imapHost(env), port: 993, username: env.GMAIL_ADDRESS, password: env.GMAIL_APP_PASSWORD },
        raw,
      );
      return reply({ ok: true }, 200, origin);
    } catch (error) {
      return failure(error, origin);
    }
  }

  return reply({ ok: false, message: "Not found" }, 404, origin);
}

export default { fetch: handle } satisfies ExportedHandler<Env>;
