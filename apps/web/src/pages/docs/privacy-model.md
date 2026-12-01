---
layout: ../../layouts/GuideLayout.astro
title: "Privacy model: what we see, what your relay sees"
crumb: Privacy model
description: SendAs Bridge has no backend, no accounts and no Google permissions. Here is exactly where your credentials and messages go, and what we can't protect you from.
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
---

SendAs Bridge is designed so that **we are not in the path**. This page is the threat model in plain language: who can see what, and where the limits are.

## What we see: nothing

- There is **no SendAs Bridge server**, account, database or hosted relay. The extension has no endpoint of ours to call.
- The extension has **no analytics and no telemetry**.
- We use **no Google sign-in and no Gmail API scopes**, so we can't read your mailbox.
- This website is static. The only analytics are on the marketing site, and only if a key is configured.

## Where your data lives

| Data                                       | Where it lives                                                                        | Who can read it                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Your provider API key                      | Your browser, encrypted with your passphrase (AES-256-GCM, PBKDF2 600,000 iterations) | You (it is decrypted in memory while you use it)      |
| Extension settings                         | Your browser's extension storage                                                      | You, and other software running as you on your device |
| SMTP login and optional Gmail app password | Secrets on **your own** Cloudflare Worker                                             | Whoever can access your Cloudflare account            |
| The message you send                       | Passes from your browser to your provider (or your relay, then your SMTP server)      | Those parties, as with any email                      |

## What your relay sees

If you deploy the [relay](/docs/relay), it is a Worker in **your** Cloudflare account. It receives the message in transit and passes it to your SMTP server. It is stateless and keeps no logs of messages. Cloudflare, as your hosting provider, handles the traffic under its own terms, and you can enable or disable Cloudflare's own Worker logging in your account.

## What the extension can see in Gmail

To add the From picker and send, the extension runs on `mail.google.com` and reads the compose window you're using: recipients, subject and body of the message you're writing. It does not read your inbox or other messages. For the reply auto-select feature it looks at the conversation you're replying to, in your browser, and sends nothing about it anywhere.

## Limits and risks

- **A compromised device or browser profile** can read what the extension can. The passphrase protects the stored key at rest, not while you're using it.
- **A forgotten passphrase can't be recovered** by anyone, including us. You would re-enter your keys.
- **A Gmail app password is broad:** it lets whoever holds it read your whole mailbox over IMAP. That's why IMAP copying is optional and uses secrets in your own Worker.
- **Your provider sees your mail.** That's inherent in sending through it. We add no one else.
- **Gmail can change** its page and break the extension. It then stops hooking in and Gmail sends normally.
- **A malicious update** to an open-source extension is a real risk for any extension. The code is public (MIT), releases are on GitHub, and you can review it or build it yourself.

## How to verify it

The extension and relay source are in the [GitHub repository](https://github.com/sagivo/sendas-bridge). Check the extension's network requests in your browser's developer tools: you should only see calls to your own provider or relay.
