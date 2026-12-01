import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { site } from "./config/site";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    /** ~150 characters — used for meta description, cards and RSS. */
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    author: z.string().default(site.author),
    /** The first tag is the primary topic (shown on cards, OG image and the tag hub). */
    tags: z.array(z.string()).default([]),
    /** Question-and-answer pairs: rendered visibly at the end of the post and emitted as FAQPage JSON-LD. */
    faqs: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
    /** Slugs of posts to show first under "Keep reading". Otherwise related posts are picked by shared tags. */
    related: z.array(z.string()).default([]),
    /** Drafts are visible in `bun dev` but excluded from builds. */
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
