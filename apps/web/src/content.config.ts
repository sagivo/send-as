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
    tags: z.array(z.string()).default([]),
    /** Drafts are visible in `bun dev` but excluded from builds. */
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
