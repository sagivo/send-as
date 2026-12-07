---
title: "Gmail Send As Alternatives for 2027: 6 Options Compared"
description: "Looking for a Gmail send as alternative before January 2027? Compare Workspace, webmail, desktop clients, the mobile app and relays, with their trade-offs."
pubDate: 2026-12-01
tags: ["Alternatives"]
faqs:
  - q: "What is the best alternative to Gmail Send mail as?"
    a: "It depends on what you value. Google Workspace keeps Gmail's interface and is Google's own suggestion for businesses. A provider's webmail or a desktop client is free but means a second inbox. A browser extension keeps free Gmail but relies on Gmail's page."
  - q: "Can I keep using free Gmail with my custom domain after January 2027?"
    a: "You can still receive custom-domain mail in Gmail through forwarding, which Google says is unchanged. Sending as that address from Gmail needs something new, such as a browser extension that sends through your own provider, or you reply from your provider's app."
  - q: "Is Google Workspace the only official replacement?"
    a: "For a custom domain in Gmail, Workspace is the one Google names. Google also suggests your provider's website or app, a desktop mail client over IMAP/SMTP, and the Gmail mobile app for third-party accounts."
related:
  [
    "do-you-need-google-workspace-for-custom-domain-email",
    "thunderbird-apple-mail-instead-of-gmail-send-as",
    "forwarding-vs-sending-what-forwarding-cannot-do",
  ]
---

The realistic alternatives to Gmail's "Send mail as" are: move the mailbox to Google Workspace, send from your provider's own webmail or app, use a desktop mail client over IMAP/SMTP, use the Gmail mobile app, or keep Gmail and add a tool that sends through your own provider. This guide compares all of them so you can pick one before January 2027.

## What is actually changing?

[Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says that from January 2027, "Send as" for third-party (non-Google) accounts, Gmailify and POP fetching on the web are removed. Forwarding into Gmail, IMAP/POP/API access to Gmail, Workspace addresses and Gmail-to-Gmail aliases are unchanged. See the [full timeline](/blog/gmail-send-as-shutdown-timeline) or our [explainer](/gmail-send-as-removed-2027).

The part that breaks is replying as `you@yourbiz.com` from a free Gmail account. Receiving still works through forwarding.

## The six options side by side

| Option                                                  | Keeps Gmail's interface?         | Cost                                         | Best for                                    | Main trade-off                                                                        |
| ------------------------------------------------------- | -------------------------------- | -------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------- |
| Google Workspace                                        | Yes                              | Paid per user (check Google's pricing page)  | Businesses that want one vendor             | Moves your mailbox to Google                                                          |
| Provider webmail or app                                 | No                               | Usually included with your host              | People who reply rarely                     | Two places to check, easy to forget                                                   |
| Desktop client (Thunderbird, Apple Mail, Outlook)       | No                               | Free                                         | People comfortable with IMAP/SMTP           | A second inbox to manage                                                              |
| Gmail mobile app                                        | App only                         | Free                                         | Phone-first users                           | Google's notice is unclear about sending from third-party accounts in the mobile apps |
| Forwarding plus a sending service via browser extension | Yes (desktop Chrome and Firefox) | Depends on your provider                     | Free Gmail users who want to stay in Gmail  | Relies on Gmail's page, which can change                                              |
| Hosted relay (Send As relay)                            | Yes (desktop Chrome and Firefox) | $10 per address per month once billing opens | People who do not want to set up an API key | Messages pass through a server we run                                                 |

Prices change, so check each provider's page rather than trusting a table (checked 2026-12-01).

## Option 1: Google Workspace

Workspace gives you a real Google mailbox on your domain, so Gmail's interface and Send as keep working. Google names it for businesses with a custom domain. Pricing is per user; see Google's own pricing page.

It is clearly the right choice if several people share the domain, you want support and admin controls, or you would rather pay than maintain DNS and API keys. Our [Workspace decision guide](/blog/do-you-need-google-workspace-for-custom-domain-email) goes deeper.

## Option 2: Your provider's webmail or app

Google lists this as its first suggestion. Log in to your host's webmail (cPanel, GoDaddy and others offer one) and reply there. It is the simplest thing that works and costs nothing extra.

The risk is the two-inbox problem: you read in Gmail, forget, and reply from the wrong place. See [using your host's webmail](/blog/use-your-hosts-webmail-instead-of-gmail).

## Option 3: A desktop mail client

Thunderbird, Apple Mail or Outlook can hold your custom address and your Gmail side by side over IMAP/SMTP. Google lists this too. Settings for common providers are in our [SMTP presets](/docs/smtp-presets). Read more in [Thunderbird and Apple Mail instead of Send As](/blog/thunderbird-apple-mail-instead-of-gmail-send-as).

## Option 4: The Gmail mobile app

Google says third-party accounts remain available in the Gmail mobile apps. However, the notice is internally unclear about whether sending as a third-party account in the mobile apps continues, so do not plan around it until you have tested it.

## Option 5: Keep Gmail and add a sending service

If you want to keep a free Gmail and your current host, forwarding handles receiving, and something else has to handle sending. Google warns that third-party "Send as" replacement tools often need credentials or OAuth tokens, which is a real risk to weigh. Ask any tool how it stores them.

[Send As](/install) is one such open-source (MIT) extension. It adds a From picker to Gmail compose, reply and forward, and sends through your own provider's API (Resend, Postmark, SendGrid, Mailgun) or a relay Worker in your own Cloudflare account. It uses no Gmail API and no Gmail scopes, and credentials live in a passphrase-encrypted vault in your browser. Its limits: desktop Chrome and Firefox only, about 14 MB of attachments via its own Attach files button, and it is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) but not yet in the Chrome Web Store, so in Chrome you install from GitHub. It is not affiliated with Google.

Not sure forwarding alone is enough? It is not. See [forwarding vs sending](/blog/forwarding-vs-sending-what-forwarding-cannot-do).

## Option 6: A hosted relay

The optional Send As relay lets you sign in with Google and add DNS records, with no API key. It is the only server we run. It stores accounts, verified domains and subscription state, never message content. The plan is $10 per send-as address per month, but billing is not live and nothing can be bought yet; there is no charge during the beta. Details in [the hosted relay docs](/docs/hosted).

## How to pick

1. **Several people or a growing business?** Workspace.
2. **You barely reply from the business address?** Provider webmail.
3. **You like desktop mail apps?** Thunderbird or Apple Mail.
4. **You live in Gmail on a laptop and want to keep a free account?** Forwarding plus an extension, accepting its limits.
5. **Mostly on a phone?** Test the Gmail app first, and keep a fallback.

Whatever you pick, check SPF, DKIM and DMARC for your domain, and do not delete your existing Gmail "Send mail as" entry until the replacement has passed a real test.

## Mistakes to avoid when switching

- **Deleting your current Gmail Send mail as entry too early.** Google says it still works until January 2027, though Gmail may restrict new configurations. Keep it until your replacement passes a real test.
- **Keeping `smtp.gmail.com` as the SMTP behind a Send-as entry.** That entry stops working.
- **Forgetting deliverability.** Any route that sends from your domain needs correct SPF, DKIM and DMARC records, or replies may land in spam.
- **Assuming forwarding can send.** It cannot; it only receives.
- **Choosing by price alone.** Count the time you will spend on setup and on remembering where to reply.

## What to do next

Pick one option and test it with a message to another address you own this month, not on the first of January. If you want to try the extension route, follow the [setup guide](/docs/setup) or the [install page](/install).
