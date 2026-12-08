---
title: "Easiest Way to Send From a Custom Domain in Gmail"
description: "The easiest way to send from a custom domain in Gmail: the hosted Send As relay vs your own provider key or Cloudflare relay, and the privacy trade-off."
pubDate: 2026-12-01
tags: ["Product"]
faqs:
  - q: "What is the easiest way to send from a custom domain in Gmail?"
    a: "The hosted Send As relay: sign in with Google, add the DNS records it shows, and send from the From picker. It is the least work. The trade-off is that your message passes through a server we run, unlike the manual routes."
  - q: "What does the hosted Send As relay store?"
    a: "Your Google account email and ID, the domains you verified, the addresses you sent as, and your subscription state. It does not store message content, recipients or subject lines, and it keeps no logs of them."
  - q: "Does the hosted relay cost money?"
    a: "It will cost $10 per send-as address per month once billing is live. Billing isn't live yet, so nothing can be bought and there is no charge during the beta. Manual setups need no account with us."
  - q: "Can I switch from the hosted relay to a manual setup later?"
    a: "Yes. Choose Set it up manually in the extension and follow the manual guide with your own provider key or relay. The two routes are independent, and the manual ones make no request to Send As."
related: ["how-much-does-send-as-cost", "how-send-as-works-no-servers", "self-host-smtp-relay-on-cloudflare-workers"]
---

The easiest way to send from a custom domain in Gmail after January 2027 is the hosted Send As relay: sign in with Google, add the DNS records it shows, and pick your address in Gmail's From bar. The trade-off is that your message passes through a server we run. Manual setups avoid that, at the cost of more work.

Background: Google is [ending "Send as"](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses in January 2027. Send As is an extension that restores a From picker in Gmail. How it sends is your choice.

## What are the three ways to send?

|                              | Hosted relay                                                    | Provider API key                                    | Your own relay                                         |
| ---------------------------- | --------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| Setup effort                 | Lowest: about a couple of minutes plus DNS                      | Medium: account, domain, key                        | Highest: Cloudflare account, deploy, SMTP details      |
| Accounts needed              | Google sign-in                                                  | An account at Resend, Postmark, SendGrid or Mailgun | Cloudflare and GitHub accounts, plus your SMTP mailbox |
| Request to Send As servers   | Yes                                                             | No                                                  | No                                                     |
| If your mailbox is SMTP-only | Works: it sends from your verified domain, no SMTP login needed | Not applicable                                      | Yes, this is what it is for                            |
| Cost                         | $10 per address per month once billing is live                  | Provider's own pricing                              | Cloudflare's and your host's own pricing               |

The manual routes need no account with us and make no request to us.

## How does the hosted relay work?

1. In the extension choose **Sign in with Google**. Google tells us which account you are; we don't get access to your Gmail.
2. Choose a passphrase. It encrypts your sign-in in this browser, and we can't reset it.
3. Choose your addresses: enter each one and a display name. Each is $10 a month once billing is live.
4. After you pay, Send As shows the DNS records to add at your domain host for each new domain, and checks them until they pass.
5. Send yourself a test, then pick the address in the From bar.

The relay sends only from a domain you have verified, using our upstream email provider. Details are in the [hosted docs](/docs/hosted). Limits: up to 50 recipients and 500 messages per day per account.

## What does the hosted relay see and store?

Stated plainly: a message passes through our relay to the email provider to be delivered. That is the one time Send As mail leaves your browser through a server we operate.

- **Stored:** your Google account email and ID, your verified domains, the addresses you have sent as (to count them for billing) and your subscription state.
- **Not stored:** message content, recipients or subject lines, and no logs of them.

If "nothing goes through anyone else" matters to you, don't pick this route. The same extension supports the others.

## What does the manual route involve?

**Provider API key.** Create an account, verify your domain with DNS records, create a send-only key, and paste it in. The browser sends straight to your provider. Compare options in [Resend, Postmark, SendGrid and Mailgun](/blog/resend-postmark-sendgrid-mailgun-for-gmail).

**Your own relay.** For hosts that only offer SMTP, deploy the open-source relay to your own Cloudflare account, as in [the self-host guide](/blog/self-host-smtp-relay-on-cloudflare-workers). It holds your SMTP login.

The [manual guide](/docs/manual) walks through both. Both need SPF and DKIM to be right; skipping them risks spam-folding.

## How do I decide?

| If you...                                                           | Choose                                                                                               |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Want it working in minutes and accept our relay in the path         | Hosted relay                                                                                         |
| Need nothing to go through us                                       | Provider API key or your own relay                                                                   |
| Already use Resend, Postmark, SendGrid or Mailgun                   | Provider API key                                                                                     |
| Have an SMTP-only mailbox (cPanel, GoDaddy) and want no third party | Your own relay                                                                                       |
| Don't want any DNS changes                                          | None of these; send from your host's webmail ([alternatives](/blog/gmail-send-as-alternatives-2027)) |

## What does it cost?

Billing isn't live. Nothing can be purchased today and there is no charge during the beta. When it opens, the hosted relay is $10 per send-as address per month. The manual routes carry only whatever your provider or Cloudflare charges. More on [pricing](/pricing) and in [what Send As costs](/blog/how-much-does-send-as-cost).

## What do all routes share?

The same extension, the same From picker, the same BCC-and-filter copy, and the same limits (no mobile, attachment cap, Gmail can change its page). See [the limits page](/docs/limits). Get the extension from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/); it isn't in the Chrome Web Store yet, so in Chrome [install it from GitHub](/install).

## Can I mix routes?

Yes. Each address has its own sender configuration, so one address can use a provider key and another the hosted relay. Hosted senders don't use up a local licence. If you start on the hosted relay and later want nothing in the path, switch with **Set it up manually**.

## What if I never want a server of ours involved?

Then the hosted relay isn't for you, and that is fine. Pick a provider key or your own relay; neither makes a request to Send As, and you can confirm that in your browser's network tab. The [privacy model](/docs/privacy-model) describes the manual routes in detail, though it predates the hosted relay, so read the hosted docs for what that route stores.

## What to do next

Decide with the table, then follow the [hosted guide](/docs/hosted) or the [manual guide](/docs/manual). Keep your old Gmail "Send mail as" entry until a test passes.
