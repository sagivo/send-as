# Send As privacy policy

Canonical copy: https://getsendas.com/privacy (source: `apps/web/src/pages/privacy.md`). Updated December 1, 2026.

> **Draft, pending legal review.** This policy describes how the product is designed to work. It has not yet been reviewed by a lawyer and may change before public launch.

Send As is an open-source browser extension plus a static website. This policy covers both. The short version: **the extension collects nothing, and by default no mail passes through a server we run, unless you choose the optional Send As relay.** The [privacy model](/docs/privacy-model) explains the details and the limits.

## The browser extension

- **No data collection.** The extension has no backend, no accounts, no analytics and no telemetry. It doesn't send information about you, your mail or your usage to us or to anyone else except as described below.
- **What it stores, locally.** Your settings and your credentials (such as an email provider API key or your relay's secret) are stored in your browser's extension storage on your device. Secrets are encrypted with a passphrase you choose (AES-256-GCM, with a key derived using PBKDF2). We have no copy and can't recover a forgotten passphrase.
- **What it reads on Gmail.** On `mail.google.com` the extension reads the compose window you're using (recipients, subject, body, the From field) to add the From picker and to send the message you're writing. It doesn't read your inbox or other messages, and it uses no Gmail API. Google sign-in (identity only) is used only if you log in to the optional Send As relay.
- **Where messages go.** When you send from a custom address, the extension sends the message to the destination **you configured**: your email provider's API (such as Resend, Postmark, SendGrid or Mailgun), or a relay Worker running in your own Cloudflare account. Those services handle your message under their own terms. Messages go to servers operated by Send As only if you choose the optional Send As relay: then your message passes through our relay to our email provider, and we store your Google account email (from Google sign-in, identity only), your verified domains and your subscription state, but never message content or logs.
- **DNS checks.** The setup check queries public DNS over HTTPS (for example Cloudflare's resolver) for your domain's SPF, DKIM and DMARC records. Those queries contain your domain name and go to the DNS resolver, not to us.

## The relay (if you deploy one)

The relay is open-source software that you deploy to your own Cloudflare account. It runs under your control: your SMTP password and optional Gmail app password are secrets on your Worker, and the relay is stateless and keeps no message logs. We have no access to your Cloudflare account or your Worker. Cloudflare processes the traffic as your hosting provider under its own terms.

## This website

This website is static. Its account page (`/app`) is where you set up the optional Send As relay: it signs you in with Google (identity only) and keeps the resulting session token in your browser's local storage, and it talks only to our relay. That page loads no analytics or other third-party scripts. Payment happens on Stripe's own pages. If a PostHog key is configured, we collect anonymous page-view analytics about visits to the website only (pages viewed, referrer, basic device data), through a first-party proxy. It respects your browser's Do Not Track setting. We use no cookies beyond what analytics storage needs, and you can block it in your browser. Nothing from the extension is linked to website analytics.

If you email us, we receive your email address and message and use them only to reply.

## Billing (when it opens)

Billing isn't live. When it opens, a licence costs $10 per send-as address per month, paid through Stripe. Stripe collects your payment details and email address under its own policy; we receive your email address and the number of addresses so we can issue a licence key. The key is a signed token checked inside the extension: it contains no email address and no mail data, and checking it makes no network request. Billing never touches your messages or your credentials.

## Service providers

For the website: **Cloudflare** (hosting) and **PostHog** (analytics, only if configured). For sending, the providers **you** choose (your email provider, your SMTP host, Cloudflare for your relay, Gmail) are your own relationships.

## Your rights

Because the extension collects nothing, we hold nothing about you from it. For anything we hold (such as email you send us), depending on where you live you may have the right to access, correct, export or delete it. Email us to exercise these rights.

## Changes

If this policy changes materially, we'll update the date above and note it in the repository.

## Contact

Questions? Email [support@getsendas.com](mailto:support@getsendas.com).
