---
title: "Do You Need Google Workspace for Custom Domain Email?"
description: "Do you need Google Workspace for custom domain email? Often no, sometimes yes. A plain decision guide for 2027 with clear signs that Workspace is right."
pubDate: 2026-12-01
tags: ["Alternatives"]
faqs:
  - q: "Do I need Google Workspace to use a custom domain with Gmail?"
    a: "No. You can receive custom-domain mail in free Gmail through forwarding. But from January 2027 you can no longer send as that address through Gmail's Send mail as, so you need Workspace, your provider's app, a desktop client, or a tool that sends through your provider."
  - q: "How much does Google Workspace cost?"
    a: "Google Workspace is paid per user. Plans and prices change, so check Google's own pricing page for current numbers rather than relying on a blog post."
  - q: "Can I use a custom domain email without Workspace?"
    a: "Yes. Many hosts include mailboxes, and services like Cloudflare Email Routing forward mail for free. You then send through your host's webmail, a desktop client, or a sending service connected to Gmail."
related:
  ["gmail-send-as-alternatives-2027", "small-business-gmail-send-as-ending", "freelancers-custom-domain-gmail-send-as"]
---

You do not strictly need Google Workspace for custom domain email. A domain, a mailbox from your host and forwarding into free Gmail all work. But after January 2027 Gmail can no longer send as that address, so Workspace becomes the simplest way to keep working entirely inside Gmail. Whether it is worth paying for depends on a few things below.

## What changes for custom domain email in 2027?

According to [Google's notice](https://support.google.com/mail/answer/17101213?hl=en), "Send as" for third-party accounts is removed in January 2027. Forwarding into Gmail, IMAP/POP/API access to Gmail, and Google Workspace addresses are unchanged. Google itself suggests Workspace for businesses with a custom domain.

So receiving `you@yourbiz.com` in free Gmail keeps working. Replying as that address from Gmail is what stops. See [which Gmail aliases survive](/guides/which-gmail-aliases-survive).

## When Workspace is clearly the right answer

Choose Workspace if any of these is true:

- **More than one person** uses addresses on the domain and you want shared calendars, drive and admin controls.
- **Email is critical to revenue** and you want one vendor accountable for it, with support.
- **You do not want to touch DNS, API keys or relays**, now or ever.
- **You need Gmail on mobile** with full sending as your business address, without depending on a workaround.
- **Compliance or client requirements** say mail must live with a specific provider.

In those cases, paying per user is a reasonable trade for less maintenance. Workspace pricing is per user; check Google's pricing page, as we will not quote numbers that may be out of date.

## When you probably do not need it

You can likely skip Workspace if:

- You are a solo owner or freelancer with one or two addresses.
- You mostly receive mail and reply occasionally.
- Your host already includes mailboxes at no extra charge.
- You are comfortable with a small setup task now.

Our guide to [custom domain email without Workspace](/guides/custom-domain-email-without-workspace) lists the building blocks, and [Workspace vs Send As](/guides/google-workspace-vs-sendas) compares the two head to head.

## The non-Workspace options

| Option                         | You keep                         | You give up                               |
| ------------------------------ | -------------------------------- | ----------------------------------------- |
| Provider webmail or app        | Your current host, no extra cost | Gmail's interface for replies             |
| Desktop client (IMAP/SMTP)     | Your host, a unified inbox       | Staying inside Gmail                      |
| Forwarding plus a sending tool | Free Gmail on desktop            | Some polish, and reliance on Gmail's page |

For the last row, [Send As](/install) is an open-source extension that adds a From picker to Gmail and sends through your own provider. It works in desktop Chrome and Firefox only, not in the Gmail mobile apps, and isn't in the browser stores yet. Pricing is planned at $10 per address per month but billing is not live, so nothing can be bought and there is no charge during the beta. It is not affiliated with Google.

For a roundup of every route, see [Gmail send as alternatives](/blog/gmail-send-as-alternatives-2027).

## A quick decision checklist

Answer yes or no:

1. Do three or more people send from your domain?
2. Would a day of broken email cost you real money?
3. Do you need to send from your phone as your business address?
4. Do you want zero DNS or provider setup?

Two or more yeses: Workspace. Zero or one: try a non-Workspace route first. You can always move to Workspace later, since your domain stays yours.

## What about deliverability?

Whichever route you choose, mail from your domain needs correct SPF, DKIM and DMARC records, or it may land in spam. Workspace walks you through its own records. With other routes you manage them yourself, and the Send As extension can check them from your browser. Merge any new provider into the one SPF record you already have rather than adding a second.

## What does moving to Workspace involve?

In outline, you sign up with your domain, verify that you own it, create mailboxes for each person, and point your domain's MX records at Google so mail arrives there. Existing mail at your old host is not moved automatically, so plan to copy it across or keep the old mailbox read-only for a while. Follow Google's own setup pages for the exact steps, as they change.

Expect a short window where mail could arrive at either place while DNS changes spread. Do the switch on a quiet day, and send tests in both directions afterwards.

## Can you start cheap and upgrade later?

Yes. Your domain stays yours, so nothing you do now locks you out of Workspace later. Many owners try a free route for a month, notice whether the friction matters, and then decide. The one thing to avoid is deciding in the last week of December.

## What to do next

Write down how many addresses you send from and who needs them. If the answer is "one or two, just me", try a free route and test it. If it is "a team", look at Google's Workspace pricing page. Either way, [keep your existing Gmail Send mail as entry](/gmail-send-as-removed-2027) until the new setup has passed a real test, and see the [Send As setup guide](/docs/setup) if you want to try the extension route.
