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

  // HTTP validators have precedence: entity tags override their date-based
  // counterparts. Don't let an ignored date suppress a valid response in R2.
  const conditions = new Headers(c.req.raw.headers);
  if (conditions.has("if-match")) conditions.delete("if-unmodified-since");
  if (conditions.has("if-none-match")) conditions.delete("if-modified-since");
  for (const name of ["if-modified-since", "if-unmodified-since"]) {
    if (conditions.has(name) && !Number.isFinite(Date.parse(conditions.get(name)!))) conditions.delete(name);
  }
  const object = await c.env.STORAGE.get(key, { onlyIf: conditions });
  if (!object) return c.json({ error: "Not found" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("last-modified", object.uploaded.toUTCString());
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");

  const status = preconditionStatus(conditions, object);
  if (status !== 200) {
    if (status === 412) headers.set("cache-control", "no-store");
    return new Response(null, { status, headers });
  }

  // R2 can reject If-Unmodified-Since at millisecond precision even though
  // HTTP dates have second precision. Fetch the immutable body in that case;
  // a bodyless R2 response is not necessarily an HTTP 304 or 412.
  const full = "body" in object ? object : await c.env.STORAGE.get(key);
  if (!full) return c.json({ error: "Not found" }, 404);
  return new Response(full.body, { headers });
});

/** RFC 9110 §13.2.2: failed preconditions precede cache validators. */
function preconditionStatus(headers: Headers, object: Pick<R2Object, "httpEtag" | "uploaded">): 200 | 304 | 412 {
  const uploaded = Math.floor(object.uploaded.getTime() / 1000);
  const date = (name: string) => Math.floor(Date.parse(headers.get(name) ?? "") / 1000);
  const matches = (value: string, weak = false) =>
    value.trim() === "*" ||
    (value.match(/(?:W\/)?"[^"]*"/g) ?? []).some((tag) => (weak ? tag.replace(/^W\//, "") : tag) === object.httpEtag);

  const match = headers.get("if-match");
  if (match !== null ? !matches(match) : uploaded > date("if-unmodified-since")) return 412;
  const noneMatch = headers.get("if-none-match");
  if (noneMatch !== null ? matches(noneMatch, true) : uploaded <= date("if-modified-since")) return 304;
  return 200;
}
