# Send As — plan

> Originally written 2026-12-01; **revised the same day** for new hard requirements (privacy-first, no Google
> scopes, open source). Where this file and the first revision (git history) differ, this one wins.

In **January 2027** Google removes Gmail's "Send mail as" for addresses it doesn't host, plus Gmailify and POP
fetching ([Google's notice](https://support.google.com/mail/answer/17101213?hl=en)). Forwarding _into_ Gmail keeps
working, and so do IMAP/POP access to Gmail and the Gmail API. Owners of a free Gmail + a custom domain (cPanel,
GoDaddy, Cloudflare Email Routing) lose "send as you@yourbiz.com". Send As puts it back.

## 1. Hard requirements (from Sagiv) and what they mean

| Requirement                                                       | Consequence                                                                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing goes through us; no backend sees content or credentials   | No API, no database, no accounts, no hosted relay. The repo has none. The website is static.                                                         |
| No Google OAuth / Gmail API scopes                                | No restricted/sensitive scopes → **no verification, no CASA**. Gmail is integrated through the compose DOM only.                                     |
| Browser extension only: Chrome MV3 + Firefox                      | One codebase, two manifests (service worker vs event page). No Gmail mobile app support (Google's mobile app keeps third-party accounts anyway).     |
| Browsers can't open SMTP sockets                                  | Two transports: (a) HTTPS email APIs called straight from the extension, (b) a **user-owned relay** Worker for SMTP-only hosts.                      |
| Credentials: local, passphrase-encrypted, or the user's own infra | API keys/relay secret → extension vault (PBKDF2 600k → AES-256-GCM). SMTP/IMAP passwords → secrets of the user's own Worker, never in the extension. |
| Open source (MIT) wherever possible                               | Extension, relay and website are all MIT in one public repo. No secrets in the repo.                                                                 |
| Deploy: site on Sagiv's Cloudflare; extension packaged for stores | Site deployed to Cloudflare Pages. Store zips, listings, privacy policy and permission text prepared; submission needs Sagiv's accounts/keys.        |

## 2. Architecture

```
 Chrome / Firefox                                                  User's own provider
┌────────────────────────────────────────────┐   HTTPS API + key   ┌──────────────────────────┐
│ content script (mail.google.com)           │ ─────────────────▶  │ Resend · Postmark ·      │
│  gmail/*  ← the ONLY code that knows       │   (direct, (a))     │ SendGrid · Mailgun       │
│  Gmail's DOM · From picker · Send intercept│                     └──────────────────────────┘
├────────────────────────────────────────────┤
│ background (service worker / event page)   │   HTTPS + bearer     ┌────────────────────────┐   SMTP 465/587   ┌──────────┐
│  send pipeline · transports · idempotency  │ ─────────────────▶   │ RELAY Worker (b)       │ ───────────────▶ │ cPanel / │
├────────────────────────────────────────────┤   (per-install       │ in the USER's own      │  cloudflare:     │ GoDaddy… │
│ options + popup · passphrase vault ·       │    secret)           │ Cloudflare account     │  sockets         └──────────┘
│ DNS check (DoH from the browser)           │                      │ stateless · no logs    │ ──IMAP APPEND──▶ Gmail Sent (opt-in)
└────────────────────────────────────────────┘                      └────────────────────────┘
 Website (apps/web): static Astro on Cloudflare Pages — landing, docs, host help pages, SEO. No API.
```

**What each party can see**

- **Send As (us):** nothing. There is no server of ours in the path. The static website's optional PostHog
  page-view analytics cover the website only, never the extension.
- **The user's provider / relay:** the message in transit, which they necessarily handle already.
- **Gmail:** the draft being composed (it's their UI), as always.

**Send pipeline** (`apps/extension/src/core/send.ts`): read draft → validate → fetch secret from the (unlocked) vault →
build RFC 5322 MIME with a Message-ID in the sender's own domain → hand to the transport → arrange the Sent copy.
`attemptId` makes retries/double clicks idempotent (background keeps in-flight/completed attempts); failures keep the
compose open with a one-click "Send with Gmail instead".

### Transports

| Transport                                                    | How                                                                            | Status            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ | ----------------- |
| **User relay** (cPanel, GoDaddy, any SMTP; also IMAP APPEND) | `POST /v1/send` raw MIME + envelope to your Worker, which speaks SMTP          | ✅ built, tested  |
| **Resend**, **Postmark**, **SendGrid**                       | JSON API from the extension, user's API key                                    | ✅ built, tested  |
| **Mailgun**                                                  | `messages.mime` (raw MIME), US/EU region                                       | ✅ built, tested  |
| Amazon SES, Fastmail JMAP, Zoho, Cloudflare Email Sending    | SigV4 / JMAP blob+submission / token APIs                                      | planned (M5)      |
| Microsoft Graph (Outlook.com / M365)                         | Needs OAuth with a Microsoft app registration (not Google) and a redirect flow | planned, deferred |

Each transport declares the host permissions it needs; the extension asks for **one origin at a time** (optional host
permissions) when the user saves an address. Manifest permissions are `storage` + `mail.google.com` only (tested).

### The user-owned relay (`apps/relay`)

A small Worker (no framework): `GET /` health, `GET /v1/info`, `POST /v1/verify`, `/v1/send`, `/v1/append`.
Constant-time bearer check; `ALLOWED_FROM` allow-list + From-header must match; no CORS for web pages (only
`chrome-extension://` / `moz-extension://` origins); observability disabled, nothing logged; secrets are Worker
secrets prompted by the **Deploy to Cloudflare** button (`package.json` → `cloudflare.bindings`). It must stay
self-contained because the button clones only that directory. Port 25 is blocked on Workers; 465/587/2465/2525 work.

## 3. Gmail DOM integration (risk: Google changes the markup)

Gmail has no supported compose-extension API; its markup is obfuscated and changes unannounced. Design:

1. **One adapter** (`apps/extension/src/gmail/`): `selectors.ts` (every hook, ordered fallbacks, semantic attributes
   over generated classes) and `compose.ts` (`ComposeHandle`: health, readDraft, isSendTarget, isReply,
   threadParticipants, mountPoint, discard). Nothing else touches Gmail's DOM.
2. **Anchor on the stable thing.** Compose windows are found from the message-body editor
   (`aria-label="Message Body"`), then the nearest ancestor containing a Send button.
3. **Fail open.** If a required anchor (body, send, recipients) is missing, no picker is mounted and Gmail's own Send
   works untouched; the failure is recorded and shown in the popup ("Gmail's layout changed (couldn't find: …)").
4. **Floating fallback** if the preferred mount point is missing but the compose is readable.
5. **Never lose a draft / double send:** errors keep the compose open; idempotent attempts; Send is intercepted in the
   capture phase (click on the button or its label, and Ctrl/Cmd+Enter), and only when a custom From is selected.
6. **Fixture tests** (happy-dom) pin the adapter; a Gmail change = update selectors + fixture + ship.
7. **Honest limits:** selectors are written from knowledge of Gmail's compose structure and tested against hand-built
   fixtures, **not a live Gmail session** (none available to the agent). Manual QA in a real account is a launch gate.
   Gmail's own paperclip attachments and pasted/inline images can't be read, so the send is **refused** (fail closed)
   with a one-click "Send with Gmail instead"; the picker bar has its own **Attach files** control (≈14 MB total, 10
   files) that the extension builds into the MIME. Replies read the original's `Message-ID`/`References` from Gmail's
   "Show original" in the user's own session (same-origin fetch); if that can't be read the message still sends and
   the user is told it may start a new thread. (Both the message-id lookup and the "Show original" URL are unverified
   against live Gmail, like the selectors.)
8. Longer term: remote selector config is _not_ planned (store policy: no remote code); instead keep a fast patch
   runbook and consider a compose side-panel that doesn't depend on Gmail's DOM.

## 4. Gmail scopes, CASA and the Sent copy

**Decision: use no Google scope at all.** For the record, what was evaluated (classification per
[Google's scope list](https://developers.google.com/workspace/gmail/api/auth/scopes)):

| Scope           | Classification | Verdict                                                                                                                 |
| --------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `gmail.insert`  | **Restricted** | Narrowest scope that could write into Sent, but restricted → OAuth verification + annual **CASA** assessment. Rejected. |
| `gmail.modify`  | Restricted     | Broader than needed. Rejected.                                                                                          |
| `gmail.compose` | Restricted     | Wrong tool, broader. Rejected.                                                                                          |
| `gmail.send`    | Sensitive      | Can't send as a non-Google address (the feature being removed) and doesn't use the user's provider. Useless here.       |

**CASA, for reference only (we avoid it):** Tier 2 via an authorized lab (e.g. TAC Security) was publicly listed at
about US$540/yr in 2024 (unverified today; other labs and tiers cost far more), repeated every 12 months, and the whole
verification (brand, domain, privacy policy, demo video, Google review, scan, remediation) realistically takes 4–8+
weeks. Unverified restricted-scope apps are capped (≈100 users) and show a warning screen. None of this applies.

**Sent-copy options without any scope**

| Mode                                   | How                                                                                                                                                                                                                                | Trade-off                                                                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **BCC + guided filter (default)**      | The message is also delivered to the user's Gmail (envelope-only Bcc). A one-time filter (`from:you@yourbiz.com` → skip inbox, mark read, label "Sent as …") files it. The extension shows the steps and a pre-filled filter link. | Zero extra access. Copy is a labelled message in the same conversation, not the literal "Sent Mail" system label.                                             |
| **IMAP APPEND via own relay (opt-in)** | The user's relay appends to `[Gmail]/Sent Mail` (found via SPECIAL-USE, localised names work) with a Gmail **app password** stored as a secret on their own Worker.                                                                | Real Sent folder. An app password grants full mailbox access and needs 2-Step Verification (Workspace admins may disable it). Never leaves the user's Worker. |
| none                                   | Don't keep a copy.                                                                                                                                                                                                                 | —                                                                                                                                                             |

Looked for a cleaner no-scope approach and found none that works reliably. Ideas kept for later: BCC to a plus-address
(`you+sent@gmail.com`) and filter on `deliveredto:` so the filter can't catch unrelated mail from the same From address
(works today by typing that address as the Gmail address); and a compose-time "also save in Drafts" is rejected
(DOM-fragile and not a Sent copy).

## 5. Credentials and threat model

- **Vault** (`core/vault.ts`): passphrase → PBKDF2-SHA256 (600,000 rounds, random salt) → AES-256-GCM with AAD; only
  ciphertext in `storage.local` (never synced). Unlock caches the derived key in `storage.session` (memory) for ≤12 h so
  the service worker can send; `lock()` wipes it. Gmail pages can never unlock/lock (the background rejects those
  messages from content scripts) or read secrets. Wrong/short passphrases and tampering are tested.
- **Relay**: SMTP/IMAP passwords never enter the extension; they're Worker secrets in the user's account. The extension
  only holds the relay URL and its `RELAY_SECRET` (in the vault).
- **Residual risks (documented to users):** malware or a malicious extension with equivalent access can read an unlocked
  session; a lost passphrase can't be recovered; an app password is powerful; the relay URL is guessable but useless
  without the 32-byte secret.

## 6. Pricing and billing — decided: $5 per send-as address per month

**Sagiv's decision (overrides every earlier pricing note):** a single price of **$5 per send-as address per month**,
for **unlimited addresses** (per-address quantity billing). No $4–6 range, no $15 team plan, no free tier. Billing is
**not live**: nothing is charged, no Stripe account objects exist yet, and during the beta every feature works without a
licence (`BILLING_LIVE = false`).

Constraints that still win (§1): credentials are never stored on any server of ours, no server of ours sees mail
content, and the extension makes no request to a server of ours. Licensing/billing may only handle commercial data
(the buyer's email for the receipt, the quantity, a licence key, a payment) and is never in the send path.

### How it is built (in this repo)

| Piece                                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/lib/stripe-plan.ts` + `stripe-setup.ts` | **One** Stripe product and **one** recurring per-unit price ($5 USD / month, `billing_scheme=per_unit`, quantity = number of addresses, `lookup_key=send_as_address_monthly`), a **Payment Link with adjustable quantity** (1–100), and a **Customer Portal** configuration that lets customers change the quantity (prorated), update the card, and cancel at period end. Dry run by default; `--apply` needs `STRIPE_SECRET_KEY` (test keys only unless `--live`). Tested without the network; **not run** (no keys here). |
| `apps/extension/src/core/licence.ts`             | A licence is `sab1.<payload>.<signature>`: `{ id, addresses, iat, exp }` signed with **ECDSA P-256** (WebCrypto works in every supported browser), verified **offline** with an embedded public key. No email, no mail data, no network request. 3-day grace after `exp`.                                                                                                                                                                                                                                                    |
| Enforcement (off until `BILLING_LIVE = true`)    | `licensedSenders()`: the licence covers the **oldest N** addresses; others are hidden from the Gmail picker and refused in the send path. Gmail's own sending is never affected. Adding an address beyond the licence is blocked in settings.                                                                                                                                                                                                                                                                                |
| Settings → **Billing and licence** card          | Shows the price, status (beta / licensed N addresses until DATE / expired / invalid), a licence-key field, "Buy or change addresses" and "Manage billing" buttons (appear when the Stripe links are configured).                                                                                                                                                                                                                                                                                                             |
| `scripts/licence.ts`                             | `keygen` (P-256 key pair; the **private key must live outside the repo**; refuses to write inside it), `issue --addresses N --days D`, `verify`.                                                                                                                                                                                                                                                                                                                                                                             |
| Website                                          | `/pricing` (one card + worked examples), `/docs/licence`, FAQ, structured data (`UnitPriceSpecification`, pre-order availability), privacy policy and terms updated.                                                                                                                                                                                                                                                                                                                                                         |

### To go live (Sagiv)

1. Create a Stripe account (or use an existing one), run `STRIPE_SECRET_KEY=sk_test_… bun scripts/stripe-setup.ts --apply`, test with Stripe test cards and the test Customer Portal, then repeat with the live key (`--live`).
2. `bun scripts/licence.ts keygen --out ~/secure/licence-private.jwk`; paste the public key into `LICENCE_PUBLIC_KEY`, paste `PAYMENT_LINK_URL` and `PORTAL_URL` into `apps/extension/src/core/licence.ts`, set `BILLING_LIVE = true`, ship a store update.
3. **Fulfilment is not built.** Someone must issue a key after each checkout and again each renewal (`exp` = period end + a few days) and send it to the buyer. That is fine for the first customers (run `licence.ts issue` by hand) but not sustainable monthly. Options, **Sagiv to choose**:
   - **(a)** A tiny licence-only Worker: a Stripe webhook receives `checkout.session.completed` / `invoice.paid`, signs a key for the subscription's quantity and period, and emails it. It would hold only email + quantity + key, never mail or credentials. Renewal emails a fresh key each month.
   - **(b)** (a) plus an opt-in "refresh licence" call from the extension that sends only the licence id, so users don't re-paste monthly. This is the one place the extension would contact a server of ours, so it relaxes the "no request to our server" rule for that single licence-only call and needs an explicit decision (and a privacy-policy line).
   - **(c)** Longer-lived keys (e.g. 12 months, valid while a yearly plan runs): no refresh traffic, but cancellations can't be enforced early.
4. Legal: terms for the paid licence (cancellation, refunds, taxes/VAT), and review of the privacy policy's billing section.

Because the code is MIT, the licence is not a lock: anyone can build a licence-free version. What the $5 buys is the
signed store build, automatic updates and support, and the paying customers' trust in a maintained product. The
website says so plainly.

## 7. Repository

```
apps/extension   MV3 extension (Chrome + Firefox): src/gmail (DOM adapter) · src/core (vault, send, transports, dns, mime) · options/popup
apps/relay       user-owned Cloudflare Worker (self-contained; Deploy to Cloudflare button)
apps/web         static Astro site → Cloudflare Pages: landing, /install, /docs/*, /help/{cpanel,godaddy,cloudflare}, SEO, blog
packages/shared  brand
store/           Chrome Web Store + AMO listings, permission justifications, privacy policy, screenshots checklist
```

## 8. 30-day plan (Dec 1 → Dec 31, 2026)

| When                   | Milestone                                                                                                                                                                        | Status                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| **Week 1** (Dec 1–7)   | PLAN, repo, CI. Relay Worker + extension core (vault, transports, send, DNS, Gmail adapter, options/popup). Site, docs, help pages. Site on Cloudflare.                          | ✅ done in the first PR          |
| **Week 2** (Dec 8–14)  | **Manual QA in real Gmail** (new/reply/forward, light/dark, multi-account) and fix selectors. QA 3 SMTP hosts through the relay and 2 API providers. Screenshots.                | ⏳ needs Sagiv's Gmail           |
| **Week 3** (Dec 15–21) | Submit to Chrome Web Store (unlisted first) and AMO. Buy domain, point Pages at it, real support mailbox. Legal review of privacy/terms. 10 beta users.                          | ⏳ needs Sagiv's accounts/domain |
| **Week 4** (Dec 22–31) | Fix beta feedback, publish listings publicly, launch posts (the two Reddit threads, relevant communities), run the Stripe setup in test mode and choose licence fulfilment (§6). | ⏳                               |
| **Q1 2027**            | SES / JMAP / Cloudflare Email Sending transports, attachments (capture files at attach time), reply threading headers, offline licence keys, Safari/Edge notes.                  | later                            |

## 9. Risks

| Risk                                                     | Mitigation                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gmail DOM changes break the hooks                        | §3: isolation, fail-open, health surfaced in the popup, fixtures, quick store updates (review typically days).                                                    |
| Store review (Gmail host access, optional `https://*/*`) | Minimal permissions, optional hosts one-origin-at-a-time, written justifications, open source, unlisted beta first.                                               |
| Users find Deploy-to-Cloudflare setup hard               | API-key providers need no relay; step-by-step docs per host; Test connection + Send test email; clear errors.                                                     |
| Deliverability (SPF/DKIM/DMARC)                          | Built-in DNS check with exact fixes, host help pages. The mail leaves from the user's own provider, so reputation is theirs.                                      |
| Cloudflare outbound TCP limits (port 25, some hosts)     | Documented ports; clear error stages. Fallback: relay on any VPS (it's a plain `fetch` handler + a socket connector).                                             |
| Passphrase friction → users abandon                      | 12-hour unlock, unlock prompt in compose, popup unlock. Consider an opt-out "device-bound key" mode later.                                                        |
| Open-source code makes licence enforcement cosmetic      | §6: sell the signed store build, updates and support; $5 per address; stripe + offline licence keys are built, fulfilment/renewal automation is a Sagiv decision. |

## 10. Competitive review (checked 2026-12-01) — adopted and rejected

Reviewed a competing browser-extension product (a hosted-relay "SendAs" extension, Firefox/Edge first, free for one
address with a planned yearly licence) from its pages and guides. Ideas were adapted, not copied: no text, screenshots,
brand, code or licence scheme was reused.

**Adopted (built, or written into the docs)**

| Idea                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Where                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| "Test connection" must pass **before an address is saved**; only tested addresses show in Gmail                                                                                                                                                                                                                                                                                                                                                           | options form ("Test & save"), background `state` filter                                                                                   |
| Own **Attach files** control; refuse (fail closed) when Gmail's paperclip files can't be read                                                                                                                                                                                                                                                                                                                                                             | picker bar, `Draft.attachments`, all transports (≈14 MB cap)                                                                              |
| Threaded replies via the original's Message-ID/References (Show original), warn when unreadable                                                                                                                                                                                                                                                                                                                                                           | `gmail/thread.ts`, controller                                                                                                             |
| From picker in compose/reply/forward; auto-select matching address; intercept Send + Ctrl/Cmd+Enter only for a non-Gmail From; Gmail's address stays first; no change to existing Send-as                                                                                                                                                                                                                                                                 | already built (§3); verified against fixtures                                                                                             |
| Three Sent-copy modes; **BCC + filter recommended by default** (a Gmail app password grants IMAP to the whole mailbox and is often unavailable on work/school or Advanced Protection accounts); IMAP APPEND opt-in with the **Bcc line kept on the filed copy**; note BCC-to-self counts as an extra recipient on quota-based senders                                                                                                                     | §4, options form hint, docs                                                                                                               |
| Ports 465 / 587 / 2465 / 2525 only, never 25; abort before sending the password when STARTTLS is missing                                                                                                                                                                                                                                                                                                                                                  | relay port allow-list (new) + existing STARTTLS check, both tested                                                                        |
| Auto **SPF/DKIM/DMARC** checks (our differentiator) with the guidance: one SPF record per domain (merge includes; Cloudflare Email Routing's `include:_spf.mx.cloudflare.net` must stay), ≤10 lookups, DMARC `p=none` + `rua` first, verify with a test to an unaffiliated Gmail + "Show original"                                                                                                                                                        | `core/dns.ts` messages + docs                                                                                                             |
| Help/SEO content: guides for the same search intents (Gmail send-as removed, Gmailify replacement, POP alternative, custom domain without Workspace, Cloudflare Email Routing, free SMTP, Yahoo/Outlook, which aliases survive, Workspace external domain, Sent copy), provider SMTP preset table + common errors, honest limits page, comparison tables with dated official citations, "not the right fit if…", host pages for cPanel/GoDaddy/Cloudflare | `apps/web` `/guides/*`, `/docs/smtp-presets`, `/docs/limits`, `/help/*`                                                                   |
| Inbound caveats (Yahoo free lost auto-forwarding, AOL has none), outbound-only reality of Cloudflare Email Routing/ImprovMX, "don't delete existing Send-as before the replacement works", don't use smtp.gmail.com as Send-as SMTP after Jan 2027                                                                                                                                                                                                        | guides + setup docs                                                                                                                       |
| Security model: credentials local (passphrase, AES-256-GCM, PBKDF2 600k), unlocked key in session memory with expiry, **Gmail page never reaches secrets or unlock**, stateless no-log relay, CORS only for extension origins, minimal permissions (`storage` + `mail.google.com`), app passwords not main passwords                                                                                                                                      | already the architecture (§2, §5) Plus **synthetic clicks are refused** (a script-made click on Send is swallowed, never relayed; tested) |

**Rejected / not applicable**

| Idea                                                                                                 | Why                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Their prices, offline licence-key format, "no account" positioning, Firefox/Edge-first               | Different business model; we are Chrome-first (Firefox also built). Our price is Sagiv's: $5 per address per month, unlimited addresses (§6); our licence format is our own (ECDSA P-256 token, no personal data). |
| Accounts + Stripe + dashboard as the main path, and any server-side credential vault (even optional) | Conflicts with the hard "nothing goes through us / no creds on our servers" requirement (§1, §5, §6). Dropped from the MVP; only licence/billing fulfilment that never touches mail or credentials (§6) may exist. |
| Hosted relay operated by the vendor                                                                  | We never host one; the relay is user-owned. Self-hosting is the **only** mode, so the "shutdown-survival" story is built in.                                                                                       |
| Any copied copy, screenshots, branding, legal text                                                   | Content is written in our own voice; policies are our own drafts pending legal review.                                                                                                                             |
| Outlook.com/Hotmail (Microsoft OAuth) and Proton (needs a local Bridge)                              | Documented as known gaps; Graph transport is on the roadmap, Proton can't use a cloud relay.                                                                                                                       |

**Honest trade-offs vs that product:** we have no hosted relay to "just work" in one click: SMTP-only hosts need the
one-time Deploy-to-Cloudflare step; API-key providers need none. In exchange nothing of ours is in the mail path.

## 11. Verification (what was actually run)

| Check                                                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (`bun test`)                                                      | 143 passing: vault, transports, send pipeline, licence, Stripe plan, Gmail adapter/controller on DOM fixtures, background handler, manifest, relay endpoints, SMTP/IMAP clients vs in-memory servers, DNS checks                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Browser E2E** (`bun run test:e2e`, Playwright + real Chromium, also in CI) | 17 passing, repeated 8/8 without flakes: first-run passphrase, bad key rejected before save, one address per transport (each passes its connection test), SPF/DKIM/DMARC check over DoH, From picker, default address leaves Gmail's Send alone, **send through Resend / Postmark / SendGrid / Mailgun** (mock HTTPS providers), **send through the relay → real SMTP (STARTTLS + AUTH) → sink** with custom From, BCC copy and an attachment, failed send keeps the compose + "Send with Gmail instead", reply threading via "Show original", **vault lock → send refused → Unlock → retry succeeds**, popup, fail-open + layout-changed report, script-made click ignored |
| Firefox                                                                      | `web-ext lint` of the Firefox build: 0 errors, 0 warnings (in CI). **No Firefox runtime E2E**: Playwright can't load Firefox extensions and no Firefox driver is available here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Real send through the relay Worker** (`scripts/live-relay-check.ts`)       | Worker running in **workerd** (`wrangler dev`, real `cloudflare:sockets`) → real SMTP (Ethereal, STARTTLS + AUTH) → message **arrived** with the custom From, Message-ID, In-Reply-To, UTF-8 headers and attachment, no Bcc; **IMAP APPEND** filed a copy in the server's real Sent folder (found by SPECIAL-USE) keeping the Bcc line. 17/17 checks                                                                                                                                                                                                                                                                                                                        |
| Reference relay on Cloudflare                                                | Deployed (`sendas-bridge-relay`); health, auth refusal and "no CORS for web pages" confirmed on the live URL. **Secrets not set** (the permission check blocked secret writes): a ready file is at `~/.config/sendas-bridge/reference-relay-secrets.json`, apply it with `wrangler secret bulk`                                                                                                                                                                                                                                                                                                                                                                             |
| Deploy-to-Cloudflare button                                                  | Prerequisites verified: a fresh copy of `apps/relay` (no workspace, no `.dev.vars`) installs with npm and `wrangler deploy --dry-run` bundles. **The button itself cannot work yet (repo is private) and a fresh-account run needs a second Cloudflare account**                                                                                                                                                                                                                                                                                                                                                                                                            |
| Lighthouse (live site, mobile, 6 pages)                                      | 100 / 100 / 100 / 100 (performance, accessibility, best practices, SEO)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Link check (33 pages, 1,875 internal links/assets, 49 external)              | clean; GitHub links to this repo are "pending" while it is private; GoDaddy's help site blocks bots (403)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### Could not be verified without Sagiv's real accounts

- **Real Gmail:** the selectors, the Message-ID lookup and the "Show original" URL, Ctrl/Cmd+Enter in real Gmail, multi-account `/u/N/` paths, light/dark picker styling in Gmail, pasted-image detection, the discard-draft button. (Fixtures only.)
- **Real Gmail IMAP APPEND** (needs a Gmail app password); it is verified against another IMAP server's Sent folder.
- **Chrome Web Store and AMO:** review, listing, store-signed install; the optional-host-permission prompt (the E2E build pre-grants hosts); Firefox runtime behaviour.
- **Real providers:** Resend / Postmark / SendGrid / Mailgun with real keys and domains; real cPanel/GoDaddy SMTP; real deliverability (SPF/DKIM/DMARC results in a recipient's Gmail).
- **Stripe:** nothing run (no keys); licence fulfilment not built.
- **Deploy-to-Cloudflare on a fresh account.**

## 12. Blockers that need Sagiv (not done by the agent)

1. **Chrome Web Store:** developer account ($5), screenshots, first submission/publish; optional API credentials for automation.
2. **Firefox AMO:** developer account + API key/secret; confirm the permanent add-on id `send-as@getsendas.com`.
3. **Domain** (`getsendas.com`; until the custom domain is attached the site runs on `sendas-bridge-web.pages.dev`), plus a real **support mailbox** (the privacy policy/footer show `support@getsendas.com`; the mailbox still has to exist).
4. **Real-Gmail QA** of the DOM adapter (agent had no Gmail session) and screenshots.
5. **Legal review** of privacy/terms (drafts, marked as such on the site).
6. **Billing go-live** (§6): Stripe account + running the setup script in test, then live; generate the licence key pair (keep the private key out of the repo); choose how licence keys are delivered/renewed (a, b or c); terms for the paid licence. Also: the GitHub repo is **private** by decision and stays private until you flip it: it is ready to be made public (no secrets in the tree or history, MIT licence in place) with `gh repo edit sagivo/send-as --visibility public --accept-visibility-change-consequences`. Note the git history contains the commit author email from your git config.
7. Did **not**: create a Google Cloud project/OAuth consent screen (not needed), publish to any store, buy anything.
