---
layout: ../../layouts/GuideLayout.astro
title: Billing and licence keys
crumb: Licence
description: Send As costs $10 per send-as address per month, for as many addresses as you need. How the licence key works, how to change the number of addresses, and what we do and don't see. Billing isn't live yet.
parent:
  name: Docs
  path: /docs
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "How much does Send As cost?"
    a: "$10 per send-as address per month, for as many addresses as you need: three addresses are $30 a month, ten are $100. Billing isn't live yet, so every feature works without a licence during the beta."
  - q: "What is a licence key?"
    a: "A small signed token that says how many addresses you've paid for and until when. The extension checks it on your device. It contains no email address and no mail data, and checking it makes no network request."
---

> **Billing isn't live yet.** Nothing can be purchased today, and every feature works without a licence while Send As is in beta. This page describes how it will work so you can plan.

## The price

**$10 per send-as address per month**, with no limit on the number of addresses. You pay for the addresses you use:

| Addresses | Per month |
| --------- | --------- |
| 1         | $10       |
| 3         | $30       |
| 5         | $50       |
| 10        | $100      |

There is no free tier and no flat team plan: one simple price. The code is open source (MIT), so you can always read, build and run it yourself. The licence pays for the store-built extension, updates and support.

## How it will work

1. **Buy.** A Stripe checkout lets you choose how many addresses (the quantity), then you pay monthly.
2. **Get a key.** You receive a licence key for that number of addresses.
3. **Paste it.** In the extension's settings, under **Billing and licence**, paste the key. It is verified on your device with a public key built into the extension.
4. **Change the number.** In Stripe's customer portal you can raise or lower the quantity, update your card, or cancel at the end of the period. Paste the new key afterwards.

If a licence lapses, sending keeps working for a few days (a grace period) so a late renewal doesn't interrupt your mail. After that, sending from custom addresses stops until you renew; Gmail's own sending is never affected. If you have more addresses than your licence covers, the oldest addresses (the ones you added first) stay active.

## What we see

- **Stripe** handles your payment details and email address under its own privacy policy. We receive your email address and the number of addresses, to issue the key.
- **Your mail and credentials:** never. Billing is separate from sending. The licence key is not linked to any message, address or credential, and checking it makes no network request. See the [privacy model](/docs/privacy-model).
- **Nothing in the extension talks to us**, with or without a licence.

## Not decided or not built yet

- How keys are delivered and renewed each month (by email after checkout, or issued by hand at first) is not built. This page will be updated when billing opens.
- Send As is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/); the Chrome Web Store listing isn't live yet. See [install](/install).

Questions about pricing? See the [pricing page](/pricing).
