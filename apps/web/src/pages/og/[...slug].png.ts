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
        title: "Simple pricing that scales with you",
        subtitle: "Start free. Upgrade when you're ready.",
      },
    },
    {
      params: { slug: "blog" },
      props: { eyebrow: "Blog", title: "Ideas, guides & updates", subtitle: `Lessons from the ${site.name} team.` },
    },
    ...posts.map((post) => ({
      params: { slug: `blog/${post.id}` },
      props: { eyebrow: post.data.tags[0] ?? "Blog", title: post.data.title, subtitle: post.data.description },
    })),
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  pngResponse(await renderOgImage(props as Parameters<typeof renderOgImage>[0]));
