const HINT_KEY = "auth";

/**
 * The session cookie is httpOnly, so static pages can't read it. We keep a
 * tiny "signed in" hint in localStorage to swap header buttons before paint
 * (the inline script in BaseLayout reads the same key). It's only a UI hint —
 * the API is always the source of truth. No imports: every page loads this.
 */
export function hasAuthHint(): boolean {
  try {
    return !!localStorage.getItem(HINT_KEY);
  } catch {
    return false;
  }
}

export function setAuthHint(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(HINT_KEY, "1");
    else localStorage.removeItem(HINT_KEY);
  } catch {}
  document.documentElement.toggleAttribute("data-auth", signedIn);
}
