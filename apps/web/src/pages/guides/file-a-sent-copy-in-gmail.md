---
layout: ../../layouts/GuideLayout.astro
title: How to keep a Sent copy in Gmail when you send as another address
crumb: Sent copy in Gmail
description: "Compare the three ways SendAs Bridge can file a copy of what you send: BCC to yourself with a Gmail filter, IMAP save into the real Sent folder, or no copy. With the trade-offs and the filter steps."
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Why doesn't Gmail show messages I send as my custom address?"
    a: "Because the message goes out through your own email provider, not through Gmail, Gmail never sees it. A copy has to be added to Gmail some other way."
  - q: "Which Sent-copy mode should I use?"
    a: "BCC to yourself plus a one-time filter is the default and recommended: it needs no Gmail credential. IMAP save gives you a real Sent Mail copy but needs a Gmail app password, which grants IMAP access to your whole mailbox."
  - q: "Can everyone create a Gmail app password?"
    a: "No. Google says app passwords need 2-Step Verification and may not be available if 2-Step Verification uses only security keys, for work or school accounts, or with Advanced Protection."
---

When you send as `you@yourbiz.com` through your own provider, Gmail never sees the message, so nothing lands in Gmail's **Sent** folder. SendAs Bridge lets you choose how to keep a copy. You choose per address in the extension's settings.

## The three modes

|                                        | **1. BCC + filter** (default)                                                                               | **2. IMAP save** (opt-in)                                                                   | **3. No copy**           |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------ |
| How                                    | The message is also sent to your own Gmail address as a BCC. A one-time Gmail filter files it under a label | Your own [relay](/docs/relay) adds the message to Gmail's Sent folder over IMAP             | Nothing is kept in Gmail |
| Needs a Gmail credential               | **No**                                                                                                      | Yes: a Gmail **app password** stored as a secret on your own Worker                         | No                       |
| Lands in                               | A label of your choice, marked read, skipping the inbox                                                     | The real **Sent Mail** folder                                                               | Nowhere                  |
| Works for                              | Everyone                                                                                                    | Needs 2-Step Verification; may be unavailable for some accounts                             | Everyone                 |
| Works with                             | Direct API providers and the relay                                                                          | The relay only                                                                              | All                      |
| Extra recipient on your provider quota | Yes: counts as one more recipient with some providers, so check yours                                       | No                                                                                          | No                       |
| Who can see what                       | Nothing new                                                                                                 | The app password gives whoever holds it IMAP access to the **whole mailbox**, not just Sent | n/a                      |

We recommend mode 1. Use mode 2 only if you need the literal Sent Mail folder and accept the app-password trade-off.

## Mode 1: create the filter (about a minute)

Details are on the [Gmail filter page](/docs/gmail-filter). In short, in Gmail go to **Settings → See all settings → Filters and Blocked Addresses → Create a new filter** ([Google's steps](https://support.google.com/mail/answer/6579?hl=en)), then:

1. **From:** `you@yourbiz.com`.
2. Choose **Create filter**, then tick **Skip the Inbox**, **Mark as read** and **Apply the label** (create `Sent as you@yourbiz.com`).
3. Optionally tick **Never send it to Spam**.
4. Choose **Create filter**.

One filter per address. If you want a tighter match, BCC to a plus-address such as `you+sent@gmail.com` (type it as your Gmail address in the extension) and filter on `deliveredto:you+sent@gmail.com`, so the filter can't catch other mail from the same sender address.

## Mode 2: IMAP save

1. Create a Gmail app password ([Google's page](https://support.google.com/accounts/answer/185833?hl=en)). Google says they're only available with **2-Step Verification** and may be missing if 2-Step uses **only security keys**, for **work or school** accounts, or with **Advanced Protection**.
2. Add `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` as secrets on your relay ([relay docs](/docs/relay#settings-and-secrets)).
3. In the extension choose **Save into Gmail's Sent folder**.

The extension keeps the BCC line on the filed copy, so you can see who was BCC'd. Revoke the app password in your Google account any time. It gives access to the whole mailbox, so treat it like a password.

## Which should I choose?

| If…                                                                          | Choose                                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| You want the simplest, least-privilege option                                | 1. BCC + filter                                                          |
| You need messages in the literal Sent folder, and can create an app password | 2. IMAP save                                                             |
| You only send occasionally and don't care about a copy                       | 3. No copy                                                               |
| You use a quota-limited free provider                                        | 1 may cost an extra recipient per message; consider 3, or a plus-address |

## Sources

Checked 2026-12-01: [Google: create a filter](https://support.google.com/mail/answer/6579?hl=en) · [Google: sign in with app passwords](https://support.google.com/accounts/answer/185833?hl=en).
