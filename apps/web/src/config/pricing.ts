/**
 * What the pricing page shows: ONE price. $5 per send-as address per month, for
 * as many addresses as you need (Stripe: one recurring per-unit price, quantity
 * = number of addresses). No free tier, no team plan.
 *
 * Billing is NOT live: nothing can be bought yet and no Stripe link exists.
 * The code is MIT; the licence pays for the store-built extension, updates and
 * support. A licence is a signed key checked offline inside the extension (no
 * account, no server, no mail data).
 */
export const pricing = {
  currency: "USD",
  /** Whole USD per address per month. */
  pricePerAddress: 5,
  live: false,
  note: "Billing isn't live yet. While SendAs Bridge is in beta every feature works without a licence, and nothing on this page can be purchased.",
  features: [
    "Unlimited addresses: you pay $5 for each one",
    "Direct send through Resend, Postmark, SendGrid or Mailgun",
    "Your own relay for SMTP hosts (cPanel, GoDaddy…)",
    "SPF, DKIM and DMARC check, Gmail filter helper",
    "Licence key checked offline: no account, no tracking, nothing through our servers",
  ],
  /** Worked examples shown as a table. */
  examples: [1, 2, 3, 5, 10],
};

export const monthlyCost = (addresses: number) => addresses * pricing.pricePerAddress;

export const formatUsd = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: pricing.currency, maximumFractionDigits: 0 }).format(
    amount,
  );
