---
layout: ../../layouts/GuideLayout.astro
title: Custom-domain email with a free Gmail, without Google Workspace
crumb: Custom domain without Workspace
description: "How to receive you@yourbiz.com in a free Gmail and keep sending from it after January 2027: forwarding for receiving, an outbound provider and SendAs Bridge for sending."
parent:
  name: Guides
  path: /guides
published: December 1, 2026
updated: December 1, 2026
faqs:
  - q: "Can I use a custom domain with a free Gmail account without Workspace?"
    a: "You can receive: forward your domain's mail to your Gmail. Sending as the custom address from Gmail stops working in January 2027, so you need an outbound provider plus a way to send from Gmail, such as a browser extension, or you send from the provider's own interface."
  - q: "What is the cheapest setup?"
    a: "Forwarding costs nothing with Cloudflare Email Routing or your host's forwarders. Outbound can be a free tier of an email provider. Check each provider's current free limits, and see our free SMTP guide for a dated table."
---

If you own a domain and use a **free Gmail** to read and answer its mail, January 2027 breaks the sending half. This guide shows how to assemble the pieces without paying for [Google Workspace](/guides/google-workspace-vs-sendasbridge), and where that setup is weaker.

## The three parts

| Part                | What you need                                               | Free options                                                                                                    |
| ------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Receive**         | Forward `you@yourbiz.com` to your Gmail address             | [Cloudflare Email Routing](/help/cloudflare) (forward-only); your host's forwarders; ImprovMX's free forwarding |
| **Send**            | An outbound email provider that can send as your domain     | Free tiers exist; see [free SMTP for your domain](/guides/free-smtp-for-your-domain)                            |
| **Send from Gmail** | Something that puts a From picker back into Gmail's compose | [SendAs Bridge](/install) (free, open source), or send from the provider's own interface                        |

Receiving is unchanged by Google: [forwarding keeps working](/guides/which-gmail-aliases-survive).

## Step by step

1. **Set up forwarding.** At your host or Cloudflare, forward `you@yourbiz.com` to your Gmail. Confirm it by emailing yourself.
2. **Pick an outbound provider.** An email API (Resend, Postmark, SendGrid, Mailgun) can be used straight from the extension with an API key. Anything with SMTP (Brevo, SMTP2GO, Mailjet, your host's mailboxes) uses a [relay you deploy to your own Cloudflare account](/docs/relay). Values are in the [SMTP presets](/docs/smtp-presets).
3. **Publish its DNS records.** One SPF record per domain (merge includes), the provider's DKIM, and a DMARC record starting at `p=none`. SendAs Bridge checks all three during setup.
4. **Install the extension and run the setup guide.** The [setup guide](/docs/setup) takes about five minutes, including **Test connection** and a test email.
5. **File a copy in Gmail.** Choose how: [Sent-copy options](/guides/file-a-sent-copy-in-gmail).
6. **Test with a different provider.** Send to an unrelated Gmail or Outlook address, open **Show original** and look for SPF, DKIM and DMARC **PASS**.

## The honest trade-offs

- **It's several moving parts** you manage yourself. Workspace is one vendor and one bill.
- **Free tiers have caps and catches** (daily limits, approval gates, branding). See the [free SMTP guide](/guides/free-smtp-for-your-domain).
- **A browser extension depends on Gmail's page.** Google can change it without notice; when it does the extension steps aside and Gmail sends normally, but you'd wait for a fix. Google's notice also warns that extensions that imitate “Send as” can create security and privacy risks. SendAs Bridge is open source, has no server of ours in the path and uses no Google permissions, but you should weigh that choice yourself. See the [privacy model](/docs/privacy-model).
- **Desktop web only.** No Gmail mobile apps. See [limits](/docs/limits).
- **No attachments from Gmail's paperclip.** The extension has its own Attach files button.

## Sources

Checked 2026-12-01: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) · [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/) · [ImprovMX pricing](https://improvmx.com/pricing/).
