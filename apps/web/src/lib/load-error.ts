/** Surface account-load failures and provide a retry on any layout. */
export function showLoadError(error: unknown, parent = document.querySelector("main")) {
  const alert = document.createElement("div");
  alert.className = "alert alert-danger mb-6 items-center";
  alert.setAttribute("role", "alert");
  alert.innerHTML = '<p class="flex-1"></p><button type="button" class="btn btn-secondary btn-sm">Try again</button>';
  alert.querySelector("p")!.textContent =
    error instanceof Error && error.message ? error.message : "We couldn't load your account.";
  alert.querySelector("button")!.addEventListener("click", () => window.location.reload());
  parent?.prepend(alert);
}
