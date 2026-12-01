---
title: "Gmail Show Original: Read SPF, DKIM and DMARC Results"
description: "How to use Gmail Show original to read SPF, DKIM and DMARC PASS and FAIL results, what each result means, and how to test your domain with an unrelated Gmail."
pubDate: 2026-12-01
tags: ["Deliverability", "Setup"]
faqs:
  - q: "How do I open Show original in Gmail?"
    a: "Open the received message, click the three-dot menu at the top right of it, and choose Show original. A page opens with a summary showing SPF, DKIM and DMARC results, followed by the full raw headers."
  - q: "What should SPF, DKIM and DMARC say?"
    a: "All three should say PASS, and the From address should be your own domain. If one says FAIL, SOFTFAIL, NEUTRAL or is missing, the sending service is not correctly set up in your DNS."
  - q: "Why test with a different Gmail account?"
    a: "Mail you send to yourself or within the same system may skip checks or be treated as trusted. Send to an unrelated Gmail or other provider so you see how a real recipient evaluates your authentication."
  - q: "What does DMARC FAIL mean if SPF passes?"
    a: "It usually means alignment failed. SPF or DKIM passed for a different domain, such as your provider's, not the domain in your From address. Fix it by making SPF or DKIM pass for your own domain."
related:
  [
    "spf-dkim-dmarc-explained-for-gmail-senders",
    "custom-domain-emails-going-to-spam",
    "check-if-gmail-uses-send-mail-as-or-pop",
  ]
---

To read SPF, DKIM and DMARC in Gmail, open a received message, click the three-dot menu, choose **Show original**, and look at the summary at the top. You want PASS for SPF, DKIM and DMARC, with the From address on your own domain. Anything else means a sending service is not set up correctly in DNS.

This is the quickest way to check your setup after changing how you send. [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says Send mail as for non-Google addresses ends in January 2027, and any replacement route must authenticate as your domain. This test shows whether it does.

## How do I open Show original in Gmail?

1. Send a test message from your domain address to an unrelated Gmail account (see below).
2. Open that message in the receiving Gmail, on desktop.
3. Click the **three-dot menu** at the top right of the message.
4. Choose **Show original**.
5. A new tab opens with a summary table, then the raw headers.

Our own docs refer to this as **More → Show original** or "View headers" depending on the mail client; the label can differ slightly, so look for those words.

## What do the results mean?

| Result               | Meaning                                      | What to do                                           |
| -------------------- | -------------------------------------------- | ---------------------------------------------------- |
| SPF: PASS            | The sending server is in your SPF record     | Nothing                                              |
| SPF: SOFTFAIL / FAIL | The server is not authorised                 | Add the provider's include to your single SPF record |
| SPF: NEUTRAL or none | No usable SPF policy                         | Publish an SPF record                                |
| DKIM: PASS           | A valid signature matched your published key | Nothing                                              |
| DKIM: FAIL or none   | No signature, wrong selector or key          | Enable DKIM at the sender, publish its record        |
| DMARC: PASS          | SPF or DKIM passed and aligned with From     | Nothing                                              |
| DMARC: FAIL          | Neither aligned with the From domain         | Make SPF or DKIM pass for your own domain            |

Each result usually also shows the domain it verified. Check that domain matches your From domain; a provider's own domain passing is not enough for DMARC.

## Why does DMARC fail when SPF or DKIM pass?

Alignment. SPF and DKIM can pass for the provider's domain (`mail.provider.example`) while your From says `yourbiz.com`. DMARC then fails. Fix it by authenticating your own domain: add the provider to your SPF record and publish a DKIM record for `yourbiz.com`. The concepts are in our [SPF, DKIM and DMARC explainer](/blog/spf-dkim-dmarc-explained-for-gmail-senders).

## Why test with an unrelated Gmail?

Our docs recommend sending to an unrelated Gmail (or Outlook) address. Mail within one account, or to a recipient that already trusts you, may not show how a stranger's server judges you. Use an account you do not send from, ideally a separate provider, then read its headers.

## What else is useful in the raw headers?

- **From and Reply-To:** confirm they show the address you intended.
- **Received lines:** show which servers handled the message.
- **Message-ID:** the extension uses it for threading when replying, as described in the [limits](/docs/limits).

Keep the raw headers private if you share a screenshot; they can contain IP addresses and addresses of other people.

## What if I still can't tell what is wrong?

Match the failing line against the checklist in [custom domain emails going to spam](/blog/custom-domain-emails-going-to-spam). If you are not sure whether your current Gmail setup uses Send mail as or POP, our guide on [how to check which one you use](/blog/check-if-gmail-uses-send-mail-as-or-pop) helps.

## A worked example of reading the summary

Suppose you send from `you@yourbiz.com` through a new provider and the summary shows SPF: PASS with a provider domain, DKIM: NEUTRAL, and DMARC: FAIL. Read it like this: the server is authorised for the provider's domain, but nothing signed the message as yourbiz.com, so nothing aligned with your From address. The fix is to enable DKIM for your domain at the provider and publish the DNS record it gives you, then send another test.

If instead SPF says SOFTFAIL and DKIM passes for your own domain, DMARC can still pass because one aligned check is enough. You would still tidy SPF, since mixed results make some receivers suspicious.

## Can I check without sending mail?

You can look up your TXT records with any DNS lookup tool to confirm the records exist, but only a real message proves the whole chain works, including that your provider actually signs outgoing mail. Do both when you change providers.

## Can I use Show original on mail I received by forwarding?

Yes, but the results describe the hop into Gmail. A forwarded message can show SPF failing because the forwarding server is not in the sender's record, even though the original was fine. For testing your own sending setup, always send directly to the test address rather than through a forwarder.

## What to do next

Send a test now, before January 2027, and fix any non-PASS result while your old setup still works. The setup guides for [cPanel](/help/cpanel), [GoDaddy](/help/godaddy) and [Cloudflare](/help/cloudflare) list the DNS records to look for, and the [Send As setup guide](/docs/setup) includes a built-in check that you can compare against your own Show original results.
