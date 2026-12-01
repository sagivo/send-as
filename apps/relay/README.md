# Send As relay

A tiny, stateless Cloudflare Worker that **you deploy to your own Cloudflare account**. The browser extension sends it a finished email; it opens an SMTP connection to your provider (via `cloudflare:sockets`, ports 465/587/2465/2525), sends it, and forgets it. Use it for SMTP-only hosts (cPanel, GoDaddy, most hosting). If your provider has an HTTPS email API (Resend, Postmark, SendGrid, Mailgun), you don't need it: the extension calls that directly.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/sagivo/send-as/tree/main/apps/relay)

## What it does and doesn't do

- **No storage, no logs.** No database, KV or R2; observability is off in `wrangler.jsonc`; the code never logs.
- **Your credentials, your account.** SMTP/IMAP passwords are Worker secrets in your Cloudflare account. Send As never hosts a relay and never sees them.
- **Authenticated.** Every `/v1/*` call needs `Authorization: Bearer <RELAY_SECRET>` (compared in constant time). No cookies and no CORS for web pages, so other sites can't call it from a browser.
- **Locked to your addresses.** `/v1/send` only sends as addresses in `ALLOWED_FROM` (default: `SMTP_USER`), and the message's `From:` header must match.

## Secrets

| Name                 | Example                             | Notes                                                                                                                                                             |
| -------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RELAY_SECRET`       | `openssl rand -base64 32`           | ≥ 24 characters. Paste the same value into the extension.                                                                                                         |
| `SMTP_HOST`          | `mail.yourbiz.com`                  | Your provider's SMTP host.                                                                                                                                        |
| `SMTP_PORT`          | `465`                               | 465 (SSL/TLS) or 587 / 2465 / 2525. **Port 25 is blocked on Workers.**                                                                                            |
| `SMTP_SECURITY`      | `tls`                               | `tls` for implicit-SSL ports (465; a few providers, e.g. Resend, use 2465 the same way), `starttls` for 587/2525.                                                 |
| `SMTP_USER`          | `you@yourbiz.com`                   | Usually the full address.                                                                                                                                         |
| `SMTP_PASS`          | …                                   | Your SMTP password.                                                                                                                                               |
| `ALLOWED_FROM`       | `you@yourbiz.com,sales@yourbiz.com` | Addresses it may send as.                                                                                                                                         |
| `GMAIL_ADDRESS`      | `you@gmail.com`                     | Optional: only for saving copies into Gmail's Sent folder with IMAP APPEND.                                                                                       |
| `IMAP_HOST`          |                                     | Optional. IMAP server for Sent copies; blank = `imap.gmail.com`.                                                                                                  |
| `GMAIL_APP_PASSWORD` | …                                   | Optional: a Gmail [app password](https://myaccount.google.com/apppasswords). Gives mailbox access, so prefer the BCC method unless you need the real Sent folder. |

## API

| Call              | Auth | Purpose                                                              |
| ----------------- | ---- | -------------------------------------------------------------------- |
| `GET /`           | none | Health check (`{"name":"send-as-relay","ok":true}`), reveals nothing |
| `GET /v1/info`    | yes  | Allowed From addresses, SMTP host/port, whether IMAP is configured   |
| `POST /v1/verify` | yes  | Log in to SMTP (and Gmail IMAP) without sending                      |
| `POST /v1/send`   | yes  | `{ from, recipients[], raw }` → SMTP                                 |
| `POST /v1/append` | yes  | `{ raw }` → IMAP APPEND to Gmail's Sent folder                       |

## Develop

```sh
cp .dev.vars.example .dev.vars   # fill in; or `bun run setup` from the repo root
bun run dev                      # http://localhost:8788
bun test                         # from the repo root
```

Update by redeploying (`wrangler deploy`, or re-run the deploy button). Delete it any time from the Cloudflare dashboard (Workers & Pages → the worker → Settings → Delete).
