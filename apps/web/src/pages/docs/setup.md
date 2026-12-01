---
layout: ../../layouts/GuideLayout.astro
title: "Setup guide: send as your own address in about 5 minutes"
crumb: Setup guide
description: Install the extension, choose how to send (an email API key or your own relay), check SPF, DKIM and DMARC, create the Gmail filter, and send a test message.
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
---

This is the whole setup. Nothing here involves creating an account with us: you configure the extension in your browser and, for SMTP hosts, a relay in your own Cloudflare account.

## Before you start

- The extension is [installed](/install) and you've opened its settings.
- Incoming mail for `you@yourbiz.com` already forwards to your Gmail address (cPanel, GoDaddy and Cloudflare Email Routing all do this; see the [host guides](/help)). Receiving isn't changing.
- You know how your address sends mail: through an **email API provider** (Resend, Postmark, SendGrid, Mailgun) or through an **SMTP server** (cPanel, GoDaddy and most web hosts).

## 1. Choose how to send

| If your address sends through…               | Use                              | You need                                             |
| -------------------------------------------- | -------------------------------- | ---------------------------------------------------- |
| Resend, Postmark, SendGrid or Mailgun        | **Direct send** from the browser | The provider's API key and a verified sending domain |
| cPanel, GoDaddy, Namecheap, any host's SMTP  | **Your own relay**               | A free Cloudflare account and your SMTP login        |
| Cloudflare Email Routing only (receive-only) | Pair it with a provider above    | An account at one of those providers                 |

Not sure? If your host gave you an "SMTP server" and a mailbox password, you want the relay. If a provider gave you an API key, you want direct send.

### Option A: direct send with an API key

1. In your provider's dashboard, add and verify your domain (this is where you add its SPF and DKIM records) and create an **API key** with permission to send.
2. In the extension settings, add an address, enter `you@yourbiz.com`, choose the provider and paste the key.
3. Choose a **passphrase**. The extension encrypts your key with it (AES-256-GCM) and stores it only in your browser. We can't recover a forgotten passphrase; you'd re-enter your keys.
4. Use **Test connection**. The extension calls your provider directly and reports any error plainly.

### Option B: your own relay for SMTP hosts

1. Open [Deploy your own relay](/docs/relay) and press the **Deploy to Cloudflare** button. It copies the open-source relay into **your** Cloudflare account.
2. Fill in the settings (your SMTP host, port, login and a relay secret). The full list is in the [relay docs](/docs/relay#settings-and-secrets).
3. In the extension, add an address, choose **Own relay**, and enter your relay's URL (it ends in `workers.dev`) and the relay secret.
4. Use **Test connection**. The extension asks your relay to log in to your SMTP server without sending anything.

## 2. Check your domain (SPF, DKIM, DMARC)

The extension looks up your domain's DNS over HTTPS from your browser and reports:

- **SPF:** a single TXT record that authorizes the servers that send your mail.
- **DKIM:** a signing key published by your provider. We try common selector names and you can enter yours.
- **DMARC:** a policy record at `_dmarc.yourbiz.com`. Start with `p=none` and tighten once SPF and DKIM pass.

Fix anything marked red before relying on the address: without these, Gmail and others may spam-folder or reject your mail. The results are advice; you can still send.

## 3. Create the Gmail filter

By default the extension also BCCs each message to your Gmail address so a copy exists in Gmail. A one-time filter files that copy under a label instead of your inbox. The [Gmail filter guide](/docs/gmail-filter) has the exact steps; it takes a minute.

## 4. Send a test

1. In Gmail, start a new message. A **From** picker appears above the recipients.
2. Choose `you@yourbiz.com`, send a message to another address you own, and check that it arrives and shows your domain.
3. Check that the copy appears under your label in Gmail.

If anything fails, the extension shows the provider's error and offers **Send with Gmail instead** as a fallback. When replying, the picker preselects the address the conversation was originally sent to.

## What isn't supported yet

Attachments (planned), mobile apps, and Outlook.com sign-in. If Gmail's page changes in a way the extension can't handle, it stops hooking in and Gmail sends normally.
