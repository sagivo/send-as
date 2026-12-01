/**
 * Canonical host: www.getsendas.com → https://getsendas.com (301, path and
 * query kept). Pages serves both custom domains from one deployment; the
 * redirect lives here so it travels with the repo. Every other host
 * (getsendas.com, *.pages.dev, localhost) passes straight through.
 *
 * Keep in sync with `site.url` in src/config/site.ts.
 */
const WWW_HOST = "www.getsendas.com";
const CANONICAL_ORIGIN = "https://getsendas.com";

export const onRequest: PagesFunction = async ({ request, next }) => {
  const url = new URL(request.url);
  if (url.hostname !== WWW_HOST) return next();
  return Response.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 301);
};
