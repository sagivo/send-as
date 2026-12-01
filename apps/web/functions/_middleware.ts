/**
 * Dashboard and admin guard at the edge: visitors without a session cookie are
 * redirected to /signin before any HTML is sent (no flash of the app shell).
 * The cookie is fully validated by the API on the first request.
 *
 * Only runs for routes listed in public/_routes.json.
 */
const SESSION_COOKIES = ["__Secure-better-auth.session_token", "better-auth.session_token"];

export const onRequest: PagesFunction = async ({ request, next }) => {
  const url = new URL(request.url);
  const guarded = ["/dashboard", "/admin"].some((base) => url.pathname === base || url.pathname.startsWith(`${base}/`));
  if (guarded) {
    const cookie = request.headers.get("cookie") ?? "";
    const hasSession = SESSION_COOKIES.some((name) => cookie.includes(`${name}=`));
    if (!hasSession) {
      const signin = new URL("/signin", url);
      signin.searchParams.set("next", url.pathname + url.search);
      return Response.redirect(signin.toString(), 302);
    }
  }
  return next();
};
