# CLAUDE.md

Send As: a browser extension (Chrome MV3 + Firefox) that adds a "From" picker to Gmail's compose window, a user-owned SMTP relay Worker, and a static Astro website. See PLAN.md for the architecture and decisions, README.md for setup.

## Commands

- `bun run dev` (`scripts/dev.ts`) — website :4321, relay :8788, licence :8789, hosted :8790, extension watcher. It finds a real Node (PATH, nvm, volta, fnm, Homebrew) for Wrangler and refuses to start without one. `bun run setup` once.
- `bun run typecheck` · `bun test` · `bun run build` — run all three before calling work done.
- `bun run test:e2e` — Playwright E2E (needs `cd e2e && bunx playwright install chromium` once). It uses the **E2E build** (`bun --filter @fast/extension build:e2e` → `dist/e2e`, which pre-grants hosts because Chrome's permission prompt can't be clicked). Never package or ship `dist/e2e`.
- `bun scripts/check-links.ts` — internal link check of `apps/web/dist` (runs in CI); `--external` also checks external links.
- `bun run package:extension` — store zips in `apps/extension/dist/`.
- `bun run format` — Prettier (Astro + Tailwind class sorting).

## Hard rules (privacy architecture)

- **Nothing goes through us, unless the user chooses the Send As relay.** The hosted relay (`apps/hosted`, the default, $10 per address per month) is the only server we operate and the only exception. Every other option (custom relay, Resend, Postmark, SendGrid, Mailgun) must keep working with no account and no request to us. No telemetry, ever. The relay stores accounts, verified domains and subscription state only; never message content, never logs (observability off, no `console.*`). The extension calls it only after the user logs in to it (to send, and to read the account's address list). Other network calls: the user's own provider/relay, and DNS-over-HTTPS. The hosted relay also asks a domain's DNS host for its Domain Connect settings (one-click DNS, below); that request carries only the zone name.
- **No Gmail API, no Gmail scopes.** Gmail is touched only through the compose DOM. Google sign-in (`openid email`, identity only, optional `identity` permission) exists solely for the Send As relay.
- **Secrets.** Extension secrets live only in the passphrase vault (`core/vault.ts`). SMTP/IMAP passwords exist only as secrets of the user's own relay Worker. Never log message content or credentials; never put secrets in the repo (`.dev.vars`, `.env` are gitignored).
- **Permissions stay minimal** (`storage` + `mail.google.com`; other origins optional, one at a time). `test/manifest.test.ts` enforces this; justify any change in `store/permissions.md`.
- Content scripts (Gmail pages) must never be able to unlock/lock the vault or read secrets (`background/handler.ts` enforces it). Only trusted (real user) clicks and keys may trigger a relayed send (`requireTrusted` in `content/controller.ts`).

## Pricing and licences

- **One price: $10 per send-as address per month, unlimited addresses** (Stripe: one recurring per-unit price, quantity = number of addresses). No free tier, no team plan, no welcome credit by default (`WELCOME_CREDIT_CENTS` is `"0"`; the admin gives credits per customer in the Stripe dashboard). Billing is **not live** (`BILLING_LIVE = false`); keep every price mention on the site, in docs, store listings and structured data consistent with this (`apps/web/src/config/pricing.ts` is the display source of truth).
- A licence (`core/licence.ts`) is a signed token verified **offline**: no email or mail data inside, no network request. Enforcement (`licensedSenders`) must stay off until `BILLING_LIVE` is true. The private signing key never goes in the repo or the extension (`scripts/licence.ts` refuses to write it inside the repo). `core/licence-sign.ts` is for scripts and tests only; never import it from an extension entry point.
- `scripts/stripe-setup.ts` uses test keys only unless `--live`; keep `scripts/lib/stripe-plan.ts` pure and tested.

## Runtime rules

- Bun is the package manager and script runner. Use `bun add`, `bun run`, `bunx` — never npm/pnpm/yarn.
- Wrangler must run on Node: call it as plain `wrangler` inside package scripts, never `bun --bun wrangler`. If `node` isn't on PATH, `bun run` silently substitutes Bun and `wrangler dev` answers every request with a 503 (the site shows "Couldn't reach Send As"); `scripts/dev.ts` guards against this.
- Astro runs with `bun --bun`. The web app pins TypeScript 6 (`astro check` doesn't support 7.0); the other packages use TypeScript 7.

## Architecture conventions

- **Gmail DOM isolation.** Only `apps/extension/src/gmail/` knows Gmail's markup: `selectors.ts` (all selectors, semantic hooks first, ordered fallbacks) and `compose.ts` (`ComposeHandle`). Everything else works against that interface. If a required anchor is missing the extension must fail open (no picker, Gmail's Send untouched) and report it via `health`. Update the fixtures in `apps/extension/test/fixtures/gmail.ts` with any selector change.
- **Transports** live in `apps/extension/src/core/transports/`: add a provider by implementing `Transport` (`origins`, `send`, `verify`), registering it in `index.ts`, adding a preset in `core/presets.ts`, and a request-shape test in `core/send.test.ts`. Declare its host origins so the options page can request them.
- **Website-first setup.** Everything that isn't local lives on the website's account page (`apps/web/src/pages/app.astro` + `src/lib/account/`): sign in → choose addresses → pay → DNS → install. Domains are registered with the provider only after payment has cleared (`mayRegisterDomains` in `apps/hosted/src/core.ts`). The extension only does the Gmail DOM, the popup login and the passphrase vault, and mirrors the account's addresses (`core/account.ts` `syncHosted`). Don't add billing or address management to the extension. `/app` loads no analytics (`analytics={false}`).
- **Hosted relay** (`apps/hosted`): Google ID token → signed session token (kept in the vault as the sender's secret); D1 for users/domains/addresses/subscriptions; sends through the upstream provider only from a verified domain owned by the user; billing server-side (`BILLING_ENFORCED` is on in production; `BILLING_LIVE` only gates local licences for non-hosted senders and stays off). Hosted senders never use up a local licence (`licensedSenders`).
- **One-click DNS (Domain Connect).** On the account page, if the zone's DNS host supports Domain Connect (Cloudflare, GoDaddy, IONOS…), the hosted relay returns a signed link (`POST /v1/domains/:domain/connect`, `apps/hosted/src/domain-connect.ts`) to the host's approval page with our records filled in; otherwise the page shows the usual records and host links. Only the hosted relay can do this (hosts block browser requests and the link must be signed). It is off until `DOMAIN_CONNECT_PRIVATE_KEY` is set (`scripts/domain-connect-key.ts` makes it and prints the public-key TXT records for `_dcpubkeyv1.getsendas.com`). The template `apps/hosted/domain-connect/getsendas.com.email.json` must be merged into github.com/Domain-Connect/Templates (and Cloudflare emailed) before the secret is set, and kept in step with the record names `templateValues` expects; anything that doesn't fit the template falls back to manual.
- **Relay** (`apps/relay`) must stay **self-contained** (no workspace imports): the Deploy to Cloudflare button clones only that directory. No storage bindings, observability off, no `console.*`. New secrets go in `.dev.vars.example` and `package.json` → `cloudflare.bindings` (descriptions shown on the deploy screen).
- **Idempotent sends.** Every send carries an `attemptId`; the background dedupes completed/in-flight attempts. Failures keep the compose open.
- **No DOM `innerHTML` in extension UI**: use `ui/dom.ts` `h()`; message bodies are data, never markup we insert.
- **Tests.** `bun test` from the root (unit). Browser E2E lives in `e2e/` as `*.e2e.ts` so `bun test` ignores it; it runs the real extension in Chromium against fixtures, mock HTTPS providers, a real SMTP sink and the real relay handler on Node sockets. When you change Gmail selectors, keep `apps/extension/test/fixtures/gmail.ts` and the E2E in sync. Extension DOM tests use happy-dom (`@happy-dom/global-registrator`, registered/unregistered inside the test file). Relay and SMTP/IMAP code are tested against in-memory fake servers (`apps/relay/test/fake-mail.ts`), never the network.
- **Copy & SEO.** Landing copy → `apps/web/src/config/landing.ts`; site, nav, footer → `apps/web/src/config/site.ts`; pricing display → `apps/web/src/config/pricing.ts`; brand → `packages/shared/src/brand.ts`. Every page goes through `BaseLayout` (title, description, canonical, OG, JSON-LD). Docs/help pages are Markdown in `apps/web/src/pages/{docs,help}`; keep their settings and secret names in sync with `apps/relay` and the options page.
- **Docs accuracy.** When you change the relay's secrets, ports, endpoints, or the extension's labels/flows, update `apps/web/src/pages/docs/*`, `help/*`, `store/*` and README together.

## Design system (website)

- Use the semantic color tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, `text-brand`, `border`, `bg-accent`, `text-success/warning/danger`…). No raw palette colors except purely illustrative bits (window-chrome dots, sample avatars). Text token pairs meet WCAG AA; check contrast if you change them.
- Component classes (in `global.css`): `btn btn-primary|btn-secondary|btn-ghost|btn-danger`, `btn-sm|btn-lg|btn-icon`, `input`, `label`, `card`, `badge`, `alert alert-*`, `link`, `eyebrow`, `container-page`, `prose-custom`. They're in the components layer: override with utilities, never put variants on them.
- Icons: `<Icon name="PascalCaseLucideName" />`. Touch first: 44px targets, compact only under `pointer-fine:`. Test at 390px wide in both themes.
- Astro 7's compiler rejects invalid HTML nesting and unclosed tags.
