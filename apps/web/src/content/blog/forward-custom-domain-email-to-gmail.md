---
title: "Forward Custom Domain Email to Gmail: 3 Ways That Work"
description: "How to forward custom domain email to Gmail with your host, Cloudflare Email Routing or a forwarding service, plus how to test it and avoid loops and spam."
pubDate: 2026-12-01
tags: ["Setup", "Gmail change 2027"]
faqs:
  - q: "Will forwarding to Gmail keep working after January 2027?"
    a: "Yes. Google's notice says forwarding from a third-party provider to Gmail is unchanged. What ends is Gmail's Send mail as for non-Google addresses, Gmailify and POP fetching. So you still receive mail in Gmail, but you need another way to send."
  - q: "Can I reply from my custom domain address when I forward to Gmail?"
    a: "Not by forwarding alone. Forwarding only moves incoming mail. Replies leave from your Gmail address unless you add a separate way to send as your domain address, such as your host's webmail, a mail app or a sending tool."
  - q: "Why is forwarded email landing in Gmail spam?"
    a: "Forwarding can break SPF, because the forwarding server is not listed in the sender's SPF record. If the sender has no DKIM or strict DMARC, Gmail may distrust the message. Marking the sender as not spam or adding a filter usually helps."
  - q: "What is a catch-all forwarder?"
    a: "A catch-all forwards every message sent to any address at your domain, including misspelled or unused ones. It is convenient, but it also forwards a lot of spam to Gmail, so many people forward only specific addresses."
related:
  [
    "forwarding-vs-sending-what-forwarding-cannot-do",
    "gmail-send-mail-as-ending-january-2027",
    "custom-domain-emails-going-to-spam",
  ]
---

To forward custom domain email to Gmail, create a forwarder for `you@yourbiz.com` that points at your Gmail address, using your web host's forwarders, Cloudflare Email Routing or a forwarding service. Then send a test and confirm it arrives. Forwarding keeps working after January 2027, but it only receives mail; it cannot send.

[Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says forwarding from a third-party provider into Gmail is unchanged, while "Send as" for non-Google addresses, Gmailify and POP fetching end. So forwarding is the safe half of the setup. This guide covers the three common ways and the mistakes that cause lost or spammy mail.

## Which way should you forward?

| Method                                       | Best for                                          | Cost and catch                                  |
| -------------------------------------------- | ------------------------------------------------- | ----------------------------------------------- |
| Host forwarder (cPanel, GoDaddy and similar) | You already have hosting or a mailbox plan        | Usually included; depends on your host          |
| Cloudflare Email Routing                     | Your DNS is on Cloudflare and you have no mailbox | Receive-only; check Cloudflare's current limits |
| Forwarding service                           | Your registrar or DNS host has no forwarding      | Check the provider's page for price and limits  |

All three do the same job: accept mail for your domain and re-send it to Gmail. For the difference between that and sending, read [forwarding vs sending: what forwarding cannot do](/blog/forwarding-vs-sending-what-forwarding-cannot-do).

## How do I forward email from my web host?

Most hosts call it a forwarder. The exact menu names vary, so check your host's documentation. Two we have written up:

- **cPanel hosting:** in cPanel, open **Email → Forwarders → Add Forwarder**, enter your business address and your Gmail address as the destination. See the [cPanel guide](/help/cpanel).
- **GoDaddy:** in the Email & Office Dashboard, open the mailbox and look for **Forwarding** (the name varies by plan). Confirm the forwarding address if GoDaddy asks. See the [GoDaddy guide](/help/godaddy).

If you keep a real mailbox at the host, forwarding can leave a copy there or not; look for a "keep a copy" option so you do not lose mail if Gmail rejects something.

## How do I forward with Cloudflare Email Routing?

If your domain's DNS is on Cloudflare, Email Routing can receive mail for any address you choose and forward it to a destination address, such as your Gmail. It adds the needed MX and SPF records for you. You verify the destination address by clicking a link Cloudflare emails to it.

Email Routing cannot send. Our [Cloudflare setup guide](/help/cloudflare) and the [Email Routing guide](/guides/send-from-gmail-cloudflare-email-routing) cover pairing it with a sending option.

## How do I test that the forward works?

1. Send a message to `you@yourbiz.com` from an unrelated account, ideally a different provider than Gmail.
2. Check Gmail's inbox, then Spam. Forwarded mail sometimes lands in Spam on the first try.
3. Open the message and look at the headers (three-dot menu, **Show original**). Our guide to [reading Show original](/blog/read-gmail-show-original-spf-dkim-dmarc) explains the results.
4. Reply to a forwarded message and notice the From address. It will be your Gmail address, not your domain.
5. Test every address you forward, not just one.

## Common pitfalls

- **Forwarding loops.** If `you@yourbiz.com` forwards to Gmail and Gmail forwards back (or two forwarders point at each other), mail bounces in circles. Forward in one direction only.
- **Spam and SPF.** A forwarding server is not in the original sender's SPF record, so SPF can fail after the hop. Messages with valid DKIM usually survive. If a sender has neither, Gmail may mark it as spam. Fixing your own sending side is a separate topic; see [custom domain emails going to spam](/blog/custom-domain-emails-going-to-spam).
- **Catch-all forwarding.** It forwards everything sent to any address at your domain, including guesses and junk. Prefer named addresses unless you truly need a catch-all.
- **Forwarding to an address that forwards on.** Chains add delay and failure points. Point at the final inbox.
- **Mailbox full or deleted at the host.** Mail can bounce before it forwards.
- **Existing MX records.** Only one mail setup should own your domain's MX records. Adding Email Routing or a service replaces the old receiving path.

## Forwarding does not send

Forwarding gets mail into Gmail. Replying as `you@yourbiz.com` was the job of Gmail's Send mail as, which ends in January 2027 for non-Google addresses. Your options include your host's webmail, a mail app such as Thunderbird, a Google Workspace address or a tool that restores the From picker. We compare them in [Gmail Send As alternatives](/blog/gmail-send-as-alternatives-2027) and explain what else survives in [which Gmail aliases survive](/guides/which-gmail-aliases-survive).

## Should I stop using Gmail's old POP fetch now?

If Gmail currently pulls your mailbox over POP, that feature ends in January 2027 per Google's notice, and Google says Gmail may restrict new configurations earlier. Switch to forwarding while both paths still work, confirm a few days of mail arrives, then remove the POP entry. Mail Gmail already fetched stays in your account. Our [POP3 alternative guide](/guides/pop3-alternative) has the details.

## What if I want a copy at my host as well?

Many hosts let a mailbox keep mail and forward a copy at the same time. If you also read mail through Gmail and a mail app, decide which place is the "source of truth" so you do not answer the same message twice. A simple rule is to keep the mailbox at the host as the archive and treat Gmail as the working inbox.

## What to do next

Set up forwarding now so incoming mail is safe, then decide how you will send. If you want to keep a From picker in Gmail on desktop Chrome or Firefox, the [Send As setup guide](/docs/setup) walks through it; get the extension from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/), or in Chrome install it from GitHub via [/install](/install).
