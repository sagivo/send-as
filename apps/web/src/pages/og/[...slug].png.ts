import type { APIRoute, GetStaticPaths } from "astro";
import { site } from "../../config/site";
import { getPosts } from "../../lib/blog";
import { pngResponse } from "../../lib/icons";
import { renderOgImage } from "../../lib/og";

export const getStaticPaths = (async () => {
  const posts = await getPosts();
  return [
    { params: { slug: "default" }, props: { title: site.tagline, subtitle: site.description } },
    {
      params: { slug: "pricing" },
      props: {
        eyebrow: "Pricing",
        title: "$10 per address, per month",
        subtitle: "As many addresses as you need. Billing isn't live yet: every feature works during the beta.",
      },
    },
    {
      params: { slug: "blog" },
      props: {
        eyebrow: "Blog",
        title: "Guides & updates",
        subtitle: `Gmail, custom domains and sending, from the ${site.name} team.`,
      },
    },
    ...posts.map((post) => ({
      params: { slug: `blog/${post.id}` },
      props: { eyebrow: post.data.tags[0] ?? "Blog", title: post.data.title, subtitle: post.data.description },
    })),
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  pngResponse(await renderOgImage(props as Parameters<typeof renderOgImage>[0]));
