const BASE = "https://redirect.invalid";

/**
 * Only allow same-origin relative redirects (prevents open redirects). The
 * value is parsed exactly as the browser will, so tricks like "//evil.com",
 * "/\evil.com" or "/\t/evil.com" (tabs and newlines are stripped) can't escape.
 */
export function safeRedirect(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next?.startsWith("/")) return fallback;
  try {
    const url = new URL(next, BASE);
    if (url.origin === BASE) return url.pathname + url.search + url.hash;
  } catch {}
  return fallback;
}
