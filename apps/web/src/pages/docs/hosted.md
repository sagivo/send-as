---
layout: ../../layouts/GuideLayout.astro
title: The Send As relay
crumb: Send As relay
description: The easy default. Sign in with Google, add the DNS records for your domain, and Send As sends for you. $5 per address per month. What we store and what we don't.
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
---

The Send As relay is the default way to send. You don't deploy anything and you don't need an API key.

## Set it up

1. Click the Send As icon and choose **Log in with Google**. Google tells us which account you are. We don't get access to your Gmail.
2. Choose a **passphrase**. It encrypts your sign-in in this browser. We can't reset it.
3. Choose **how many addresses** you want. Each is $5 a month, for example `you@yourbiz.com` and `sales@yourbiz.com` are two.
4. Pay on Stripe. When you finish you come straight back to the same page.
5. For each address, enter it and your display name. The first time for a domain, Send As shows the DNS records to add at your domain host and checks them automatically until they pass.
6. Choose **Send me a test**, then open Gmail and pick your address in the new **From** bar.

Want to run everything yourself instead? Choose **Set it up manually** in the extension, or read the [manual setup guide](/docs/manual).

## Price

$5 per send-as address per month, for as many addresses as you like. Billing isn't live yet, so it is free for now. When it opens, you'll subscribe from Send As settings and pay through Stripe.

## What we store

- Your Google account email and its Google ID, to know who you are.
- The domains you verified, and the addresses you have sent as (to count them for billing).
- Your subscription state.

We do **not** store your messages, recipients or subject lines, and we keep no logs of them. A message passes through our relay to our email provider to be delivered; that is the one time it leaves your browser through a server we run.

## Prefer nothing to go through us?

Choose **Set it up manually** in the extension and follow the [manual setup guide](/docs/manual): your own [relay](/docs/relay), or an API key for Resend, Postmark, SendGrid or Mailgun. Those need no account and make no request to Send As.

## Limits

Up to 50 recipients and 500 messages per day per account. Sent copies in Gmail use the BCC filter ([how](/docs/gmail-filter)); the IMAP Sent-folder option only works with your own relay.
