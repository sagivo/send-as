/**
 * What the pricing page shows. SendAs Bridge is free and open source (MIT).
 * The paid tiers are a plan, not a product: there is no checkout and nothing
 * can be bought. The idea is a licence key checked offline inside the
 * extension (so there is still no account and no server). Decision pending.
 */
export interface PricingTier {
  id: "free" | "solo" | "team";
  name: string;
  description: string;
  /** Whole USD per month, shown only when `planned`. */
  price: number;
  /** Not available yet; shown for transparency, with no purchase button. */
  planned: boolean;
  features: string[];
}

export const pricing = {
  currency: "USD",
  note: "Billing isn't live yet. Everything is free during the beta, and nothing on this page can be purchased.",
  tiers: [
    {
      id: "free",
      name: "Free and open source",
      description: "The whole extension and the relay, under the MIT licence.",
      price: 0,
      planned: false,
      features: [
        "Unlimited addresses during the beta",
        "Direct send through Resend, Postmark, SendGrid or Mailgun",
        "Your own relay for SMTP hosts (cPanel, GoDaddy…)",
        "SPF, DKIM and DMARC check",
        "No account, no tracking, no backend",
      ],
    },
    {
      id: "solo",
      name: "Solo licence",
      description: "Planned: support the project for one address.",
      price: 5,
      planned: true,
      features: ["1 address", "Per address, per month", "Licence key checked offline in the extension"],
    },
    {
      id: "team",
      name: "Team licence",
      description: "Planned: a small business with several addresses.",
      price: 15,
      planned: true,
      features: ["Up to 5 addresses", "Flat price per month", "Licence key checked offline in the extension"],
    },
  ] satisfies PricingTier[],
};

export const formatTierPrice = (tier: PricingTier) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: pricing.currency, maximumFractionDigits: 0 }).format(
    tier.price,
  );
