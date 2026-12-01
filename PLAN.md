# SendAs Bridge — plan

> Written 2026-12-01. Google removes Gmail "Send mail as" for non-Google addresses, Gmailify and POP fetching in
> **January 2027** ([Google's notice](https://support.google.com/mail/answer/17101213?hl=en)). Forwarding _into_ Gmail
> keeps working. This product puts the "send as you@yourbiz.com" half back: a Chrome extension adds a From picker to
> Gmail's compose window, and a small backend sends the message through the user's **own** SMTP server and files a
> copy in Gmail's Sent folder.

## 1. Scope and non-goals

**MVP (30 days, self-serve)**

1. MV3 Chrome extension: "From" picker in Gmail compose; intercepts Send for non-default senders.
2. API Worker: stores SMTP credentials encrypted at rest, relays the message over the user's SMTP server, files a Sent copy.
3. Incoming mail: unchanged. Users keep forwarding `you@yourbiz.com` → Gmail (docs per host).
4. Onboarding (~5 min): add address → verify SMTP login → check SPF/DKIM/DMARC over DNS → pick how the Sent copy is filed → send a test → install extension.
5. Marketing: landing page, SEO page ("Gmail send as removed 2027"), host help pages (cPanel, GoDaddy, Cloudflare).
6. Pricing in code (Stripe-ready, **not live**): Solo $5/address/mo, Team $15/mo.

**Non-goals for v1:** attachments from the extension (API accepts them; Gmail's DOM doesn't expose file bytes
reliably), Gmail mobile app, Firefox/Safari, reading mail, a hosted mailbox, scheduled send, tracking pixels.

## 2. Architecture

```
 Chrome (mail.google.com)                          Cloudflare
 ┌──────────────────────────────┐   Bearer token   ┌─────────────────────────────────────────┐
 │ content script               │   (service       │ API Worker (Hono, apps/api)             │
 │  gmail/adapter  ← the ONLY   │    worker fetch) │  /api/ext/senders, /api/ext/send        │
 │  place that knows Gmail DOM  │ ───────────────▶ │  /api/senders/*  (dashboard, cookie)    │
 │  picker UI · send intercept  │                  │  /api/tokens/*   (extension tokens)     │
 ├──────────────────────────────┤                  │                                         │
 │ background service worker    │                  │  smtp.ts  ──cloudflare:sockets──▶ user's │
 │  auth token · API calls      │                  │  imap.ts  ──cloudflare:sockets──▶ SMTP   │
 └──────────────────────────────┘                  │  dns.ts   ──DoH──▶ cloudflare-dns.com   │
                                                   │  crypto.ts AES-256-GCM (secret key)     │
 Dashboard (Astro, apps/web, same origin /api)     │  D1: sender, api_token, send_log        │
  addresses · DNS check · extension token · billing└─────────────────────────────────────────┘
```

- **One origin rule is kept.** The dashboard calls relative `/api/*`. The extension is the only other client and
  calls the same API with a bearer token from its service worker (host permissions → no CORS needed, no CORS added).
- **Extension auth: personal API tokens**, not the session cookie. Tokens are shown once, stored as SHA-256 hashes,
  revocable, scoped to `/api/ext/*`. Avoids relying on cross-context cookie behaviour in MV3 and keeps the httpOnly
  session out of the extension entirely.
- **Sending path:** the extension reads the compose (to/cc/bcc/subject/HTML/text) and POSTs it with a per-attempt
  `clientMessageId`. The Worker builds the MIME message, opens a TCP socket to the user's SMTP server
  (`cloudflare:sockets`, ports 465/587/2525; port 25 is blocked by Cloudflare), authenticates, sends, then files the Sent copy.
  Duplicate `clientMessageId`s return the first result — no double sends on retries.
- **No message content is stored.** `send_log` keeps only metadata (sender, status, error class, recipient count, size,
  time) for quotas, support and the dashboard's "recent sends".
- **Credentials at rest:** SMTP (and optional IMAP app) passwords are encrypted with AES-256-GCM, key from the
  `CREDENTIAL_ENCRYPTION_KEY` secret (versioned `v1:` envelope for rotation), additional-authenticated-data bound to
  the row id so ciphertext can't be swapped between rows. Passwords never leave the Worker in any response.
- **SSRF guardrails:** SMTP host must be a public FQDN (no IP literals, `localhost`, `.local`, `.internal`), port
  allow-list, short connect/command timeouts, rate-limited verify endpoints.
- **Sent-copy strategies** sit behind one interface (`SentCopy`): `bcc` (v1 default), `imap` (v1 opt-in), `gmail-insert`
  (phase 2, after verification). See §3.
- **Domain checks** use DNS-over-HTTPS (Cloudflare resolver) from the Worker: SPF presence/policy/lookup count and
  whether the SMTP host's IPs are covered; DKIM across common selectors plus a user-supplied selector; DMARC policy.
  Results are advice (pass/warn/fail), never a hard block.

### Data model (D1 / Drizzle, additive migration `0005`)

| table       | key columns                                                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sender`    | `id`, `user_id`, `email`, `display_name`, `smtp_host/port/security/username`, `smtp_password_enc`, `gmail_address`, `sent_copy_mode`, `imap_password_enc`, `smtp_verified_at`, `dkim_selector`, timestamps. Unique `(user_id, email)` |
| `api_token` | `id`, `user_id`, `name`, `token_hash` (unique), `prefix`, `last_used_at`, `revoked_at`                                                                                            |
| `send_log`  | `id`, `user_id`, `sender_id`, `client_message_id`, `status`, `error`, `recipients`, `bytes`, `created_at`. Unique `(user_id, client_message_id)`                                    |

### Gmail integration is isolated (risk: Google changes the DOM)

Gmail's markup is obfuscated and changes without notice; there is no supported compose-extension API. Mitigations
built into the design:

1. **One adapter module** (`apps/extension/src/gmail/`) is the only code that touches Gmail's DOM. Everything else
   (picker state, API client, sending) works against a small `ComposeHandle` interface (`getDraft()`, `mountPicker()`,
   `onSend()`, `showStatus()`, `close()`).
2. **Semantic selectors first** (`role`, `aria-label`, `name=`, `contenteditable`), never Gmail's generated class
   names, each with ordered fallbacks, all in one `selectors.ts`.
3. **Canary / health check:** when a compose opens, the adapter verifies every anchor it needs (subject, body,
   recipients, Send button). On failure it _fails open_: no interception, the user's normal Gmail send works, and the
   popup shows "Gmail layout changed — compose hooks unavailable" with the failed anchors.
4. **Never lose a draft, never double send:** on API failure the compose stays open with an inline error; a send in
   flight disables the button; idempotency keys protect retries.
5. **Floating fallback UI:** if the preferred mount point is missing but the compose is readable, the picker is
   mounted as a fixed-position chip on the compose window.
6. **Fixture-driven tests** (happy-dom) pin the adapter to captured markup; updating after a Gmail change is one file
   plus a fixture.
7. **Ship fast, patch fast:** extension updates are reviewed by the Chrome Web Store (usually 1–3 days). Keep a
   published selector bump runbook; consider a remote selector config in phase 2 (only if the Web Store policy allows
   data-only config; code must stay in the package).
8. Longer-term alternative if the DOM becomes untenable: a standalone compose page/"Compose as…" side panel using
   the same API (no Gmail DOM at all). The adapter boundary keeps this a UI swap.

**Not verified here:** selectors are written from knowledge of Gmail's current compose structure and tested against a
hand-built fixture. They have **not** been exercised against a live Gmail session from this environment — manual QA
in a real Gmail account is a launch gate (M2).

## 3. Gmail scope choice, restricted scopes and CASA

Goal: file a copy of each relayed message into Gmail's **Sent** label with the narrowest possible access.

| Option                                | What it can do                                           | Classification (per [Google's scope list](https://developers.google.com/workspace/gmail/api/auth/scopes)) | Fit                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gmail.insert`                        | `messages.insert` / `import`: write-only into the mailbox | **Restricted**                                                                                            | **Narrowest scope that can place a message in Sent.** Cannot read, modify or delete mail. Preferred end state.                                             |
| `gmail.modify`                        | read + insert + label + trash                            | **Restricted**                                                                                            | Strictly broader than needed. Rejected (bigger blast radius, harder review).                                                                               |
| `gmail.compose`                       | drafts + send                                            | **Restricted**                                                                                            | Broader and the wrong tool. Rejected.                                                                                                                       |
| `gmail.send`                          | send as the Gmail identity via Google's servers          | Sensitive (not restricted)                                                                                | **Not usable**: it can't send as `you@yourbiz.com` (that is the feature being removed), doesn't use the user's SMTP, and doesn't file our copy. Rejected. |
| `gmail.labels` / `gmail.settings.*`   | labels / filters & settings                              | labels non-sensitive; `settings.basic` **Restricted**                                                     | `labels` alone can't insert. `settings.basic` (auto-creating the filter) is restricted — not worth it.                                                      |

**Decision: do _not_ launch on a restricted scope.** Restricted scopes (`gmail.insert` included) require (a) Google
OAuth app verification, (b) an annual third-party security assessment (**CASA**, Cloud Application Security
Assessment), and (c) a restricted-scope data-handling review. Realistic cost/timeline, from public sources (verify
before committing money — numbers are not from Google):

- **CASA Tier 2** via an authorized lab (e.g. TAC Security): a negotiated rate of about **$540/yr** was publicly
  listed in 2024; other labs and Tier 3 run to low thousands or more. Re-assessed **every 12 months**.
- **Elapsed time:** brand/domain verification + privacy policy + demo video, then Google review, then CASA scanning
  and remediation. Plan on **4–8+ weeks end-to-end**, which does not fit a 30-day deadline.
- Until verified, an app can still run in "Testing" (≤100 named test users, short refresh-token lifetime) or as
  unverified with a warning screen and a ~100-user cap — fine for a private beta, not for launch.
- The Chrome Web Store adds its own review for extensions with `mail.google.com` host access (typically days, sometimes
  weeks). Start it early.

### Launch path (no Google OAuth, no CASA)

| Mode                          | How the Sent copy is filed                                                                                                                                                                                                  | Trade-off                                                                                                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`bcc` — default**           | The same SMTP transaction also delivers the message to the user's Gmail address (envelope-only Bcc, not in headers). A one-time Gmail filter (`from:you@yourbiz.com` → Skip Inbox, Mark as read, apply label "Sent as yourbiz") files it. | Zero extra access, zero Google review, works for every Gmail account. The copy is a labelled conversation member (threads correctly via Message-ID/References), not literally the "Sent Mail" system label. |
| **`imap` — opt-in**           | The Worker `APPEND`s the raw message to Gmail's `[Gmail]/Sent Mail` over IMAP (`imap.gmail.com:993`) using a Gmail **app password**.                                                                                       | Real Sent folder. But an app password grants _full_ IMAP mailbox access and needs 2-Step Verification (often disabled by Workspace admins). Stored encrypted; clearly disclosed; revocable by the user.        |
| **`gmail-insert` — phase 2**  | OAuth with `gmail.insert` only; `messages.insert` with `labelIds: ["SENT"]`.                                                                                                                                                | Best UX and narrowest real permission, gated on verification + CASA. Interface is already in place; flip on once approved.                                                                                    |

Recommendation: launch with `bcc` (default) + `imap` (opt-in), start the Google verification and CASA paperwork in
week 2 in parallel (it only needs the production domain, privacy policy and a demo video), and make `gmail-insert`
the default for new users once approved (target Feb–Mar 2027). The existing Google _sign-in_ (email/profile only)
stays non-sensitive and needs no verification beyond the basic consent screen.

## 4. Pricing (Stripe-ready, not live)

| Plan     | Price        | Includes                                                         |
| -------- | ------------ | ---------------------------------------------------------------- |
| **Free** | $0           | 1 address, 10 sends/day, all setup tools — enough to evaluate     |
| **Solo** | $5 / mo      | 1 address, 300 sends/day                                         |
| **Team** | $15 / mo     | Up to 5 addresses, 1,000 sends/day                               |

Plan ids map to `STRIPE_PRICE_SOLO` / `STRIPE_PRICE_TEAM` per the starter. Nothing is charged until Sagiv creates the
Stripe prices and sets the secrets. Limits are enforced server-side (`packages/shared/src/plans.ts`).

## 5. 30-day milestone plan (Dec 1 → Dec 31, 2026)

| When                    | Milestone                                                                                                                                                           | Exit criteria                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Week 1** (Dec 1–7)    | **M0** PLAN.md, private repo, CI. **M1** backend core: schema, encrypted credentials, SMTP client, MIME, send endpoint, tokens. Landing copy + pricing.                | `bun test` green; send works against a local SMTP sink.                    |
| **Week 2** (Dec 8–14)   | **M2** extension MVP (picker, intercept, status UI), onboarding UI with SMTP verify + DNS check, IMAP/BCC copy modes. **Start Chrome Web Store submission prep.**     | Send as alias from real Gmail on 3 hosts; selector canary green.           |
| **Week 3** (Dec 15–21)  | **M3** SEO/help pages (Gmail send-as-removed, cPanel, GoDaddy, Cloudflare), deliverability tuning, privacy/terms review, buy domain, deploy to Cloudflare, Stripe test mode. **Submit** extension (unlisted) and open Google verification (consent screen + domain) in parallel. | Prod deploy live behind real domain; 10 beta users on unlisted extension.  |
| **Week 4** (Dec 22–31)  | **M4** beta feedback fixes, rate-limit/abuse tuning, Stripe live switch (Sagiv), public Web Store listing, launch posts to the two Reddit threads and relevant communities, monitoring/alerts. | Public launch before the January cut-off.                                  |
| **Q1 2027**             | **M5** `gmail-insert` after verification + CASA, remote selector config, attachments, Firefox, reply auto-select.                                                   | Verified OAuth app; default switches to `gmail-insert`.                    |

## 6. Risks

| Risk                                                          | Likelihood | Mitigation                                                                                                                                                                  |
| ------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gmail DOM change breaks hooks                                 | High       | §2 isolation, canary + fail-open, fixtures, fast patch runbook, side-panel fallback plan.                                                                                   |
| Restricted-scope verification/CASA blocks launch              | Certain if relied on | Launch without OAuth (`bcc`/`imap`); verification runs in parallel.                                                                                          |
| Deliverability: SPF doesn't cover the SMTP host, no DKIM      | Medium     | Onboarding DNS check with explicit fix steps; we relay through the user's own server so reputation and DKIM are theirs.                                                      |
| Storing SMTP / app passwords (high-value secrets)             | Medium     | AES-GCM with AAD, secret key outside DB, no secrets in logs/responses, per-user cleanup on delete, security page; prefer app-specific/SMTP-only creds in docs.            |
| Abuse as an open relay / spam                                 | Medium     | Auth required, verified senders only, From must equal a verified address, per-plan daily caps, per-minute rate limits, recipient caps, no content logging but metadata audit. |
| Cloudflare outbound TCP limits (port 25, some SMTP hosts)     | Medium     | Documented ports 465/587/2525; clear error classes; help pages say which hosts to use. Fall-back plan: small relay on Fly.io/VPS if Workers sockets prove flaky.            |
| Cloudflare Email Routing users have no outbound SMTP          | Medium     | Cloudflare help page points them to an SMTP provider (Brevo/SES/Resend/Fastmail…) and shows the DNS records to add.                                                          |
| Chrome Web Store rejection / slow review for Gmail host access | Medium     | Minimal permissions (`mail.google.com`, API host), clear privacy policy, single purpose; unlisted beta first.                                                                |
| Competition (SendAs Relay, Pop3.io)                           | Low–Med    | Own-SMTP model (no mailbox hosting), 5-min onboarding with DNS checks, SEO-first GTM.                                                                                        |

## 7. Blockers that need Sagiv (not done by the agent)

1. **Domain:** buy one (placeholder `sendasbridge.com` is in config), point Cloudflare Pages at it, set `site.url` and `APP_URL`.
2. **Cloudflare:** `wrangler login`, first deploy (auto-provisions D1/R2), set secrets incl. `CREDENTIAL_ENCRYPTION_KEY` (`openssl rand -base64 32`), Workers Paid plan for outbound sockets/email at scale.
3. **Google Cloud project + OAuth consent screen** (for `gmail.insert`, phase 2) and starting verification/CASA — spend and account actions; not started.
4. **Chrome Web Store developer account ($5 one-time) and submission/publishing** — not done.
5. **Stripe:** create Solo/Team prices, set `STRIPE_PRICE_SOLO/TEAM`, webhook secret; flip live when ready.
6. **Legal review** of privacy/terms (these store SMTP credentials and relay mail content).
7. **Manual QA in a real Gmail account** of the extension's DOM adapter.
