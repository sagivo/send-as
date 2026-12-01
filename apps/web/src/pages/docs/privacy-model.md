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

If you deploy the [relay](/docs/relay), it is a Worker in **your** Cloudflare account. It receives the message in transit and passes it to your SMTP server. It is stateless and keeps no logs of messages: the relay's configuration has Cloudflare's Worker logging (observability) turned **off**, and its code writes nothing to storage. Cloudflare, as your hosting provider, handles the traffic under its own terms, and you control Worker logging in your own account. The relay answers only requests that carry your relay secret, only sends as the addresses you listed, and with STARTTLS it stops before sending your SMTP password if the server doesn't offer it.

## What the extension can see in Gmail

To add the From picker and send, the extension runs on `mail.google.com` and reads the compose window you're using: recipients, subject and body of the message you're writing. It does not read your inbox or other messages. For the reply auto-select feature it looks at the conversation you're replying to, in your browser, and sends nothing about it anywhere.

## Extension permissions

The extension asks the browser for only two things up front: **storage** (to keep settings and your encrypted keys) and access to **`mail.google.com`** (to add the picker to compose). It requests access to your sending service, for example your relay's address or `api.resend.com`, **one site at a time** when you save an address, and the browser shows each prompt. It doesn't ask for tabs, cookies, browsing history or access to all sites, and it loads no remote code. The permission list is checked by an automated test and explained in the [store submission notes](https://github.com/sagivo/sendas-bridge/blob/main/store/permissions.md).

## Limits and risks

- **A compromised device or browser profile** can read what the extension can. The passphrase protects the stored key at rest, not while you're using it.
- **A forgotten passphrase can't be recovered** by anyone, including us. You would re-enter your keys.
- **A Gmail app password is broad:** Google describes it as a passcode that gives an app access to your Google Account, and in practice whoever holds it can read your **whole mailbox over IMAP**, not just Sent. That's why the default Sent copy (BCC plus a filter) needs no Gmail credential, IMAP saving is opt-in, and the password is stored only as a secret on your own Worker. Google also says app passwords aren't available with security-key-only 2-Step Verification, on work or school accounts, or with Advanced Protection.
- **Use app passwords, not your main password,** for SMTP too, wherever the provider offers them ([presets](/docs/smtp-presets)).
- **Your provider sees your mail.** That's inherent in sending through it. We add no one else.
- **Gmail can change** its page and break the extension. It then stops hooking in and Gmail sends normally.
- **A malicious update** to an open-source extension is a real risk for any extension. The code is public (MIT), releases are on GitHub, and you can review it or build it yourself.

## How to verify it

The extension and relay source are in the [GitHub repository](https://github.com/sagivo/sendas-bridge). Check the extension's network requests in your browser's developer tools: you should only see calls to your own provider or relay.
