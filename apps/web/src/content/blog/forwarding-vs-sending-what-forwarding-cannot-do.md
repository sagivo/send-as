---
title: "Email Forwarding vs Sending: What Forwarding Can't Do"
description: "Can you send email with email forwarding? No, it only receives. Learn why Cloudflare Email Routing can't send and what to pair it with after January 2027."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Setup"]
faqs:
  - q: "Can I send email with email forwarding?"
    a: "No. Forwarding only passes incoming mail to another inbox. To send as your domain address you need something that actually sends, such as a mailbox host, an email API provider or Google Workspace."
  - q: "Can Cloudflare Email Routing send email?"
    a: "No. Cloudflare describes Email Routing as processing incoming mail with Workers or forwarding it to destination addresses. Cloudflare has a separate Email Sending product that was labelled beta when we checked on 2026-12-01."
  - q: "Can I have two SPF records on one domain?"
    a: "No. A domain must have only one SPF record. When you add a sending provider, merge its include into your existing record, which for Cloudflare Email Routing contains include:_spf.mx.cloudflare.net, instead of adding a second record."
  - q: "Does forwarding to Gmail still work after January 2027?"
    a: "Yes. Google's notice says forwarding mail from a third-party account to Gmail is unchanged. What ends is Gmail's Send as for third-party addresses, so replying as your domain needs a new route."
related: ["forward-custom-domain-email-to-gmail", "what-is-an-smtp-relay", "gmail-send-as-alternatives-2027"]
---

No, you cannot send email with email forwarding. Forwarding only takes mail sent to `you@yourbiz.com` and passes it on to another inbox such as Gmail. It cannot send a message from that address. Until now Gmail's "Send mail as" filled that gap, and [Google is removing it](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses in January 2027.

## What is the difference between receiving and sending?

Receiving and sending are two separate jobs with separate systems.

|                      | Receiving                     | Sending                         |
| -------------------- | ----------------------------- | ------------------------------- |
| What it does         | Accepts mail addressed to you | Delivers mail you write         |
| DNS records involved | MX                            | SPF, DKIM, DMARC                |
| What forwarding does | Passes it to another inbox    | Nothing                         |
| Needs a login        | No                            | Yes, a mailbox login or API key |
| Who can break it     | Your host or router           | Your sending provider           |

A forwarder is like a mail redirect at the post office. It tells the carrier where to deliver letters. It does not give you a pen or a stamp.

## Why can't Cloudflare Email Routing send?

Per [Cloudflare's docs](https://developers.cloudflare.com/email-routing/) (checked 2026-12-01), Email Routing "processes incoming emails with Workers or forwards them to destination addresses." It handles incoming mail only.

Cloudflare has a separate Email Sending product for outbound mail. It was labelled beta when we checked, and its docs say free accounts can send only to verified destination addresses, while other recipients need Workers Paid. Check Cloudflare's page for current terms.

## What did Gmail's Send mail as do for forwarding users?

Many people set up forwarding for free and then told Gmail to send as that address through an SMTP server. It looked like one seamless mailbox. After January 2027, Google's notice says "Send as" for third-party accounts is removed, while forwarding into Gmail still works. So you receive as before, but replies need another route. See our [timeline](/blog/gmail-send-as-shutdown-timeline).

## What do you pair with forwarding?

Pick one place that actually sends:

| Pair forwarding with                                | Notes                                                                   |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| A mailbox at your host (cPanel, GoDaddy and others) | Reply in that host's webmail or a desktop client                        |
| Resend, Postmark, SendGrid or Mailgun               | Sending APIs connected through a tool such as Send As                   |
| Brevo, SMTP2GO, Mailjet or a mailbox host over SMTP | Through a relay in your own Cloudflare account                          |
| Google Workspace                                    | A real mailbox on your domain; paid per user, see Google's pricing page |

[Send As](/install) is an open-source extension that adds a From picker to Gmail and sends through the API providers or relay above. It works in desktop Chrome and Firefox only. It is not affiliated with Google. For the full list of choices, see [Gmail send as alternatives](/blog/gmail-send-as-alternatives-2027). For the Cloudflare route in detail, read [send from Gmail with Cloudflare Email Routing](/guides/send-from-gmail-cloudflare-email-routing).

## The SPF record rule that breaks forwarding

When you turned on Email Routing, Cloudflare published an SPF record like `v=spf1 include:_spf.mx.cloudflare.net ~all`. When you add a sending provider, edit that one record instead of adding another:

```text
v=spf1 include:_spf.mx.cloudflare.net include:spf.your-provider.example ~all
```

- **Never add a second SPF record.** A domain must not have more than one; receivers return a permanent error when there are two ([RFC 7208 section 3.2](https://www.rfc-editor.org/rfc/rfc7208#section-3.2)).
- **Stay within 10 DNS lookups.** `include`, `a`, `mx`, `ptr` and `exists` count. Remove includes you no longer use.
- **Use the include your provider documents,** then test a message to another address you own.

Never keep using `smtp.gmail.com` as the SMTP behind a Gmail "Send mail as" entry after January: that entry stops working.

## Should you change your forwarding?

No. Forwarding into Gmail is unchanged by Google's announcement, so leave it as it is. Only add a sending route beside it. If you want to understand how other aliases fare, see [which Gmail aliases survive](/guides/which-gmail-aliases-survive).

## A simple test plan

1. Send a message from another account to `you@yourbiz.com` and confirm it arrives in Gmail.
2. Set up your chosen sending route.
3. Send from your domain address to a different Gmail you own.
4. Open Show original and look for SPF, DKIM and DMARC passing.
5. Reply to the message and confirm the thread looks right.

## Common questions about forwarders

**Is a forwarder the same as a mailbox?** No. A mailbox stores mail and lets you log in and send. A forwarder stores nothing; it relays each incoming message to another address.

**Will replies look like they came from my domain?** Only if something sends them as your domain. Without that, a reply goes out from the address you are logged in as, usually your Gmail address.

**Does it matter that I never log in anywhere?** It does for sending: a sending route needs a login, an API key or SMTP credentials from a provider that is allowed to send for your domain.

## What to do next

Decide which sender sits beside your forwarder. If you want to stay in Gmail on desktop, the [setup guide](/docs/setup) walks through the extension route, and the [Cloudflare setup guide](/help/cloudflare) covers Routing end to end. If you would rather not add anything, use your host's webmail or move to Workspace.
