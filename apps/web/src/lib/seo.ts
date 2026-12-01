import { pricing } from "../config/pricing";
import { site } from "../config/site";

/**
 * The public URL path of a page. Pages build to `pricing.html` (clean URLs:
 * build.format "file"), so `Astro.url.pathname` is "/pricing.html" at build
 * time but "/pricing" in production.
 */
export const cleanPath = (pathname: string) => pathname.replace(/(?:\/index)?\.html$/, "").replace(/\/$/, "") || "/";

/** schema.org helpers — rich results for organization, software and articles. */
const abs = (path: string) => new URL(path, site.url).href;

export const organizationLd = () => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: site.company,
  url: site.url,
  logo: abs("/icon-512.png"),
  email: site.supportEmail,
  sameAs: Object.values(site.social),
});

export const websiteLd = () => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: site.name,
  url: site.url,
  description: site.description,
});

export const softwareLd = () => ({
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: site.name,
  description: site.description,
  url: site.url,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Chrome, Firefox",
  license: "https://opensource.org/license/mit",
  // One per-address monthly price. Billing isn't live, so it is marked as pre-order.
  offers: {
    "@type": "Offer",
    name: "Per send-as address",
    price: String(pricing.pricePerAddress),
    priceCurrency: pricing.currency,
    availability: "https://schema.org/PreOrder",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: String(pricing.pricePerAddress),
      priceCurrency: pricing.currency,
      billingDuration: 1,
      billingIncrement: 1,
      unitCode: "MON",
      referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitText: "address" },
    },
    url: abs("/pricing"),
  },
});

export const faqLd = (faqs: { q: string; a: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((faq) => ({
    "@type": "Question",
    name: faq.q,
    acceptedAnswer: { "@type": "Answer", text: faq.a },
  })),
});

export const breadcrumbLd = (items: { name: string; path: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: item.name,
    item: abs(item.path),
  })),
});

export const articleLd = (post: {
  title: string;
  description: string;
  path: string;
  image: string;
  publishedTime: Date;
  modifiedTime?: Date;
  author: string;
}) => ({
  "@context": "https://schema.org",
  "@type": "BlogPosting",
  headline: post.title,
  description: post.description,
  image: abs(post.image),
  url: abs(post.path),
  mainEntityOfPage: abs(post.path),
  datePublished: post.publishedTime.toISOString(),
  dateModified: (post.modifiedTime ?? post.publishedTime).toISOString(),
  // The default byline is the team (an Organization); named authors are people.
  author:
    post.author === site.author
      ? { "@type": "Organization", name: site.author, url: site.url }
      : { "@type": "Person", name: post.author },
  publisher: {
    "@type": "Organization",
    name: site.company,
    logo: { "@type": "ImageObject", url: abs("/icon-512.png") },
  },
});
