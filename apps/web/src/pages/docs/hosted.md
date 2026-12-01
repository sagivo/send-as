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

Everything except the Gmail part happens [on this website](/app):

1. **Sign in** with Google. Google tells us which account you are. We don't get access to your Gmail.
2. **Add your addresses**: enter each custom domain address (`you@yourbiz.com`, `sales@yourbiz.com`, etc.) and the name people see. The first time for a domain, we show the DNS records to add at your domain host (see [below](#adding-the-dns-records)) with copy buttons for both Name and Value, and check them automatically.
3. **Activate ($0 today with your welcome credit)**: confirm your plan on Stripe. Your first month is covered by a welcome credit ($0 due today; $5 per address per month after that, cancel any time). You come straight back to the same page. Addresses still waiting for DNS start sending as soon as their records are verified.
4. **Install the extension** ([how](/install)), click its icon and choose **Log in with Google** with the same account. The first time it asks for a **passphrase**, which encrypts your sign-in on that computer (we can't reset it). Your addresses appear by themselves.
5. Open Gmail, start a message and pick your address in the new **From** bar.

To add or remove addresses, change your plan, or cancel, go to [your account](/app). The extension picks up changes within a few minutes, or right away when you click its icon.

Want to run everything yourself instead? Read the [manual setup guide](/docs/manual).

## Adding the DNS records

Add the records exactly as shown, at the company where you manage your domain's DNS (often where you bought the domain: GoDaddy, Namecheap, Cloudflare, or your hosting panel's **Zone editor**). Copy each **Name** and **Value** with the copy buttons. Some DNS hosts add your domain to the name automatically: if the name already ends in your domain and the host appends it again, enter only the part before your domain. Changes usually show up within minutes but can take a few hours. The page keeps checking while it's open, and you can come back any time.

## Price

$5 per send-as address per month, for as many addresses as you like. You pay on [your account page](/app) through Stripe, for the number of addresses you set up, and change or cancel there.

## What we store

- Your Google account email and its Google ID, to know who you are.
- The domains you verified, and the addresses you set up with their display names (billing counts these).
- Your subscription state.

We do **not** store your messages, recipients or subject lines, and we keep no logs of them. A message passes through our relay to our email provider to be delivered; that is the one time it leaves your browser through a server we run.

## Prefer nothing to go through us?

Follow the [manual setup guide](/docs/manual) (the extension's **Set it up manually** button opens it): your own [relay](/docs/relay), or an API key for Resend, Postmark, SendGrid or Mailgun. Those need no account and make no request to Send As.

## Limits

Up to 50 recipients and 500 messages per day per account. Sent copies in Gmail use the BCC filter ([how](/docs/gmail-filter)); the IMAP Sent-folder option only works with your own relay.
