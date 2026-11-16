import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { site } from "../config/site";
import { getPosts } from "../lib/blog";

export const GET: APIRoute = async (context) => {
  const posts = await getPosts();
  return rss({
    title: `${site.name} Blog`,
    description: site.description,
    site: context.site!,
    trailingSlash: false, // match the canonical URLs (/blog/post, not /blog/post/)
    xmlns: { atom: "http://www.w3.org/2005/Atom" },
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.pubDate,
      link: `/blog/${post.id}`,
      categories: post.data.tags,
      author: `${site.supportEmail} (${post.data.author})`,
    })),
    customData: `<language>${site.lang}</language><atom:link href="${new URL("/rss.xml", context.site)}" rel="self" type="application/rss+xml"/>`,
  });
};
