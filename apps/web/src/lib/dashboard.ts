import type { Me } from "@fast/shared";
import { getPlan } from "@fast/shared";
import { ApiError } from "./api";
import { showLoadError } from "./load-error";
import { getMe, setAuthHint } from "./session";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("") || "?";

/** Renders the user's photo, or their initials, into every [data-me-avatar]. */
export function renderAvatars(user: Me["user"]) {
  document.querySelectorAll<HTMLElement>("[data-me-avatar]").forEach((el) => {
    el.replaceChildren();
    if (user.image) {
      const img = document.createElement("img");
      img.src = user.image;
      img.alt = "";
      img.className = "size-full object-cover";
      img.referrerPolicy = "no-referrer";
      // Expired or rate-limited remote photos (e.g. Google's) fall back to initials.
      img.onerror = () => (el.textContent = initials(user.name));
      el.append(img);
    } else {
      el.textContent = initials(user.name);
    }
  });
}

/** Fills [data-me="name|email|firstName|plan"] and toggles [data-show-plan] and [data-admin-only]. */
export function renderMe(me: Me) {
  const values: Record<string, string> = {
    name: me.user.name,
    firstName: me.user.name.split(/\s+/)[0] ?? "",
    email: me.user.email,
    plan: getPlan(me.plan).name,
  };
  document.querySelectorAll<HTMLElement>("[data-me]").forEach((el) => {
    el.textContent = values[el.dataset.me!] ?? "";
  });
  document.querySelectorAll<HTMLElement>("[data-show-plan]").forEach((el) => {
    const wanted = el.dataset.showPlan!; // "free" | "paid" | a plan id
    el.hidden = !(wanted === me.plan || (wanted === "paid" && me.plan !== "free"));
  });
  document.querySelectorAll<HTMLElement>("[data-admin-only]").forEach((el) => (el.hidden = !me.isAdmin));
  renderAvatars(me.user);
}

let loadErrorShown = false;

/**
 * Loads the current user for dashboard pages, or sends them to sign in.
 * Every page script can call this — the request is shared. On failure the
 * returned promise never settles, so page scripts simply stop.
 */
export async function requireMe(): Promise<Me> {
  try {
    const me = await getMe();
    setAuthHint(true);
    return me;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      setAuthHint(false);
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace(`/signin?next=${next}`);
    } else if (!loadErrorShown) {
      loadErrorShown = true;
      showLoadError(error);
    }
    return new Promise<never>(() => {});
  }
}

/** Reads and removes one-shot query params like ?welcome=1 so refreshes stay clean. */
export function consumeParams(...names: string[]): Record<string, string | null> {
  const url = new URL(window.location.href);
  const result: Record<string, string | null> = {};
  for (const name of names) {
    result[name] = url.searchParams.get(name);
    url.searchParams.delete(name);
  }
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  return result;
}

export const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "—";
