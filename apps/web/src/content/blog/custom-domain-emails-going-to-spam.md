---
title: "Emails From My Domain Going to Spam? Fix Checklist"
description: "Emails from your domain going to spam? Work through this checklist of SPF, DKIM, DMARC, new-domain reputation and reply-to problems, then test the fix."
pubDate: 2026-12-01
tags: ["Deliverability"]
faqs:
  - q: "Why are emails from my own domain going to spam?"
    a: "The usual causes are a sending service missing from your SPF record, no DKIM signing for your domain, a DMARC mismatch, a brand-new domain with no reputation, or content that looks like bulk mail. Checking authentication in Show original finds most problems quickly."
  - q: "How do I test whether my domain emails are authenticated?"
    a: "Send a message to an unrelated Gmail address, open it, choose Show original and read the SPF, DKIM and DMARC results. All three should say pass, and the From address should be your domain. Fix whichever says fail or neutral."
  - q: "Does a new domain go to spam more often?"
    a: "Yes, often. A new domain has no sending history, so receivers are cautious. Start with low volume to real contacts who reply, keep authentication correct, and avoid sudden large sends. Reputation builds over weeks, not minutes."
  - q: "Can changing how I send cause spam problems?"
    a: "Yes. If you switch to a new sending route, the new service must be authorised in SPF and sign with DKIM for your domain. Otherwise mail that used to pass can start failing even though nothing else changed."
related:
  [
    "spf-dkim-dmarc-explained-for-gmail-senders",
    "read-gmail-show-original-spf-dkim-dmarc",
    "gmail-send-as-alternatives-2027",
  ]
---

If emails from your own domain land in spam, the most likely cause is failing authentication: the service sending your mail is missing from your SPF record, does not sign with DKIM for your domain, or DMARC does not align. Send a test to an unrelated Gmail address, open **Show original** and fix whichever of SPF, DKIM or DMARC does not say pass.

This problem often appears right after a change in how you send. [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says Send mail as for non-Google addresses ends in January 2027, so many people will move to a new sending route. A new route that is not set up in DNS is a classic spam trigger.

## Why do my domain emails go to spam?

| Cause                   | What it looks like                      | Fix                                                              |
| ----------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| Sender not in SPF       | SPF shows softfail, neutral or fail     | Merge the provider's include into your single SPF record         |
| No DKIM for your domain | DKIM shows none or fail                 | Enable DKIM at the provider, publish the DNS record it gives you |
| DMARC misalignment      | DMARC fails although SPF or DKIM passes | Make SPF or DKIM pass for your own domain, not the provider's    |
| Two SPF records         | SPF permerror                           | Merge them into one                                              |
| New domain              | Authentication passes but still spam    | Warm up slowly, see below                                        |
| Content                 | Passes but flagged                      | Simplify, see below                                              |
| Reply-To mismatch       | Replies go elsewhere or look suspicious | Make Reply-To match From                                         |

## Checklist: fix it in this order

1. **Test first.** Send to an unrelated Gmail and read the results; see [how to read Show original](/blog/read-gmail-show-original-spf-dkim-dmarc).
2. **One SPF record.** Look up your TXT records. There must be exactly one starting `v=spf1`, with every sending service included, under 10 DNS lookups ([RFC 7208](https://www.rfc-editor.org/rfc/rfc7208#section-4.6.4)).
3. **DKIM on for every sender.** Each provider that sends as your domain needs its DKIM record published. Use the selector and value your provider gives you.
4. **DMARC present, starting at `p=none`.** Something like `v=DMARC1; p=none; rua=mailto:you@yourbiz.com`. Tighten only after everything passes. The concepts are in our [SPF, DKIM and DMARC explainer](/blog/spf-dkim-dmarc-explained-for-gmail-senders).
5. **Check alignment.** The domain that passed SPF or DKIM must match your From domain. Sending as `you@yourbiz.com` through a provider that signs only with its own domain fails DMARC.
6. **Match Reply-To to From.** A different Reply-To domain looks like phishing to some filters.
7. **Authorise the new route.** If you changed how you send, add the new service before you switch over.

## Is it a new-domain problem?

Receivers have no history for a new domain, so they are cautious even when authentication passes. Send low volume to real people who reply, avoid a sudden burst, and let reputation build. We cannot give a fixed number of days; it varies by receiver. If you also send bulk mail, use a provider built for it and keep it separate.

## Could the content be the problem?

Passing authentication does not guarantee the inbox. Common content triggers are all-image messages, URL shorteners, many links, misleading subjects and attachments from unknown senders. Plain text with one or two links from a real person rarely trips filters. If you send one-to-one email, content is seldom the first thing to fix.

## What if only some recipients see spam?

Different receivers weigh signals differently. Test against more than Gmail if you can, and ask a recipient to mark a message as not spam and add you to contacts. That helps that recipient, not everyone.

## Does forwarding cause it?

Forwarded mail can fail SPF because the forwarding server is not in the original sender's record. That affects mail you receive, not mail you send. See [forwarding a custom domain to Gmail](/blog/forward-custom-domain-email-to-gmail).

## What should I do after I fix it?

Re-test after every DNS change, allowing time for records to propagate; the exact time varies by DNS host. Keep a note of every service that sends as your domain, and re-run the check whenever you add or remove one. Resist moving DMARC to a stricter policy until a few days of real mail pass cleanly.

If a particular recipient keeps filing you in spam despite passing results, the issue is that recipient's own filtering history for your domain. Ask them to mark messages as not spam; there is nothing further to change in DNS.

## What about mail sent in bulk?

Newsletters and cold outreach carry far more risk than one-to-one mail. Use a provider designed for bulk sending, include an unsubscribe route where required, and keep it on a separate subdomain if possible so a problem there does not damage your everyday mail. We do not recommend sending bulk mail through a personal mailbox.

## What to do next

Run the test above and fix the first failing line. If you plan to send from Gmail through a tool, pick one that lets you check DNS before you switch; our [setup guide](/docs/setup) for Send As includes a built-in SPF, DKIM and DMARC check, and the [alternatives roundup](/blog/gmail-send-as-alternatives-2027) compares other routes. Deliverability stays your responsibility with any option, because mail leaves from your own provider and DNS ([limits](/docs/limits)).
