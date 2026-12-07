---
title: "Freelancer Professional Email with Gmail and a Custom Domain"
description: "Freelancer professional email with Gmail and a custom domain after January 2027: your realistic options, what each costs in effort, and how to pick one."
pubDate: 2026-12-01
tags: ["Alternatives"]
faqs:
  - q: "Can freelancers still use a custom domain with Gmail in 2027?"
    a: "Yes for receiving, through forwarding, which Google says is unchanged. Sending as your domain address from Gmail's Send mail as ends in January 2027, so freelancers need Workspace, a webmail or desktop client, or a tool that sends through their own provider."
  - q: "Is Google Workspace worth it for a solo freelancer?"
    a: "It can be, if you want one reliable mailbox in Gmail and are happy to pay per user. If you send little and are comfortable with some setup, cheaper routes can work. Check Google's pricing page for current prices."
  - q: "How many addresses does a freelancer need?"
    a: "Often one, such as you@yourname.com, plus perhaps a generic one like hello@ or invoices@. Count the addresses you actually send from, because some options, including per-address pricing models, depend on that number."
related:
  [
    "gmail-send-as-alternatives-2027",
    "do-you-need-google-workspace-for-custom-domain-email",
    "forward-custom-domain-email-to-gmail",
  ]
---

Freelancers can keep a professional address like `you@yourname.com` in Gmail, but from January 2027 Gmail can no longer send as it for non-Google addresses. You still receive through forwarding. To send, pick one of four routes: Google Workspace, your host's webmail, a desktop mail client, or a tool that sends through your own provider. The right one depends on your volume and patience.

## What changes for a freelancer with a custom domain?

[Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says "Send as" for third-party accounts, Gmailify and POP fetching are removed in January 2027. Forwarding into Gmail is unchanged. If you read a forwarded address in free Gmail and replied as it, replies are what breaks. Our [explainer](/gmail-send-as-removed-2027) has the details.

For a freelancer, a professional address is part of looking established. Sending from a personal Gmail address to a client can look careless, so it is worth a clean fix.

## Which setup suits you?

| Your situation                                            | Likely best option                                            |
| --------------------------------------------------------- | ------------------------------------------------------------- |
| You want email to just work and will pay for it           | Google Workspace (paid per user, check Google's pricing page) |
| You send a few emails a week                              | Your host's webmail                                           |
| You like a mail app and work on one computer              | Thunderbird or Apple Mail                                     |
| You live in Gmail on a laptop and want to keep free Gmail | Forwarding plus a sending tool                                |
| You work mostly from your phone                           | Workspace, or test the Gmail app first                        |

Our [alternatives roundup](/blog/gmail-send-as-alternatives-2027) compares all of them.

## Option A: Google Workspace

You get a real Google mailbox on your domain and Gmail works as before. It is the simplest path and Google's own suggestion for custom domains. It costs money per user, so for one person you are paying for convenience. Our [Workspace decision guide](/blog/do-you-need-google-workspace-for-custom-domain-email) lists when it is clearly right and [Workspace vs Send As](/guides/google-workspace-vs-sendas) compares costs and limits.

## Option B: Webmail from your host

If your domain host gives you a mailbox, use its webmail to reply. Free, no software, and no third party. The cost is switching tabs and keeping two places in sync. Keep forwarding into Gmail as a backup.

## Option C: A desktop mail client

Thunderbird or Apple Mail connect over IMAP/SMTP, which Google lists as an official alternative. Settings for common providers are in [SMTP presets](/docs/smtp-presets).

## Option D: Stay in Gmail with a sending tool

Google warns that tools replacing "Send as" often need credentials or OAuth tokens, which is a security risk. Ask where yours are stored and whether you must hand over anything to a server you don't control.

[Send As](/install) is one open-source (MIT) option. It adds a From picker to Gmail compose, reply and forward, and sends through your own provider's API (Resend, Postmark, SendGrid, Mailgun) or a relay in your own Cloudflare account. Credentials are kept in a passphrase-encrypted vault in your browser, and it uses no Gmail API or Gmail scopes. Limits to know:

- Desktop Chrome and Firefox only, not the Gmail mobile apps.
- About 14 MB total attachments, only via its own Attach files button.
- On [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/); not in the Chrome Web Store yet, so in Chrome you [install from GitHub](/install).
- Not affiliated with Google.

The optional hosted relay is a no-API-key route: sign in with Google and add DNS records. Planned price is $10 per send-as address per month, but billing is not live and nothing can be bought, so there is no charge during the beta. See [the hosted docs](/docs/hosted).

## How many addresses will you send from?

Make a list. Most freelancers have `you@`, and perhaps `hello@` or `invoices@`. If a tool or plan prices per address, the count matters. Receive-only addresses that you only forward do not need a sending route.

## Make sure your clients receive your mail

Whichever route you choose, set up SPF, DKIM and DMARC for your domain, or invoices may land in spam. If you use Cloudflare Email Routing for receiving, there is already an SPF record; merge your sending provider into it rather than adding a second one. See [forwarding vs sending](/blog/forwarding-vs-sending-what-forwarding-cannot-do).

Test by sending to a Gmail account you own and opening Show original.

## A freelancer's quick plan

1. List your addresses and where they are hosted.
2. Check forwarding into Gmail works.
3. Pick one option from the table above.
4. Test with a message to another address you own.
5. Keep your existing Gmail "Send mail as" entry until the test passes.
6. Put your sending address in your invoice templates and email signature.

## Don't forget the invoice and contract emails

Replies are only half of it. If you send invoices from accounting software or a booking tool, those may use their own sending settings. Check where they send from, and keep your From address and domain records consistent across all of them, so clients see one steady identity.

## What to do next

If you want to stay in Gmail, follow the [Send As setup guide](/docs/setup) or compare more options in the [alternatives roundup](/blog/gmail-send-as-alternatives-2027). If you would rather pay and forget about it, check Google's Workspace pricing page. Either way, begin testing before January.
