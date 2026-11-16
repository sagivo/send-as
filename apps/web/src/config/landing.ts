/**
 * Landing page copy. Swap this file per product — components stay the same.
 * Icons are names from lucide-static (https://lucide.dev/icons).
 */
export const hero = {
  badge: { label: "New", text: "Now with one-click billing" },
  title: "Turn your idea into a product people pay for",
  highlight: "people pay for",
  subtitle:
    "Everything you need to launch — sign-in, payments, emails and analytics — already wired together. Skip the boilerplate and spend your time on what makes your product unique.",
  primaryCta: { label: "Get started free", href: "/signup" },
  secondaryCta: { label: "See pricing", href: "/pricing" },
  proof: { count: "2,400+", text: "makers launched faster this year" },
};

export const logos = ["Northwind", "Globex", "Initech", "Umbrella", "Hooli", "Stark"];

export const features = {
  eyebrow: "Features",
  title: "Everything you need, nothing you don't",
  subtitle: "A focused toolkit that handles the busywork so you can focus on your customers.",
  items: [
    {
      icon: "Zap",
      title: "Fast by default",
      text: "Pages are static and served from 300+ cities. Your users get instant loads on any device.",
    },
    {
      icon: "ShieldCheck",
      title: "Secure accounts",
      text: "Email & password or Google sign-in, verified emails, password resets and rate limiting built in.",
    },
    {
      icon: "CreditCard",
      title: "Payments that just work",
      text: "Subscriptions with Stripe Checkout and a self-serve billing portal. No custom billing code.",
    },
    {
      icon: "Mail",
      title: "Emails people read",
      text: "Beautiful transactional emails for verification, password resets and onboarding.",
    },
    {
      icon: "ChartLine",
      title: "Know what works",
      text: "Product analytics out of the box, so every decision is backed by real usage data.",
    },
    {
      icon: "Smartphone",
      title: "Mobile first",
      text: "Designed for thumbs. Every screen feels at home on phones, tablets and desktops.",
    },
  ],
};

export const steps = {
  eyebrow: "How it works",
  title: "From sign-up to value in minutes",
  items: [
    { title: "Create your account", text: "Sign up with email or Google in seconds. No credit card required." },
    { title: "Set things up", text: "A guided dashboard walks you through the essentials, one step at a time." },
    { title: "Grow with Pro", text: "Upgrade when you're ready. Cancel anytime from your billing settings." },
  ],
};

export const testimonials = [
  {
    quote: "We shipped in a weekend what used to take us a month. The polish is unreal.",
    name: "Maya Chen",
    role: "Founder, Northwind",
  },
  {
    quote: "Finally a product that respects my time. Setup took minutes and it just works.",
    name: "Daniel Okafor",
    role: "Indie hacker",
  },
  {
    quote: "Our conversion rate doubled after switching. Customers love the experience.",
    name: "Sofia Rossi",
    role: "Head of Growth, Globex",
  },
];

export const faqs = [
  {
    q: "Is there a free plan?",
    a: "Yes. The Free plan is free forever and includes the core features. Upgrade to Pro whenever you need more.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Absolutely. Manage or cancel your subscription from the billing page in one click. You keep Pro until the end of your billing period.",
  },
  {
    q: "Do you offer refunds?",
    a: "If you're not happy within the first 14 days, email us and we'll refund you — no questions asked.",
  },
  {
    q: "Is my data secure?",
    a: "Your data is encrypted in transit and at rest, and runs on Cloudflare's global network. We never sell your data.",
  },
  { q: "Do you support teams?", a: "Not yet — it's on our roadmap. Reach out if you'd like early access." },
];

export const cta = {
  title: "Ready to get started?",
  subtitle: "Join thousands of makers who launch faster. Free forever, no credit card required.",
  button: { label: "Create your free account", href: "/signup" },
};
