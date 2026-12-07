---
title: "Send As Extension Pricing: $10 Per Address Per Month"
description: "Send As extension pricing in full: $10 per send-as address per month, unlimited addresses, example costs for 1, 3 and 10 addresses. Billing is not live yet."
pubDate: 2026-12-01
tags: ["Product"]
faqs:
  - q: "How much does Send As cost?"
    a: "$10 per send-as address per month, for as many addresses as you need: three addresses are $30 a month and ten are $100. Billing isn't live yet, so nothing can be bought and there is no charge during the beta."
  - q: "Is there a free tier or a team plan?"
    a: "No. There is one price, with no free tier and no flat team plan. The code is open source under the MIT licence, so you can read, build and run it yourself. The paid licence covers the store-built extension, updates and support."
  - q: "Does the Send As licence need an account or an internet check?"
    a: "No. A licence is a signed key that the extension verifies on your device. It contains no email address or mail data, and checking it makes no network request. Payment itself is handled by Stripe."
  - q: "How do I compare Send As with Google Workspace on cost?"
    a: "Compare per address against per user, and add your own mail host and provider costs on the Send As side. Workspace is paid per user and Send As per send-as address, so the cheaper option depends on how many of each you need."
related:
  [
    "hosted-relay-vs-manual-setup",
    "do-you-need-google-workspace-for-custom-domain-email",
    "gmail-send-as-alternatives-2027",
  ]
---

Send As costs $10 per send-as address per month, with no limit on the number of addresses. Billing isn't live yet: nothing can be purchased today, and every feature works without a licence while Send As is in beta. This page explains what the price covers and how to work out your own total.

The question comes up because Google is [removing "Send as"](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses in January 2027, and people are weighing replacements. Our [pricing page](/pricing) shows the same numbers.

## What exactly is the price?

One price: **$10 per send-as address per month**. Under the hood it is a single recurring price multiplied by the number of addresses you send as. There is no free tier, no team plan and no cap on addresses. `you@yourbiz.com` and `sales@yourbiz.com` count as two.

## What does it cost for 1, 3 or 10 addresses?

Simple multiplication:

| Send-as addresses | Per month | Per year (12 months) |
| ----------------- | --------- | -------------------- |
| 1                 | $10       | $120                 |
| 3                 | $30       | $360                 |
| 10                | $100      | $1,200               |

Annual figures are just twelve times the monthly price, shown for budgeting. We haven't announced any annual plan or discount.

## What does the payment cover?

The code is open source (MIT). You can always read it, build it and run it yourself. The licence pays for the store-built extension, updates and support. Gmail can change its page and break the picker, so updates are part of the real cost of keeping this working.

## How will the licence work?

According to the [licence docs](/docs/licence):

1. You buy through Stripe and choose how many addresses.
2. You receive a licence key for that number.
3. You paste the key in the extension's settings under **Billing and licence**.
4. To change the number, use Stripe's customer portal and paste the new key.

The key is a small signed token. The extension verifies it on your device with a public key built in. It holds no email address or mail data, and checking it makes no network request. If a licence lapses, sending keeps working for a few days as a grace period; after that, sending from custom addresses stops until you renew. Gmail's own sending is never affected.

Some details aren't built yet, such as how keys are delivered and renewed each month. The docs say they will be updated when billing opens.

## Where does the hosted relay fit in?

The [hosted Send As relay](/docs/hosted) is the route where we send for you, with Google sign-in and DNS records instead of a provider key. It uses the same $10 per address per month. Hosted addresses never use up a local licence. The privacy trade-off and the manual alternatives are compared in [hosted vs manual setup](/blog/hosted-relay-vs-manual-setup).

## What stays free, and what doesn't?

Be careful here, because it is easy to overstate.

- **Free today:** everything, during the beta, with no licence needed.
- **Free always:** the open-source code. You can build and run your own copy.
- **No account for the self-run routes:** your own provider key or your own relay need no account with us and make no request to us. Neither does a licence: it is checked offline.
- **Not free:** your own providers. Resend, Postmark, SendGrid or Mailgun, your mail host and Cloudflare have their own prices and limits ([free tiers, dated](/guides/free-smtp-for-your-domain)). We don't set those.

We haven't announced a free route that skips the licence once billing is live, so don't assume one.

## How does it compare with Google Workspace on cost?

Don't compare two headline numbers. The units differ, so compare totals for your case:

| Question                                      | Send As                                                                  | Google Workspace        |
| --------------------------------------------- | ------------------------------------------------------------------------ | ----------------------- |
| What is the unit?                             | A send-as address                                                        | A user (mailbox)        |
| What do you pay for?                          | The licence ($10 per address per month), plus any provider or host costs | Google's per-user price |
| Who hosts your mailbox?                       | You keep your current host                                               | Google                  |
| Includes mobile, scheduled send, admin tools? | No ([limits](/docs/limits))                                              | Yes                     |

To compare: count how many addresses you send as and how many people need a mailbox, then price each side from the vendors' current pages. We aren't quoting Google's prices here; our [Workspace comparison](/guides/google-workspace-vs-sendas) gives a dated figure with its source. The broader question is in [do you need Google Workspace for custom-domain email](/blog/do-you-need-google-workspace-for-custom-domain-email).

## Is it worth paying?

Possibly, if you send as a few addresses from a desktop browser and want to keep a free Gmail. Probably not if you mostly use your phone, send large attachments or need scheduled send; there, the [limits](/docs/limits) point to other tools. The [alternatives post](/blog/gmail-send-as-alternatives-2027) compares them.

## How do I budget if I add addresses later?

Each added address adds $10 a month, and removing one lowers the total. Stripe's customer portal is how you change the quantity, as the licence docs describe. Think of it per address, not per person: one person who sends as three aliases is three addresses.

## Why per address and not per user?

The product is built around send-as addresses: each one is a sender with its own configuration and DNS setup. A per-address price means one person with a single business address pays $5, with no bundle sized for teams. We don't offer a team plan.

## What to do next

Billing is not live, so you can try Send As now at no charge. Read the [licence docs](/docs/licence) for the plan, then install it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) or, in Chrome, [from GitHub](/install), and follow [the setup guide](/docs/setup).
