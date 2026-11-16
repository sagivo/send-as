type ToastType = "success" | "error" | "info";

const ICONS: Record<ToastType, string> = {
  success: '<path d="M20 6 9 17l-5-5"/>',
  error: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
};
const COLORS: Record<ToastType, string> = {
  success: "text-success",
  error: "text-danger",
  info: "text-brand",
};

function container(): HTMLElement {
  let el = document.getElementById("toasts");
  if (!el) {
    el = document.createElement("div");
    el.id = "toasts";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.className =
      "pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 p-4 pt-[max(1rem,env(safe-area-inset-top))] sm:inset-x-auto sm:right-0 sm:items-end";
    document.body.append(el);
  }
  return el;
}

export function toast(message: string, type: ToastType = "success", duration = 4500) {
  const el = document.createElement("div");
  el.className =
    "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-lg shadow-black/5 transition duration-300 translate-y-[-8px] opacity-0";
  el.innerHTML = `<svg class="mt-0.5 size-4 shrink-0 ${COLORS[type]}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[type]}</svg><p class="flex-1 font-medium"></p>`;
  el.querySelector("p")!.textContent = message;
  if (type === "error") el.setAttribute("role", "alert"); // announced immediately
  container().append(el);
  requestAnimationFrame(() => el.classList.remove("translate-y-[-8px]", "opacity-0"));
  setTimeout(() => {
    el.classList.add("opacity-0");
    setTimeout(() => el.remove(), 300);
  }, duration);
}

const FLASH_KEY = "flash";

/** Shows a toast on the next page load (e.g. after a redirect). */
export function flash(message: string, type: ToastType = "success") {
  try {
    sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type }));
  } catch {}
}

export function showFlash() {
  try {
    const raw = sessionStorage.getItem(FLASH_KEY);
    if (!raw) return;
    sessionStorage.removeItem(FLASH_KEY);
    const { message, type } = JSON.parse(raw) as { message: string; type: ToastType };
    toast(message, type);
  } catch {}
}
