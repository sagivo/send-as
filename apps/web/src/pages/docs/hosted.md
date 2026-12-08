---
layout: ../../layouts/GuideLayout.astro
title: The Send As relay
crumb: Send As relay
description: The easy default. Sign in with Google, add the DNS records for your domain, and Send As sends for you. $10 per address per month. What we store and what we don't.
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
2. **Choose your addresses**: enter each custom domain address (`you@yourbiz.com`, `sales@yourbiz.com`, etc.) and the name people see. Add or remove as many as you like; the page shows how many you've chosen and the monthly total.
3. **Subscribe**: pay on Stripe for that number of addresses ($10 per address per month, billed monthly, cancel any time). There's no free plan. You come straight back to the same page.
4. **Verify your domains**: only once your payment has gone through do we set up your domains with our email provider. For each domain we then show the DNS records to add at your domain host (see [below](#adding-the-dns-records)), with copy buttons for both Name and Value, and check them automatically. Addresses start sending as soon as their domain is verified. Waiting on DNS? You can install the extension in the meantime and come back to finish.
5. **Install the extension** ([how](/install)), click its icon and choose **Sign in with Google** with the same account. Once you're signed in, the first time it asks for a **passphrase**, which encrypts your sign-in on that computer (we can't reset it). Your addresses appear by themselves.
6. Open Gmail, start a message and pick your address in the new **From** bar.

## Managing your addresses

Once you've subscribed, [your account](/app) opens on your dashboard every time you sign in. Until everything is ready, a **Finish setting up** checklist at the top shows what's left (verify your domains, install the extension). The navigation on the left (a row of tabs on a phone) has five sections: **Addresses**, **Domains**, **Archived**, **Extension** and **Billing**. Adding and removing addresses happens only there:

- **Addresses.** Every address that's on your plan, with its status (**Ready** or **DNS needed**).
- **Add address** (the button at the top of the dashboard). Enter it and review the price: you're charged the prorated part of the current billing period to the card on file, and your monthly total goes up by $10 from the next renewal. If its domain is already verified it works straight away; otherwise the **Domains** tab opens with its DNS records.
- **Remove an address.** There's **no refund or credit**. It moves to **Archived** straight away, but keeps working until your next renewal, and that renewal covers one address fewer. Until then you can choose **Keep** on it at no charge. After that, **Add again** buys it back as a new address. Your last address can't be removed; cancel your plan in Stripe instead.
- **Change the display name** with **Edit**, free.
- **Domains.** Each domain and whether it's verified. **Set up DNS** on a waiting domain shows its records, checked automatically. **Remove** on a domain moves it and all its addresses to **Archived**, the same way as removing an address.
- **Archived.** Addresses and domains you've removed, so they're out of the way but not lost. Ones still working until renewal show **Keep**; ones that have ended show **Add again**.
- **Extension.** Step-by-step install for Chrome or Firefox, and how to log in to it.
- **Billing.** Your plan, monthly total, next renewal date and the card on file. **Manage billing in Stripe** opens Stripe's billing page for invoices and receipts, changing your card, or cancelling at the end of the period. The number of addresses can't be changed there, only on your dashboard.

The extension picks up changes within a few minutes, or right away when you click its icon.

Want to run everything yourself instead? Read the [manual setup guide](/docs/manual).

## Adding the DNS records

Add the records exactly as shown, at the company where you manage your domain's DNS (often where you bought the domain: GoDaddy, Namecheap, Cloudflare, or your hosting panel's **Zone editor**). The account page works out who that is from your domain's nameservers (a DNS-over-HTTPS lookup from your browser) and gives you a button that opens that host's DNS settings, plus tips for its quirks. If the guess is wrong, or it can't tell, pick your host from the list. For Cloudflare, Amazon Route 53 and Hetzner you can also download or copy a **zone file** and import every record at once. Otherwise, copy each **Name** and **Value** with the copy buttons. Some DNS hosts add your domain to the name automatically: if the name already ends in your domain and the host appends it again, enter only the part before your domain. Changes usually show up within minutes but can take a few hours. The page keeps checking while it's open, and you can come back any time.

## Price

$10 per send-as address per month, for as many addresses as you like. You pay on [your account page](/app) through Stripe, for the number of addresses you set up. Add or remove addresses on your dashboard; change your card or cancel in Stripe from there.

## What we store

- Your Google account email and its Google ID, to know who you are.
- The domains you verified, and the addresses you set up with their display names (billing counts these).
- Your subscription state.

We do **not** store your messages, recipients or subject lines, and we keep no logs of them. A message passes through our relay to our email provider to be delivered; that is the one time it leaves your browser through a server we run.

## Prefer nothing to go through us?

Follow the [manual setup guide](/docs/manual) (the extension's **Set it up manually** button opens it): your own [relay](/docs/relay), or an API key for Resend, Postmark, SendGrid or Mailgun. Those need no account and make no request to Send As.

## Limits

Up to 50 recipients and 500 messages per day per account. Sent copies in Gmail use the BCC filter ([how](/docs/gmail-filter)); the IMAP Sent-folder option only works with your own relay.
