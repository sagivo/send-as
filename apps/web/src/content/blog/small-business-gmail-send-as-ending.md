---
title: "Gmail Send As Removed: A Small Business Owner's Guide"
description: "Gmail send as is being removed for small business email in January 2027. What you will notice, what to ask your web person and a simple three-option plan."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Alternatives"]
faqs:
  - q: "Will my business emails stop working in January 2027?"
    a: "Receiving should not stop. Google says forwarding into Gmail is unchanged. What ends is sending as your business address from Gmail, so replies would come from your Gmail address unless you set up another way to send."
  - q: "Do I have to move to Google Workspace?"
    a: "No, but Google suggests it for businesses with a custom domain. Other options are replying from your host's webmail, using a desktop mail app, or adding a tool that sends from your own provider."
  - q: "How long does it take to fix?"
    a: "A simple plan takes a few hours across a few weeks: checking your setup, choosing an option, setting it up and testing. Start before January so you are not fixing it on the day replies stop going out as your business address."
  - q: "Who should I ask for help?"
    a: "Whoever manages your website or domain. Ask which company hosts your email, whether you have a mailbox or only forwarding, and who controls your domain's DNS settings."
related:
  [
    "before-gmail-send-as-ends-checklist",
    "gmail-send-as-alternatives-2027",
    "do-you-need-google-workspace-for-custom-domain-email",
  ]
---

If your business replies from `you@yourbusiness.com` inside a free Gmail account, that stops working in January 2027. [Google is removing](https://support.google.com/mail/answer/17101213?hl=en) "Send mail as" for non-Google addresses. Incoming mail keeps arriving. Your replies would go out from your Gmail address instead, unless you set up another way to send. This guide is for owners, not engineers.

## What will you actually notice?

If you do nothing, two things happen:

- **Replies come from the wrong address.** Customers who wrote to your business address see an answer from a personal-looking Gmail address, or the option to choose your business address disappears.
- **New setups are already restricted.** Google says adding third-party accounts on the web is discontinued, and from Q3 to Q4 2026 Gmail may restrict new configurations. If you cannot add an address today, that is why.

What does not change, according to Google: forwarding into Gmail, Google Workspace addresses, and Gmail-to-Gmail aliases. Messages already imported stay put.

## Does this affect you?

You are likely affected if all of these are true:

1. You have a business email address on your own domain.
2. You read it in Gmail, perhaps through forwarding.
3. You pick the business address in a "From" dropdown when you reply.

If your business email is already a Google Workspace address, you are not affected. See [which Gmail aliases survive](/guides/which-gmail-aliases-survive).

## What to ask your web person

Send them these questions, in plain words:

1. **Where is our business email hosted?** (Our web host, GoDaddy, Cloudflare, Google, other?)
2. **Do we have real mailboxes, or only forwarding?**
3. **Who controls our domain's DNS settings,** and can I have access?
4. **Are SPF, DKIM and DMARC set up correctly** for our domain? (Without them your mail may land in spam.)
5. **Where do we find our mailbox password or an app password?**

Their answers decide which option fits. Our guides for [cPanel](/help/cpanel), [GoDaddy](/help/godaddy) and [Cloudflare](/help/cloudflare) show what to look for.

## Your three realistic options

| Option                                          | What changes for you                           | Cost                                       | Pick it if                                          |
| ----------------------------------------------- | ---------------------------------------------- | ------------------------------------------ | --------------------------------------------------- |
| 1. Move to Google Workspace                     | Email lives with Google, Gmail works as before | Paid per user; check Google's pricing page | More than one or two people, or you want it handled |
| 2. Reply from your host's webmail or a mail app | You reply outside Gmail                        | Usually included with hosting              | You send little email                               |
| 3. Keep Gmail and add a sending tool            | Gmail looks the same, with a From picker       | Depends on the tool and your provider      | You love Gmail and use a laptop                     |

Option 3 includes [Send As](/install), an open-source browser extension. It works in desktop Chrome and Firefox only, so not in the Gmail mobile apps, and it is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) but not yet in the Chrome Web Store (in Chrome you install from GitHub). Planned pricing is $10 per send-as address per month, but billing is not live and nothing can be bought, so there is no charge during the beta. It is not affiliated with Google.

For the detailed comparison, see [Gmail send as alternatives](/blog/gmail-send-as-alternatives-2027), or [do you need Google Workspace](/blog/do-you-need-google-workspace-for-custom-domain-email).

## A plan costed in time

These are rough estimates for a simple setup; yours may differ.

| Step                                          | When                | Rough time   |
| --------------------------------------------- | ------------------- | ------------ |
| Ask your web person the five questions        | This week           | 15 minutes   |
| Check forwarding still works                  | This week           | 10 minutes   |
| Choose an option                              | Within two weeks    | 30 minutes   |
| Set it up (or have it set up)                 | Within three weeks  | 1 to 3 hours |
| Test with a message to your own other address | Before the new year | 15 minutes   |
| Tell staff the new way to reply               | Before January      | 15 minutes   |

If you hire someone, ask for a fixed quote for just this task.

## Don't break what works today

Do not delete your current Gmail "Send mail as" entry until the replacement has passed a real test. Google says the feature keeps working until January 2027, though new configurations may be restricted.

## How do you know it worked?

Send a message from your business address to a different personal email address. Check that:

- It arrives in the inbox, not spam.
- The sender shows your business address.
- Replying works and stays in the same conversation.

Our [checklist before Gmail Send As ends](/blog/before-gmail-send-as-ends-checklist) covers more of the details.

## Common worries

**Will customers lose emails?** Receiving is a separate path from sending, and Google says forwarding into Gmail is unchanged.

**Do I need to tell customers my address is changing?** No. Your address stays the same. What changes is how you send from it.

**What if I do nothing?** Replies would go out from your Gmail address, and you may confuse customers or end up in spam folders. Fixing it takes a few hours; not fixing it costs trust.

## What to do next

This week, email your web person the five questions above. Once you know whether you have a real mailbox or only forwarding, choose from the three options. If you want to try the extension route, the [setup guide](/docs/setup) shows the steps.
