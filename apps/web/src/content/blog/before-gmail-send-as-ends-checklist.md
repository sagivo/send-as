---
title: "Before Gmail Send As Ends: A Dated Checklist (2027)"
description: "What to do before Gmail send as ends in January 2027: a dated checklist covering forwarding, testing a replacement, SPF, DKIM, DMARC and contacts."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Setup"]
faqs:
  - q: "What should I do before Gmail send as ends?"
    a: "List every address you send as, confirm forwarding into Gmail works, choose and test a replacement, check SPF, DKIM and DMARC, and export your contacts. Keep your existing Send mail as entries until the replacement has passed a real test."
  - q: "Should I delete my Send mail as entries now?"
    a: "No. Google says third-party Send as still works until January 2027. Deleting an entry early removes a working fallback. Remove it only after your replacement has been tested."
  - q: "When should I test my replacement?"
    a: "As early as possible, ideally in December. Send to an address at a different provider and check headers for SPF, DKIM and DMARC passes. Testing on the first day of the cut-off leaves no fallback if something is wrong."
  - q: "Do I need to change my incoming mail setup?"
    a: "Usually not. Google says forwarding from a third-party provider into Gmail keeps working. Verify that it does today, and note that some providers limit or charge for forwarding."
related:
  [
    "gmail-send-mail-as-ending-january-2027",
    "check-if-gmail-uses-send-mail-as-or-pop",
    "spf-dkim-dmarc-explained-for-gmail-senders",
  ]
---

Before Gmail send as ends in January 2027, do five things: list what you send as, check forwarding, pick and test a replacement, check SPF, DKIM and DMARC, and save your contacts. Do not delete anything early. [Google says](https://support.google.com/mail/answer/17101213?hl=en) the features keep working until then, though Gmail may restrict new configurations (checked 2026-12-01).

## Now: take stock (this week)

- [ ] Audit your Gmail settings for every Send mail as address and POP account. Our [five-minute audit](/blog/check-if-gmail-uses-send-mail-as-or-pop) shows how.
- [ ] Mark which are unaffected (Workspace addresses, Gmail-to-Gmail aliases) and which are third-party.
- [ ] **Do not delete existing entries.** They are your fallback until a replacement works.
- [ ] Write down, for each affected address, how it can send: your host's SMTP login, or an email provider API key.
- [ ] Export contacts for the addresses you use, and save any canned replies or signatures you keep in Gmail. Do not assume you can recover these once something is switched off.

## Now: check that forwarding works

Forwarding is not changing, but you should have proof it works. From an address at a different provider, send a message to each custom-domain address and confirm it reaches Gmail. Some providers limit or charge for forwarding ([details by provider](/guides/pop3-alternative)). If you read a Yahoo or similar account via POP, you need a plan for that too.

## December: choose and test a replacement

1. Choose your route. The overview of options is in [our pillar post](/blog/gmail-send-mail-as-ending-january-2027). Google suggests your provider's site or app, a desktop client over IMAP and SMTP, or Workspace for a custom domain.
2. Set it up for one address first.
3. Send a test to an address at an unrelated provider, then open the message's headers (in Gmail: More, Show original) and check that SPF, DKIM and DMARC say PASS.
4. Reply to a real message and check the reply is threaded and shows your domain.
5. Decide where your sent copies will live, since your Sent folder will no longer be filled by Gmail. See [filing a sent copy in Gmail](/guides/file-a-sent-copy-in-gmail).

## December: check SPF, DKIM and DMARC

Sending from a new route often changes which server sends your mail. Your domain's DNS must authorize it, or mail may go to spam or be rejected.

| Record | What to check                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------ |
| SPF    | One TXT record per domain that includes every service sending as you. Merge, never add a second record |
| DKIM   | Your provider publishes a signing key in DNS. Confirm it passes in the headers                         |
| DMARC  | A policy at `_dmarc.yourdomain`. Starting at `p=none` with a report address is a safe start            |

Our post [SPF, DKIM and DMARC explained](/blog/spf-dkim-dmarc-explained-for-gmail-senders) goes through each one.

## Mid-January: the cut-off window

- [ ] Re-test your replacement end to end.
- [ ] Expect that the Send mail as picker in Gmail may stop offering your third-party address at any point from January.
- [ ] Tell colleagues or clients who share the setup what changed.
- [ ] Leave your old entries alone until you see the change happen, then remove leftovers.

## After the change

- [ ] Confirm your replacement still works; if it adds to Gmail's page, watch for Gmail layout changes.
- [ ] Remove dead Send mail as and POP entries so nobody picks one by mistake.
- [ ] Check your provider's quotas and your DMARC reports for unexpected failures.

## What if I run out of time?

If January arrives and you have no replacement, you can still receive everything: forwarding is not changing. The fallback for sending is your provider's own website or app, which needs nothing from Gmail. It is not elegant, but it works the same day. Choose that first if you are short on time, then take your time moving to something more comfortable.

## Who should I tell?

Anyone who replies from a shared address, plus the person who manages your domain's DNS if it is not you. Send them the worksheet from your audit. People often learn about a change like this only when a reply bounces or lands in a recipient's spam folder.

## What to do next

If you have a custom domain on a regular host and want to keep Gmail's compose window, the [setup guide](/docs/setup) walks through [Send As](/install), one open-source option for desktop Chrome and Firefox. It is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) (Chrome installs from GitHub for now), has no mobile support and no charge during the beta because billing is not live. If you would rather not depend on a browser extension, Workspace or your provider's app are legitimate choices.
