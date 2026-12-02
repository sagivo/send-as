import { PUBLIC_GOOGLE_CLIENT_ID, PUBLIC_HOSTED_URL } from "astro:env/client";
import { formatUsd, monthlyCost, pricing } from "../../config/pricing";
import { toast } from "../toast";
import {
  ApiError,
  createApi,
  domainOf,
  formatCents,
  gmailFilterLink,
  isFreeWebmail,
  isPastDue,
  isSubscribed,
  recordName,
  type Address,
  type DomainState,
  type Me,
} from "./api";
import { h } from "./dom";
import { STEPS, stepOf, viewFor, type View } from "./flow";
import { googleAuthUrl, readRedirect } from "./google";

/**
 * The account app at /app: sign in → add addresses & DNS → activate ($0 today with credit) → install.
 * The session token lives in this browser's localStorage (this page loads no analytics or third-party scripts).
 */

const SESSION_KEY = "sendas.session";
const OAUTH_KEY = "sendas.oauth";

interface Session {
  token: string;
  email: string;
}

const root = document.getElementById("account-root")!;
const read = <T>(store: Storage, key: string): T | null => {
  try {
    return JSON.parse(store.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};

let session = read<Session>(localStorage, SESSION_KEY);
let me: Me | null = null;
let readyToActivate = false;
let awaitingPayment = false;
let addingInDone = false;
let editingEmail: string | null = null;
let confirmingRemove: string | null = null;
let timers: ReturnType<typeof setInterval>[] = [];
const domainCache = new Map<string, DomainState>();

const api = createApi(PUBLIC_HOSTED_URL, () => session?.token ?? null);
const usd = (addresses: number) => formatUsd(monthlyCost(addresses));
const plural = (n: number) => `${n} address${n === 1 ? "" : "es"}`;

function billingNumbers(m: Me, count = m.addresses.length) {
  const unitCents = m.billing.pricePerAddressCents ?? pricing.pricePerAddress * 100;
  const monthlyCents = count * unitCents;
  const creditCents = m.billing.creditCents ?? 0;
  const appliedCredit = count > 0 ? Math.min(creditCents, monthlyCents) : creditCents;
  const dueTodayCents = count > 0 ? (m.billing.dueTodayCents ?? Math.max(0, monthlyCents - appliedCredit)) : 0;
  return { unitCents, monthlyCents, creditCents: appliedCredit, dueTodayCents };
}

function signOut() {
  session = null;
  me = null;
  readyToActivate = false;
  addingInDone = false;
  editingEmail = null;
  confirmingRemove = null;
  domainCache.clear();
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("sendas:session"));
}

// ---- building blocks ------------------------------------------------------------------------

function progress(view: View): HTMLElement {
  const current = stepOf(view);
  return h(
    "ol",
    { class: "mb-8 grid grid-cols-4 gap-2 text-xs sm:text-sm", "aria-label": "Progress" },
    ...STEPS.map((label, i) => {
      const n = i + 1;
      const state = n < current ? "done" : n === current ? "current" : "todo";
      const canJumpToSetup = n === 2 && view === "pay";
      const content = canJumpToSetup
        ? h(
            "button",
            {
              type: "button",
              class: "text-left underline-offset-4 hover:underline",
              onclick: () => {
                readyToActivate = false;
                render();
              },
            },
            label,
          )
        : label;
      return h(
        "li",
        {
          class: `border-t-4 pt-2 ${state === "todo" ? "border-border text-muted-foreground" : "border-primary text-foreground"} ${state === "current" ? "font-semibold" : ""}`,
          "aria-current": state === "current" ? "step" : undefined,
        },
        h("span", { class: "sr-only" }, state === "done" ? "Done: " : state === "current" ? "Current: " : ""),
        content,
      );
    }),
  );
}

const heading = (eyebrow: string | null, title: string, lead?: string) => [
  eyebrow ? h("p", { class: "eyebrow mb-2" }, eyebrow) : null,
  h(
    "h1",
    { class: "text-3xl font-semibold tracking-tight text-balance outline-none sm:text-4xl", tabindex: "-1" },
    title,
  ),
  lead ? h("p", { class: "mt-3 text-base text-muted-foreground text-pretty sm:text-lg" }, lead) : null,
];

function card(...children: (Node | null)[]) {
  return h("div", { class: "card mt-6 p-5 sm:p-7" }, ...children);
}

function button(label: string, onClick: (b: HTMLButtonElement) => Promise<void> | void, cls = "btn btn-primary") {
  const b = h("button", { type: "button", class: cls }, label);
  b.addEventListener("click", async () => {
    if (b.disabled) return;
    b.disabled = true;
    const text = b.textContent;
    b.replaceChildren(h("span", { class: "spinner", "aria-hidden": "true" }), text);
    try {
      await onClick(b);
    } catch (error) {
      handleError(error);
    } finally {
      if (b.isConnected) {
        b.disabled = false;
        b.textContent = text;
      }
    }
  });
  return b;
}

function copyButton(value: string, ariaLabel: string) {
  const b = h("button", { type: "button", class: "btn btn-secondary btn-sm", "aria-label": ariaLabel }, "Copy");
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      b.textContent = "Copied ✓";
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (b.isConnected) b.textContent = "Copy";
      }, 1800);
    } catch {
      toast("Couldn't copy automatically — select and copy the text manually.", "error");
    }
  });
  return b;
}

function statusBadge(a: Pick<Address, "status">) {
  return a.status === "verified"
    ? h("span", { class: "badge bg-success-soft text-success" }, "✓ Ready")
    : h("span", { class: "badge bg-warning-soft text-warning" }, "DNS needed");
}

function addressList(addresses: Address[], editable: boolean) {
  if (!addresses.length) return null;
  return h(
    "ul",
    { class: "mt-5 divide-y rounded-xl border" },
    ...addresses.map((a) => {
      const isEditing = editingEmail === a.email;
      const isConfirming = confirmingRemove === a.email;

      if (isEditing) {
        const nameInput = h("input", {
          class: "input",
          type: "text",
          value: a.name,
          placeholder: "Your name or business",
          "aria-label": `Display name for ${a.email}`,
        });
        const saveName = button(
          "Save",
          async () => {
            await api.addAddress(a.email, nameInput.value.trim());
            editingEmail = null;
            toast("Display name updated.");
            await refresh();
          },
          "btn btn-primary btn-sm",
        );
        nameInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") saveName.click();
          if (e.key === "Escape") {
            editingEmail = null;
            render();
          }
        });
        queueMicrotask(() => nameInput.focus());
        return h(
          "li",
          { class: "space-y-2.5 px-4 py-3" },
          h("p", { class: "truncate text-sm font-medium" }, a.email),
          h(
            "div",
            { class: "flex flex-wrap items-center gap-2" },
            h("div", { class: "min-w-44 flex-1" }, nameInput),
            saveName,
            h(
              "button",
              {
                type: "button",
                class: "btn btn-ghost btn-sm",
                onclick: () => {
                  editingEmail = null;
                  render();
                },
              },
              "Cancel",
            ),
          ),
        );
      }

      return h(
        "li",
        { class: "flex flex-wrap items-center gap-3 px-4 py-3", "data-address-domain": domainOf(a.email) },
        h(
          "div",
          { class: "min-w-0 flex-1" },
          h("p", { class: "truncate font-medium" }, a.email),
          h("p", { class: "text-sm text-muted-foreground" }, a.name || "No display name"),
        ),
        statusBadge(a),
        editable
          ? isConfirming
            ? h(
                "div",
                { class: "flex items-center gap-1.5" },
                button(
                  "Remove",
                  async () => {
                    await api.removeAddress(a.email);
                    confirmingRemove = null;
                    toast(`Removed ${a.email}.`, "info");
                    await refresh();
                  },
                  "btn btn-danger btn-sm",
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-ghost btn-sm",
                    onclick: () => {
                      confirmingRemove = null;
                      render();
                    },
                  },
                  "Keep",
                ),
              )
            : h(
                "div",
                { class: "flex items-center gap-1" },
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-ghost btn-sm",
                    onclick: () => {
                      editingEmail = a.email;
                      confirmingRemove = null;
                      render();
                    },
                  },
                  "Edit",
                ),
                h(
                  "button",
                  {
                    type: "button",
                    class: "btn btn-ghost btn-sm text-danger",
                    onclick: () => {
                      confirmingRemove = a.email;
                      editingEmail = null;
                      render();
                    },
                  },
                  "Remove",
                ),
              )
          : null,
      );
    }),
  );
}

/** DNS records for one domain, with Name + Value copy buttons, per-record status, and focus-safe polling. */
function dnsPanel(domain: string): HTMLElement {
  const cached = domainCache.get(domain);
  const body = h("div", {}, h("p", { class: "skeleton mt-4 h-6 w-1/2" }));
  const status = h("p", { class: "hint", "aria-live": "polite" });
  const panel = h(
    "section",
    {
      class: "mt-6 rounded-2xl border border-warning/30 bg-warning-soft/40 p-4 sm:p-5",
      "aria-label": `DNS for ${domain}`,
    },
    h("h2", { class: "text-lg font-semibold" }, `Verify ${domain}`),
    h(
      "p",
      { class: "mt-1 text-sm text-muted-foreground" },
      `Add these DNS records where you manage ${domain} (Cloudflare, GoDaddy, Namecheap, cPanel…). Takes ~2 minutes; we check automatically.`,
    ),
    body,
    status,
  );

  const show = (state: DomainState) => {
    domainCache.set(domain, state);
    if (state.status === "verified") {
      toast(`${domain} is verified and ready to send!`);
      // If the user is actively typing in a form input, update in-place so we don't wipe their text.
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && root.contains(active)) {
        panel.className = "mt-6 rounded-2xl border border-success/30 bg-success-soft/40 p-4 sm:p-5";
        body.replaceChildren(
          h("p", { class: "mt-3 text-sm font-medium text-success" }, `✓ ${domain} is verified and ready to send.`),
        );
        status.textContent = "";
        for (const li of root.querySelectorAll<HTMLElement>(`li[data-address-domain="${CSS.escape(domain)}"]`)) {
          const badge = li.querySelector(".badge");
          if (badge) {
            badge.className = "badge bg-success-soft text-success";
            badge.textContent = "✓ Ready";
          }
        }
        return;
      }
      void refresh();
      return;
    }

    const total = state.records.length;
    const verifiedCount = state.records.filter((r) => r.status === "verified").length;
    const cards = state.records.map((r) => {
      const done = r.status === "verified";
      const name = recordName(r);
      const val = r.value ?? "";
      return h(
        "div",
        {
          class: `rounded-xl border p-3.5 text-sm ${done ? "border-success/30 bg-card/70" : "bg-card"}`,
        },
        h(
          "div",
          { class: "flex flex-wrap items-center justify-between gap-2" },
          h(
            "div",
            { class: "flex items-center gap-2" },
            h("span", { class: "badge border bg-muted font-mono font-semibold text-foreground" }, r.type ?? "TXT"),
            r.priority != null
              ? h("span", { class: "badge border bg-muted text-muted-foreground" }, `Priority ${r.priority}`)
              : null,
          ),
          done
            ? h("span", { class: "badge bg-success-soft text-success" }, "✓ Verified")
            : h("span", { class: "badge bg-warning-soft text-warning" }, "Pending"),
        ),
        h(
          "div",
          { class: "mt-3 grid gap-2.5" },
          h(
            "div",
            { class: "flex items-center justify-between gap-2" },
            h(
              "div",
              { class: "min-w-0 flex-1" },
              h("span", { class: "block text-xs font-medium text-muted-foreground" }, "Name / Host"),
              h("code", { class: "mt-0.5 block break-all font-mono text-xs sm:text-sm" }, name),
            ),
            done ? null : copyButton(name, `Copy DNS name ${name}`),
          ),
          h(
            "div",
            { class: "flex items-center justify-between gap-2 border-t pt-2.5" },
            h(
              "div",
              { class: "min-w-0 flex-1" },
              h("span", { class: "block text-xs font-medium text-muted-foreground" }, "Value"),
              h("code", { class: "mt-0.5 block break-all font-mono text-xs sm:text-sm" }, val),
            ),
            done ? null : copyButton(val, `Copy DNS value for ${name}`),
          ),
        ),
      );
    });

    body.replaceChildren(
      ...(
        [
          total > 0 && verifiedCount > 0
            ? h(
                "p",
                { class: "mt-3 text-sm font-medium text-success" },
                `${verifiedCount} of ${total} records verified so far.`,
              )
            : null,
          h("div", { class: "mt-4 grid gap-3" }, ...cards),
          h(
            "div",
            { class: "mt-4 flex flex-wrap items-center gap-3" },
            button("Check DNS now", () => check(true), "btn btn-primary"),
            h(
              "a",
              {
                class: "link text-sm",
                href: "/docs/hosted#adding-the-dns-records",
                target: "_blank",
                rel: "noreferrer",
              },
              "Where do I add DNS records? ↗",
            ),
          ),
        ] as (Node | null)[]
      ).filter((n): n is Node => !!n),
    );
  };

  const check = async (manual = false) => {
    try {
      const state = await api.checkDomain(domain);
      show(state);
      if (state.status !== "verified")
        status.textContent = `${manual ? "Not visible yet — DNS can take a few minutes. " : ""}Checked at ${new Date().toLocaleTimeString()}. Auto-checking while this page is open.`;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return handleError(error);
      status.textContent = "Couldn't check just now. We'll try again shortly.";
    }
  };

  if (cached) {
    show(cached);
    status.textContent = "Auto-checking every 15s while this page is open.";
  } else {
    void check();
  }
  timers.push(
    setInterval(() => {
      if (!document.hidden && panel.isConnected) void check();
    }, 15_000),
  );
  return panel;
}

function pendingDomains(addresses: Address[]): string[] {
  return [...new Set(addresses.filter((a) => a.status === "pending").map((a) => domainOf(a.email)))];
}

/** Shared add-address form used in Step 2 (setup) and inline in Step 4 (done). */
function addAddressForm(options: {
  ctaLabel: string;
  ctaClass: string;
  onAdded?: (address: string, domain: DomainState) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const email = h("input", {
    id: "add-email",
    class: "input",
    type: "email",
    required: true,
    autocomplete: "off",
    placeholder: "you@yourbiz.com",
  });
  const name = h("input", {
    id: "add-name",
    class: "input",
    type: "text",
    autocomplete: "name",
    placeholder: "Your name or business (optional)",
  });
  const error = h("p", { class: "mt-2 text-sm text-danger empty:hidden", role: "alert" });
  email.addEventListener("input", () => {
    email.removeAttribute("aria-invalid");
    error.textContent = "";
  });

  const submit = async () => {
    error.textContent = "";
    const address = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(address)) {
      email.setAttribute("aria-invalid", "true");
      error.textContent = "Enter the address you want to send from, like you@yourbiz.com.";
      return email.focus();
    }
    if (isFreeWebmail(address)) {
      email.setAttribute("aria-invalid", "true");
      error.textContent = `Enter your custom domain address (like you@yourbiz.com), not ${domainOf(address)} — you can't add DNS records to a free webmail domain.`;
      return email.focus();
    }
    try {
      const { domain } = await api.addAddress(address, name.value.trim());
      domainCache.set(domain.domain, domain);
      toast(
        domain.status === "verified"
          ? `${address} is ready to send.`
          : `${address} added. Add the DNS records below to verify ${domain.domain}.`,
      );
      if (options.onAdded) await options.onAdded(address, domain);
      else await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) error.textContent = e.message;
      else throw e;
    }
  };

  const addBtn = button(options.ctaLabel, submit, options.ctaClass);
  email.addEventListener("keydown", (e) => e.key === "Enter" && addBtn.click());
  name.addEventListener("keydown", (e) => e.key === "Enter" && addBtn.click());

  return h(
    "div",
    { class: "space-y-4" },
    h(
      "div",
      { class: "grid gap-4 sm:grid-cols-2" },
      h("div", {}, h("label", { class: "label", for: "add-email" }, "Send-as address"), email),
      h("div", {}, h("label", { class: "label", for: "add-name" }, "Display name"), name),
    ),
    h(
      "p",
      { class: "hint !mt-1" },
      "Shown to recipients as “Name <you@yourbiz.com>”. Replies keep coming to your usual inbox.",
    ),
    error,
    h(
      "div",
      { class: "flex flex-wrap items-center gap-3 pt-1" },
      addBtn,
      options.onCancel
        ? h("button", { type: "button", class: "btn btn-ghost", onclick: options.onCancel }, "Cancel")
        : null,
    ),
  );
}

/** Transparent pricing + welcome credit breakdown box. */
function orderSummary(m: Me): HTMLElement {
  const count = m.addresses.length;
  const { monthlyCents, creditCents, dueTodayCents } = billingNumbers(m, count);
  return h(
    "div",
    { class: "mt-6 rounded-xl border bg-muted/40 p-4 text-sm" },
    h(
      "div",
      { class: "flex items-center justify-between gap-2" },
      h("span", { class: "text-muted-foreground" }, `${plural(count)} × ${formatUsd(pricing.pricePerAddress)}/month`),
      h("span", { class: "font-medium tabular-nums" }, `${formatCents(monthlyCents)}/mo`),
    ),
    creditCents > 0
      ? h(
          "div",
          { class: "mt-2 flex items-center justify-between gap-2 text-success" },
          h("span", { class: "font-medium" }, "Welcome credit (first month)"),
          h("span", { class: "font-semibold tabular-nums" }, `−${formatCents(creditCents)}`),
        )
      : null,
    h(
      "div",
      { class: "mt-3 flex items-baseline justify-between gap-2 border-t pt-3" },
      h("span", { class: "font-semibold text-foreground" }, "Due today"),
      h("span", { class: "text-xl font-bold tabular-nums text-foreground" }, formatCents(dueTodayCents)),
    ),
    h(
      "p",
      { class: "mt-1.5 text-xs text-muted-foreground" },
      dueTodayCents === 0
        ? `No charge today — your first month is covered by your welcome credit. Renews at ${formatCents(monthlyCents)}/month afterwards; cancel any time.`
        : `Billed monthly at ${formatCents(monthlyCents)}/month. Cancel any time.`,
    ),
  );
}

// ---- views ----------------------------------------------------------------------------------

function signingInView(): (Node | null)[] {
  return [
    ...heading("Signing in", "Connecting your Google account…", "Just a moment while we verify your sign-in."),
    card(
      h(
        "div",
        { class: "flex justify-center py-4 text-3xl text-brand" },
        h("span", { class: "spinner", "aria-hidden": "true" }),
      ),
    ),
  ];
}

function signInView(): (Node | null)[] {
  const start = () => {
    const nonce = crypto.randomUUID();
    const state = crypto.randomUUID();
    sessionStorage.setItem(OAUTH_KEY, JSON.stringify({ nonce, state }));
    location.assign(
      googleAuthUrl({ clientId: PUBLIC_GOOGLE_CLIENT_ID, redirectUri: `${location.origin}/app`, nonce, state }),
    );
  };
  return [
    ...heading(
      "Get started",
      "Send from your own address in Gmail",
      "Sign in with Google, add your custom domain addresses, activate with your welcome credit ($0 today), and install the extension.",
    ),
    card(
      h(
        "div",
        { class: "mb-5 flex flex-wrap gap-2" },
        h("span", { class: "badge bg-success-soft text-success" }, "First month credited · $0 today"),
        h("span", { class: "badge border bg-muted text-muted-foreground" }, "$5/address/mo after · Cancel any time"),
      ),
      button("Continue with Google", start, "btn btn-primary btn-lg w-full"),
      h(
        "p",
        { class: "hint text-center" },
        "Identity only — Google only tells us which account you are. We never see your inbox and can't read, send or change anything in Gmail.",
      ),
    ),
    h(
      "p",
      { class: "mt-6 text-center text-sm text-muted-foreground" },
      "Rather run everything yourself, free and with no account? ",
      h("a", { class: "link", href: "/docs/manual" }, "Manual setup"),
    ),
  ];
}

function setupView(m: Me): (Node | null)[] {
  const count = m.addresses.length;
  const { creditCents, dueTodayCents } = billingNumbers(m, Math.max(1, count));
  const pending = pendingDomains(m.addresses);

  return [
    ...heading(
      "Step 2 of 4",
      count ? "Your send-as addresses" : "Which address do you want to send from?",
      count
        ? "Add as many addresses as you need, or continue to activate your account."
        : `Enter your custom domain email (like you@yourbiz.com). ${formatUsd(pricing.pricePerAddress)}/address/month${creditCents > 0 ? " — your first month is credited ($0 today)." : "."}`,
    ),
    card(
      addAddressForm({
        ctaLabel: count ? "Add another address" : "Add address",
        ctaClass: count ? "btn btn-secondary w-full sm:w-auto" : "btn btn-primary btn-lg w-full",
      }),
      addressList(m.addresses, true),
      count
        ? h(
            "div",
            {},
            orderSummary(m),
            h(
              "div",
              { class: "mt-4" },
              button(
                dueTodayCents === 0 ? "Continue — $0 due today" : `Continue — ${formatCents(dueTodayCents)} today`,
                () => {
                  readyToActivate = true;
                  render();
                },
                "btn btn-primary btn-lg w-full",
              ),
            ),
          )
        : null,
    ),
    ...pending.map((d) => dnsPanel(d)),
  ];
}

function payView(m: Me): (Node | null)[] {
  const count = m.addresses.length;
  const pending = pendingDomains(m.addresses);
  const { dueTodayCents } = billingNumbers(m, count);

  if (isPastDue(m)) {
    return [
      ...heading(
        "Billing attention needed",
        "Update your payment method",
        "Your subscription has an unpaid invoice. Update your card in the billing portal to resume sending.",
      ),
      card(
        h("p", { class: "alert alert-danger" }, "Sending is paused until your latest invoice is paid."),
        addressList(m.addresses, false),
        h(
          "div",
          { class: "mt-6" },
          button(
            "Update payment method",
            async () => {
              const { url } = await api.portal();
              location.assign(url);
            },
            "btn btn-primary btn-lg w-full",
          ),
        ),
      ),
    ];
  }

  return [
    ...heading(
      "Step 3 of 4",
      dueTodayCents === 0 ? "Activate your account ($0 today)" : "Review and pay",
      `${plural(count)} · ${usd(count)} per month after your first month. Cancel any time.`,
    ),
    card(
      addressList(m.addresses, true),
      orderSummary(m),
      pending.length
        ? h(
            "p",
            { class: "alert alert-warning mt-5" },
            `DNS is still pending for ${pending.join(", ")}. You can activate now and finish DNS right after — addresses start sending as soon as they verify.`,
          )
        : null,
      h(
        "div",
        { class: "mt-6 grid gap-3" },
        button(
          dueTodayCents === 0 ? "Activate plan — $0 today" : `Pay ${formatCents(dueTodayCents)} today`,
          async () => {
            const { url } = await api.checkout();
            location.assign(url);
          },
          "btn btn-primary btn-lg w-full",
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn-secondary w-full",
            onclick: () => {
              readyToActivate = false;
              render();
            },
          },
          "Add another address",
        ),
      ),
      h(
        "p",
        { class: "hint text-center" },
        dueTodayCents === 0
          ? "Confirmed via Stripe at $0 today. You come straight back here afterwards."
          : "Secure payment by Stripe. You come straight back here afterwards.",
      ),
    ),
    ...pending.map((d) => dnsPanel(d)),
  ];
}

function confirmingView(): (Node | null)[] {
  return [
    ...heading(
      "Step 3 of 4",
      "Activating your account…",
      "Confirming your checkout with Stripe — usually takes a second.",
    ),
    card(
      h(
        "div",
        { class: "flex justify-center py-4 text-3xl text-brand" },
        h("span", { class: "spinner", "aria-hidden": "true" }),
      ),
    ),
  ];
}

function gmailFilterHelper(addresses: Address[]): HTMLElement | null {
  if (!addresses.length) return null;
  return h(
    "details",
    { class: "mt-5 rounded-xl border bg-muted/30 px-4 py-3 text-sm" },
    h("summary", { class: "cursor-pointer font-medium" }, "Keep sent copies out of your Gmail inbox (optional, 30s)"),
    h(
      "p",
      { class: "mt-2 text-muted-foreground" },
      "Send As BCCs a copy of each email to your Gmail so it stays in the thread. Create a one-time filter to auto-label and archive it:",
    ),
    h(
      "ul",
      { class: "mt-3 space-y-2" },
      ...addresses.map((a) =>
        h(
          "li",
          { class: "flex flex-wrap items-center justify-between gap-2" },
          h("code", { class: "text-xs sm:text-sm" }, a.email),
          h(
            "a",
            {
              class: "btn btn-secondary btn-sm",
              href: gmailFilterLink(a.email),
              target: "_blank",
              rel: "noreferrer",
            },
            "Create Gmail filter ↗",
          ),
        ),
      ),
    ),
  );
}

function doneView(m: Me): (Node | null)[] {
  const free = m.billing.quantity - m.addresses.length;
  const overLimit = m.addresses.length - m.billing.quantity;
  const pending = pendingDomains(m.addresses);
  const readyCount = m.addresses.filter((a) => a.status === "verified").length;

  return [
    ...heading(
      "You're all set",
      readyCount ? "Install the extension and send" : "Finish DNS, then install the extension",
      "The extension adds a “From” picker to Gmail's compose window. Everything else stays managed here.",
    ),
    overLimit > 0
      ? h(
          "div",
          {
            class: "alert alert-danger mt-6 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
            role: "alert",
          },
          h(
            "p",
            {},
            `Your plan covers ${plural(m.billing.quantity)}, but ${plural(m.addresses.length)} are set up. Remove ${plural(overLimit)} or increase your plan to keep sending.`,
          ),
          button(
            "Increase plan",
            async () => {
              const { url } = await api.portal();
              location.assign(url);
            },
            "btn btn-danger btn-sm shrink-0",
          ),
        )
      : null,
    // Surface pending DNS panels first so users immediately see what's needed before sending.
    ...pending.map((d) => dnsPanel(d)),
    card(
      h("h2", { class: "text-xl font-semibold" }, "Connect Gmail"),
      h(
        "ol",
        { class: "mt-4 grid list-decimal gap-3 pl-5 text-pretty" },
        h("li", {}, h("a", { class: "link", href: "/install" }, "Install Send As"), " for Chrome or Firefox."),
        h(
          "li",
          {},
          "Click the Send As icon in your toolbar and choose ",
          h("strong", {}, "Log in with Google"),
          ` with ${m.email}.`,
        ),
        h("li", {}, "Open Gmail, start a message, and pick your address in the new From bar."),
      ),
      h(
        "div",
        { class: "mt-6 flex flex-wrap gap-3" },
        h("a", { class: "btn btn-primary btn-lg flex-1", href: "/install" }, "Get the extension"),
        h(
          "a",
          {
            class: "btn btn-secondary btn-lg",
            href: "https://mail.google.com/",
            target: "_blank",
            rel: "noreferrer",
          },
          "Open Gmail ↗",
        ),
      ),
      gmailFilterHelper(m.addresses),
    ),
    card(
      h(
        "div",
        { class: "flex flex-wrap items-center justify-between gap-2" },
        h("h2", { class: "text-xl font-semibold" }, "Your addresses"),
        h("span", { class: "text-sm text-muted-foreground" }, `${m.addresses.length} of ${m.billing.quantity} used`),
      ),
      addressList(m.addresses, true),
      addingInDone && free > 0
        ? h(
            "div",
            { class: "mt-5 border-t pt-5" },
            addAddressForm({
              ctaLabel: "Add address",
              ctaClass: "btn btn-primary",
              onAdded: async () => {
                addingInDone = false;
                await refresh();
              },
              onCancel: () => {
                addingInDone = false;
                render();
              },
            }),
          )
        : free > 0
          ? h(
              "div",
              { class: "mt-4 flex flex-wrap items-center justify-between gap-2 text-sm" },
              h("span", { class: "text-muted-foreground" }, `Your plan has room for ${plural(free)} more.`),
              h(
                "button",
                {
                  type: "button",
                  class: "btn btn-secondary btn-sm",
                  onclick: () => {
                    addingInDone = true;
                    render();
                  },
                },
                "Add address",
              ),
            )
          : overLimit <= 0
            ? h(
                "div",
                { class: "mt-4 flex flex-wrap items-center justify-between gap-2 text-sm" },
                h(
                  "span",
                  { class: "text-muted-foreground" },
                  "Need another address? Increase your plan quantity first.",
                ),
                button(
                  "Add more slots",
                  async () => {
                    const { url } = await api.portal();
                    location.assign(url);
                  },
                  "btn btn-secondary btn-sm",
                ),
              )
            : null,
    ),
    card(
      h(
        "div",
        { class: "flex flex-wrap items-center justify-between gap-2" },
        h("h2", { class: "text-xl font-semibold" }, "Your plan"),
        h(
          "span",
          { class: "badge bg-success-soft text-success" },
          m.billing.status === "trialing" ? "Trialing" : "Active",
        ),
      ),
      h(
        "p",
        { class: "mt-2 text-muted-foreground" },
        `${plural(m.billing.quantity)} · ${usd(m.billing.quantity)} per month · ${m.email}`,
      ),
      m.billing.creditApplied
        ? h("p", { class: "mt-1 text-sm text-success" }, "✓ Welcome credit applied to your first month.")
        : null,
      h(
        "div",
        { class: "mt-4 flex flex-wrap gap-3" },
        button(
          "Manage billing & plan",
          async () => {
            const { url } = await api.portal();
            location.assign(url);
          },
          "btn btn-secondary",
        ),
        h("button", { type: "button", class: "btn btn-ghost", onclick: () => (signOut(), render()) }, "Sign out"),
      ),
    ),
  ];
}

// ---- routing ----------------------------------------------------------------------------------

function mount(view: View, nodes: (Node | null)[]) {
  for (const t of timers) clearInterval(t);
  timers = [];
  const header = session
    ? h(
        "div",
        { class: "mb-6 flex items-center justify-between gap-3 text-sm text-muted-foreground" },
        h("span", { class: "truncate" }, `Signed in as ${session.email}`),
        h("button", { type: "button", class: "link shrink-0", onclick: () => (signOut(), render()) }, "Sign out"),
      )
    : null;
  root.replaceChildren(...[header, progress(view), ...nodes].filter((n): n is Node => !!n));
  root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
}

function render() {
  const view = viewFor({ signedIn: !!session, me, readyToActivate, awaitingPayment });
  const nodes =
    view === "signin"
      ? signInView()
      : view === "setup"
        ? setupView(me!)
        : view === "pay"
          ? payView(me!)
          : view === "confirming"
            ? confirmingView()
            : doneView(me!);
  mount(view, nodes);
}

function handleError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    signOut();
    toast(error.message, "error");
    return render();
  }
  toast(error instanceof Error ? error.message : "Something went wrong. Try again.", "error");
}

async function refresh(options: { initial?: boolean } = {}) {
  if (!session) return render();
  try {
    me = await api.me();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return handleError(error);
    me = null;
    root.replaceChildren(
      h(
        "p",
        { class: "alert alert-danger", role: "alert" },
        error instanceof Error ? error.message : "Couldn't load your account.",
      ),
      h(
        "div",
        { class: "mt-4" },
        button("Try again", () => refresh(options), "btn btn-secondary"),
      ),
    );
    return;
  }
  // Returning user who already has addresses set up (or a past-due plan) resumes on the Activate / Billing step.
  if (options.initial && !isSubscribed(me) && (me.addresses.length > 0 || isPastDue(me))) {
    readyToActivate = true;
  }
  render();
}

/** Back from Stripe: confirm the Checkout Session immediately; fall back to polling if needed. */
async function confirmPayment(sessionId: string | null) {
  awaitingPayment = true;
  render();
  if (sessionId) {
    try {
      await api.confirmCheckout(sessionId);
    } catch {
      // Fall back to polling /v1/me in case the webhook finishes just after.
    }
  }
  for (let i = 0; i < 15; i++) {
    me = await api.me().catch(() => me);
    if (me && isSubscribed(me)) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  awaitingPayment = false;
  if (me && isSubscribed(me)) toast("Your account is active! Welcome to Send As.");
  else toast("We haven't got the confirmation from Stripe yet. Refresh this page in a moment.", "info", 8000);
  render();
}

async function start() {
  const url = new URL(location.href);
  const oauth = read<{ nonce: string; state: string }>(sessionStorage, OAUTH_KEY);
  const redirect = readRedirect(location.hash, oauth?.state ?? null);
  if (redirect) {
    history.replaceState(null, "", url.pathname + url.search); // drop the token from the address bar
    sessionStorage.removeItem(OAUTH_KEY);
    if ("error" in redirect) toast(redirect.error, "error");
    else {
      mount("signin", signingInView());
      try {
        session = await api.signIn(redirect.idToken, oauth!.nonce);
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
        window.dispatchEvent(new Event("sendas:session"));
      } catch (error) {
        handleError(error);
      }
    }
  }
  const checkout = url.searchParams.get("checkout");
  const sessionId = url.searchParams.get("session_id");
  const installed = url.searchParams.has("installed"); // opened by the extension right after it was installed
  if (checkout || sessionId || installed) history.replaceState(null, "", url.pathname);
  if (installed)
    toast(
      session
        ? "Extension installed. Click its icon and choose Log in with Google."
        : "Extension installed. Sign in to set up your addresses.",
      "info",
      8000,
    );
  if (checkout === "cancel") {
    readyToActivate = true;
    toast("No charge was made. You can activate whenever you're ready.", "info");
  }
  if (checkout === "success" && session) return confirmPayment(sessionId);
  await refresh({ initial: true });
}

void start();
