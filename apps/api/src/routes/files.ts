import { Hono } from "hono";
import type { AppEnv } from "../types";

/** Public, immutable files from R2 (keys contain a random UUID). */
const PUBLIC_PREFIXES = ["avatars/"];

export const fileRoutes = new Hono<AppEnv>().get("/files/*", async (c) => {
  // c.req.path is already percent-decoded.
  const key = c.req.path.replace(/^\/api\/files\//, "");
  if (!PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix)) || key.includes("..")) {
    return c.json({ error: "Not found" }, 404);
  }

  const object = await c.env.STORAGE.get(key, { onlyIf: c.req.raw.headers });
  if (!object) return c.json({ error: "Not found" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");

  // A precondition matched, so R2 returned no body: 304 for cache revalidation
  // (If-None-Match / If-Modified-Since), 412 for If-Match / If-Unmodified-Since.
  if (!("body" in object)) {
    const revalidating = c.req.header("if-none-match") || c.req.header("if-modified-since");
    return new Response(null, { status: revalidating ? 304 : 412, headers });
  }
  return new Response(object.body, { headers });
});
