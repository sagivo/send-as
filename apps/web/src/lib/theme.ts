import { site } from "../config/site";

export type Theme = "light" | "dark" | "system";
const KEY = "theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function getTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {}
  applyTheme();
}

/** Mirrors the inline script in BaseLayout; also keeps browser chrome color in sync. */
export function applyTheme() {
  const theme = getTheme();
  const dark = theme === "dark" || (theme === "system" && media().matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = theme === "system" ? (meta.dataset.default ?? meta.content) : site.themeColor[theme];
  });
  document.querySelectorAll<HTMLElement>("[data-theme-set]").forEach((el) => {
    el.setAttribute("aria-pressed", String(el.dataset.themeSet === theme));
  });
}

let initialized = false;

/** Wires [data-theme-toggle] (light ⇄ dark) and [data-theme-set] (toggle-button group) controls. */
export function initThemeControls() {
  if (initialized) return;
  initialized = true;
  document.addEventListener("click", (event) => {
    const target = event.target as Element;
    const toggle = target.closest("[data-theme-toggle]");
    if (toggle) {
      setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
      return;
    }
    const option = target.closest<HTMLElement>("[data-theme-set]");
    if (option) setTheme(option.dataset.themeSet as Theme);
  });
  media().addEventListener("change", () => getTheme() === "system" && applyTheme());
  applyTheme();
}
