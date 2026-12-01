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

**Don't delete your existing Gmail “Send mail as” entry yet.** Google says third-party “Send as” keeps working until January 2027 (though from Q3 to Q4 2026 Gmail may restrict new configurations). Keep it until the replacement has passed a real test, and don't keep `smtp.gmail.com` as the SMTP server behind it.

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
4. Press **Save**. The extension first runs **Test connection**, which calls your provider directly, and **the address is only saved if it passes**. Errors are reported plainly.

### Option B: your own relay for SMTP hosts

1. Open [Deploy your own relay](/docs/relay) and press the **Deploy to Cloudflare** button. It copies the open-source relay into **your** Cloudflare account.
2. Fill in the settings (your SMTP host, port, login and a relay secret). The full list is in the [relay docs](/docs/relay#settings-and-secrets); known-good values for many providers are in the [SMTP presets](/docs/smtp-presets). Use an **app password or SMTP key**, not your main mailbox password, whenever the provider offers one.
3. In the extension, add an address, choose **Own relay**, and enter your relay's URL (it ends in `workers.dev`) and the relay secret.
4. Press **Save**. The extension asks your relay to log in to your SMTP server (without sending anything), and the address is only saved if that **Test connection** passes.

## 2. Check your domain (SPF, DKIM, DMARC)

The extension looks up your domain's DNS over HTTPS from your browser and reports:

- **SPF:** a single TXT record that authorizes the servers that send your mail.
- **DKIM:** a signing key published by your provider. We try common selector names and you can enter yours.
- **DMARC:** a policy record at `_dmarc.yourbiz.com`. Start with `p=none` and tighten once SPF and DKIM pass.

Two rules to keep it healthy:

- **One SPF record per domain.** If you already have one (Cloudflare Email Routing adds `v=spf1 include:_spf.mx.cloudflare.net ~all`), edit it and **merge** your provider's `include:` into it. A second SPF record breaks both, and SPF may use at most 10 DNS lookups.
- **Start DMARC at `p=none`** with a `rua` address that receives reports, and tighten to `quarantine` once SPF and DKIM pass.

Fix anything marked red before relying on the address: without these, Gmail and others may spam-folder or reject your mail. The results are advice; you can still send.

## 3. Create the Gmail filter

By default the extension also BCCs each message to your Gmail address so a copy exists in Gmail. A one-time filter files that copy under a label instead of your inbox. The [Gmail filter guide](/docs/gmail-filter) has the exact steps; it takes a minute. For the alternatives (a real Sent Mail copy over IMAP, or no copy) and their trade-offs, see [keeping a Sent copy](/guides/file-a-sent-copy-in-gmail). Note that the BCC can count as one more recipient on a quota-limited provider.

## 4. Send a test

1. In Gmail, start a new message. A **From** picker appears above the recipients.
2. Choose `you@yourbiz.com`, send a message to an **unaffiliated address at a different provider** (not another address of your own domain), and check that it arrives and shows your domain.
3. In that inbox open the message's headers (in Gmail: **More → Show original**) and confirm **SPF, DKIM and DMARC** all say **PASS**.
4. Check that the copy appears under your label in Gmail.

If anything fails, the extension shows the provider's error and offers **Send with Gmail instead** as a fallback. When replying, the picker preselects the address the conversation was originally sent to.

**Attachments:** use the **Attach files** button in the picker bar (about 14 MB in total). Gmail's own paperclip attachments can't be read by the extension; if the message has them, the send is refused and you can press **Send with Gmail instead**.

**Threading:** replies try to stay in the same conversation by reading the original message's ID from Gmail's **Show original** in your own session. If it can't, it still sends and warns that the reply **may start a new thread**.

## What isn't supported yet

Mobile apps, scheduled/undo/confidential send, pasted images, and Outlook.com sign-in. If Gmail's page changes in a way the extension can't handle, it stops hooking in and Gmail sends normally. The full list, with numbers, is on the [limits](/docs/limits) page.
