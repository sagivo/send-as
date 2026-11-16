/** Small helpers for progressively-enhanced forms. */

let navigating = false;

/**
 * Leaves the page after a successful submit. Busy buttons stay busy until the
 * next page loads, so the form can't be submitted twice in the meantime.
 */
export function navigate(url: string) {
  navigating = true;
  window.location.href = url;
}

// Back/forward cache: a page restored after navigating away (to Stripe, Google
// or the next page) must not come back with spinning, disabled buttons.
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  navigating = false;
  document.querySelectorAll<HTMLButtonElement>("button[aria-busy]").forEach((button) => setLoading(button, false));
});

export function setLoading(button: HTMLButtonElement | null | undefined, loading: boolean) {
  if (!button) return;
  button.disabled = loading;
  button.toggleAttribute("aria-busy", loading);
  button.querySelector(".spinner")?.remove();
  if (loading) button.insertAdjacentHTML("afterbegin", '<span class="spinner" aria-hidden="true"></span>');
}

export function showFormError(form: HTMLFormElement, message: string | null) {
  const el = form.querySelector<HTMLElement>("[data-form-error]");
  if (!el) return;
  el.hidden = !message;
  const text = el.querySelector("[data-message]") ?? el;
  text.textContent = message ?? "";
}

/**
 * Handles submit: prevents default, shows a spinner, surfaces thrown errors
 * inline (and returns focus for screen readers).
 */
export function onSubmit(
  form: HTMLFormElement | null,
  handler: (data: FormData, form: HTMLFormElement) => Promise<void>,
) {
  if (!form) return;
  let submitting = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    // Disabling a button doesn't prevent requestSubmit(), another submit
    // control, or a queued submit event from starting the same mutation.
    if (submitting || navigating) return;
    submitting = true;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    showFormError(form, null);
    setLoading(button, true);
    try {
      await handler(new FormData(form), form);
    } catch (error) {
      showFormError(form, error instanceof Error ? error.message : "Something went wrong.");
      form.querySelector<HTMLElement>("[data-form-error]")?.focus();
    } finally {
      submitting = false;
      if (!navigating) setLoading(button, false);
    }
  });
}

export const field = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
