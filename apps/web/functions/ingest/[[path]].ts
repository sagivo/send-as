/**
 * PostHog reverse proxy (/ingest/* → PostHog cloud), so analytics aren't
 * dropped by ad blockers. Region must match src/config/site.ts.
 */
import { posthogHosts, site } from "../../src/config/site";

const hosts = posthogHosts(site.analytics.posthogRegion);

export const onRequest: PagesFunction = async ({ request }) => {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/ingest/, "");
  // Assign the pathname instead of resolving it as a URL: a path starting
  // with // (or /\) must never replace the configured upstream host.
  const target = new URL(path.startsWith("/static/") ? hosts.assets : hosts.api);
  target.pathname = path;
  target.search = url.search;

  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("authorization");
  headers.set("host", target.host);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-forwarded-for", ip);

  return fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    redirect: "manual",
  });
};
