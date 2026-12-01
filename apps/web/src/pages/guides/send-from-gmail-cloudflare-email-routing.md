---
layout: ../../layouts/GuideLayout.astro
title: Send from Gmail with Cloudflare Email Routing after January 2027
crumb: Cloudflare Email Routing
description: Cloudflare Email Routing forwards mail but cannot send it. Here is what to pair it with so you can keep replying from you@yourbiz.com in Gmail, and the one SPF record rule that breaks routing if you ignore it.
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Can Cloudflare Email Routing send email?"
    a: "No. Cloudflare's docs describe Email Routing as handling incoming mail (processing it with Workers or forwarding it to destination addresses). Cloudflare's separate Email Sending product, currently in beta, sends outbound mail."
  - q: "Can I have two SPF records?"
    a: "No. A domain must have only one SPF record. If you add a sending provider, merge its include into the existing record that Email Routing created (which contains include:_spf.mx.cloudflare.net) instead of adding a second one."
---

Cloudflare Email Routing is the most popular free way to receive `you@yourbiz.com` in Gmail, and the reason many people used Gmail's “Send mail as” (Routing has no way to send). After January 2027 you need a different way to send. The full step-by-step is in our [Cloudflare setup guide](/help/cloudflare); this page covers the decisions and the pitfalls.

## What Routing does and doesn't do

Per [Cloudflare's docs](https://developers.cloudflare.com/email-routing/) (checked 2026-12-01), Email Routing "processes incoming emails with Workers or forwards them to destination addresses." It does not send. Cloudflare's **Email Sending** is a separate, outbound product that was labelled **beta** when we checked. It works with the Workers Free and Paid plans, but per its docs free accounts can send only to verified destination addresses; sending to any other recipient requires Workers Paid. It can send through a Workers binding, a REST API or authenticated SMTP. SendAs Bridge doesn't have a ready-made integration for it yet.

## What to pair it with

| Outbound option                         | How SendAs Bridge uses it                                                  |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Resend, Postmark, SendGrid, Mailgun     | Directly from the browser with your API key; no relay                      |
| Brevo, SMTP2GO, Mailjet, a mailbox host | Through the [relay you deploy to your own Cloudflare account](/docs/relay) |
| Cloudflare Email Sending                | Not built in yet. Its SMTP access might work through the relay; untested   |

Don't keep using `smtp.gmail.com` as the SMTP server behind a Gmail “Send mail as” entry after January: that entry stops working.

## The SPF rule that bites

When you turned on Email Routing, Cloudflare published `v=spf1 include:_spf.mx.cloudflare.net ~all`. Adding your outbound provider means editing that **one** record, for example:

```text
v=spf1 include:_spf.mx.cloudflare.net include:spf.your-provider.example ~all
```

- **Never add a second SPF record.** A domain must not have more than one; with two, receivers return a permanent error ([RFC 7208 §3.2](https://www.rfc-editor.org/rfc/rfc7208#section-3.2)), and Cloudflare's troubleshooting says to ensure only one exists.
- **Stay within 10 DNS lookups.** `include`, `a`, `mx`, `ptr` and `exists` count ([RFC 7208 §4.6.4](https://www.rfc-editor.org/rfc/rfc7208#section-4.6.4)). Remove includes you don't use.
- **Use the include your provider documents**, then run the extension's **Check SPF / DKIM / DMARC**.

## Receiving keeps working

Routing is unchanged by Google's announcement: [forwarding keeps working](/guides/which-gmail-aliases-survive). Leave it as it is.

## Next steps

1. [Cloudflare Email Routing setup guide](/help/cloudflare) for the full flow.
2. [Free SMTP/email providers compared](/guides/free-smtp-for-your-domain).
3. [Where to file the Sent copy](/guides/file-a-sent-copy-in-gmail).

## Sources

Checked 2026-12-01: [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/) · [Cloudflare Email Routing DNS records](https://developers.cloudflare.com/email-routing/setup/email-routing-dns-records/) · [Cloudflare Email Service](https://developers.cloudflare.com/email-service/) · [RFC 7208](https://www.rfc-editor.org/rfc/rfc7208).
