import { getCollection, type CollectionEntry } from "astro:content";

export type Post = CollectionEntry<"blog">;

/** Published posts, newest first. Drafts show up only in development. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection("blog", ({ data }) => import.meta.env.DEV || !data.draft);
  // Newest first; same-day posts fall back to the slug so the order is stable between builds.
  return posts.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf() || a.id.localeCompare(b.id));
}

/** URL segment for a topic: "Privacy & security" -> "privacy-security". */
export const tagSlug = (tag: string) =>
  tag
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Topic hubs: every tag with its posts, most-used first. */
export function groupByTag(posts: Post[]) {
  const groups = new Map<string, Post[]>();
  for (const post of posts) for (const tag of post.data.tags) groups.set(tag, [...(groups.get(tag) ?? []), post]);
  return [...groups]
    .map(([tag, items]) => ({ tag, slug: tagSlug(tag), posts: items }))
    .sort((a, b) => b.posts.length - a.posts.length || a.tag.localeCompare(b.tag));
}

/**
 * "Keep reading": posts named in `related` first, then the rest ranked by shared tags
 * (a shared primary tag counts double), newest first on ties. Internal links between related
 * articles are what lets a topic cluster rank together.
 */
export function relatedPosts(post: Post, posts: Post[], count = 3): Post[] {
  const others = posts.filter((p) => p.id !== post.id);
  const pinned = post.data.related.flatMap((id) => others.find((p) => p.id === id) ?? []);
  const score = (p: Post) =>
    p.data.tags.reduce((sum, tag) => sum + (post.data.tags.includes(tag) ? (tag === post.data.tags[0] ? 2 : 1) : 0), 0);
  const ranked = others
    .filter((p) => !pinned.includes(p))
    .map((p) => ({ p, score: score(p) }))
    .sort((a, b) => b.score - a.score);
  return [...pinned, ...ranked.map((r) => r.p)].slice(0, count);
}

export function readingTime(body: string | undefined): string {
  const words = (body ?? "").trim().split(/\s+/).length;
  return `${Math.max(1, Math.round(words / 230))} min read`;
}

export const formatPostDate = (date: Date) =>
  date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
