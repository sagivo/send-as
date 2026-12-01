import { PUBLIC_GOOGLE_CLIENT_ID, PUBLIC_HOSTED_URL } from "astro:env/client";
import { formatUsd, monthlyCost, pricing } from "../../config/pricing";
import { toast } from "../toast";
import { ApiError, createApi, domainOf, recordValue, type Address, type DomainState, type Me } from "./api";
import { h } from "./dom";
import { clampTarget, STEPS, stepOf, viewFor, type View } from "./flow";
import { googleAuthUrl, readRedirect } from "./google";

/**
 * The account app at /app: sign in → how many → set up → pay → install the extension.
 * The session token lives in this browser's localStorage (this page loads no analytics or third-party scripts).
 */

const SESSION_KEY = "sendas.session";
const TARGET_KEY = "sendas.target";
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
let target = read<number>(localStorage, TARGET_KEY);
let me: Me | null = null;
let awaitingPayment = false;
let timers: ReturnType<typeof setInterval>[] = [];

const api = createApi(PUBLIC_HOSTED_URL, () => session?.token ?? null);
const usd = (addresses: number) => formatUsd(monthlyCost(addresses));
const plural = (n: number) => `${n} address${n === 1 ? "" : "es"}`;

function setTarget(n: number | null) {
  target = n === null ? null : clampTarget(n);
  if (target === null) localStorage.removeItem(TARGET_KEY);
  else localStorage.setItem(TARGET_KEY, JSON.stringify(target));
}

function signOut() {
  session = null;
  me = null;
  localStorage.removeItem(SESSION_KEY);
  setTarget(null);
}

// ---- building blocks ------------------------------------------------------------------------

function progress(view: View): HTMLElement {
  const current = stepOf(view);
  return h(
    "ol",
    { class: "mb-8 grid grid-cols-5 gap-2 text-xs sm:text-sm", "aria-label": "Progress" },
    ...STEPS.map((label, i) => {
      const n = i + 1;
      const state = n < current ? "done" : n === current ? "current" : "todo";
      return h(
        "li",
        {
          class: `border-t-4 pt-2 ${state === "todo" ? "border-border text-muted-foreground" : "border-primary text-foreground"} ${state === "current" ? "font-semibold" : ""}`,
          "aria-current": state === "current" ? "step" : undefined,
        },
        h("span", { class: "sr-only" }, state === "done" ? "Done: " : state === "current" ? "Current: " : ""),
        label,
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
  lead ? h("p", { class: "mt-3 text-lg text-muted-foreground text-pretty" }, lead) : null,
];

function card(...children: (Node | null)[]) {
  return h("div", { class: "card mt-6 p-5 sm:p-8" }, ...children);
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

function statusBadge(a: Pick<Address, "status">) {
  return a.status === "verified"
    ? h("span", { class: "badge bg-success-soft text-success" }, "Ready")
    : h("span", { class: "badge bg-warning-soft text-warning" }, "Waiting for DNS");
}

function addressList(addresses: Address[], removable: boolean) {
  if (!addresses.length) return null;
  return h(
    "ul",
    { class: "mt-6 divide-y rounded-xl border" },
    ...addresses.map((a) =>
      h(
        "li",
        { class: "flex flex-wrap items-center gap-3 px-4 py-3" },
        h(
          "div",
          { class: "min-w-0 flex-1" },
          h("p", { class: "truncate font-medium" }, a.email),
          h("p", { class: "text-sm text-muted-foreground" }, a.name || "No display name"),
        ),
        statusBadge(a),
        removable
          ? button(
              "Remove",
              async () => {
                if (!confirm(`Remove ${a.email}?`)) return;
                await api.removeAddress(a.email);
                if (target && target > 1 && !isPaid()) setTarget(target - 1);
                await refresh();
              },
              "btn btn-ghost btn-sm text-danger",
            )
          : null,
      ),
    ),
  );
}

/** DNS records for one domain, with copy buttons and an automatic re-check. */
function dnsPanel(domain: string, initial?: DomainState): HTMLElement {
  const body = h("div", {}, h("p", { class: "skeleton h-6 w-1/2" }));
  const status = h("p", { class: "hint", "aria-live": "polite" });
  const panel = h(
    "section",
    {
      class: "mt-6 rounded-xl border border-warning/30 bg-warning-soft/40 p-4 sm:p-5",
      "aria-label": `DNS for ${domain}`,
    },
    h("h2", { class: "text-lg font-semibold" }, `Prove you own ${domain}`),
    h(
      "p",
      { class: "mt-1 text-sm text-muted-foreground" },
      `Add these records where you manage ${domain} (GoDaddy, Cloudflare, Namecheap, your hosting panel…). It takes about two minutes, and DNS can take a few more to show up.`,
    ),
    body,
    status,
  );
  const show = (state: DomainState) => {
    if (state.status === "verified") {
      toast(`${domain} is verified.`);
      void refresh();
      return;
    }
    const rows = state.records
      .filter((r) => r.status !== "verified")
      .map((r) =>
        h(
          "tr",
          { class: "border-t align-top" },
          h("td", { class: "py-2 pr-3 font-medium" }, r.type ?? ""),
          h("td", { class: "py-2 pr-3" }, h("code", { class: "break-all" }, r.name ?? "")),
          h("td", { class: "py-2 pr-3" }, h("code", { class: "break-all" }, recordValue(r))),
          h(
            "td",
            { class: "py-2 text-right" },
            button(
              "Copy",
              async (b) => {
                await navigator.clipboard.writeText(r.value ?? "");
                toast("Copied", "info", 1500);
                b.blur();
              },
              "btn btn-secondary btn-sm",
            ),
          ),
        ),
      );
    body.replaceChildren(
      h(
        "div",
        { class: "mt-4 overflow-x-auto" },
        h(
          "table",
          { class: "w-full text-left text-sm" },
          h(
            "thead",
            {},
            h(
              "tr",
              { class: "text-muted-foreground" },
              h("th", { class: "pb-2 font-medium" }, "Type"),
              h("th", { class: "pb-2 font-medium" }, "Name"),
              h("th", { class: "pb-2 font-medium" }, "Value"),
              h("th", {}, h("span", { class: "sr-only" }, "Copy")),
            ),
          ),
          h("tbody", {}, ...rows),
        ),
      ),
      h(
        "div",
        { class: "mt-4 flex flex-wrap items-center gap-3" },
        button("I've added them, check now", () => check(true), "btn btn-primary"),
        h("a", { class: "link text-sm", href: "/docs/hosted#adding-the-dns-records" }, "Where do I add DNS records?"),
      ),
    );
  };
  const check = async (manual = false) => {
    try {
      const state = await api.checkDomain(domain);
      show(state);
      if (state.status !== "verified")
        status.textContent = `${manual ? "Not visible yet. " : ""}Checked at ${new Date().toLocaleTimeString()}. We keep checking while this page is open.`;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return handleError(error);
      status.textContent = "Couldn't check just now. We'll try again.";
    }
  };
  if (initial) show(initial);
  else void check();
  timers.push(setInterval(() => void check(), 15_000));
  return panel;
}

function pendingDomains(addresses: Address[]): string[] {
  return [...new Set(addresses.filter((a) => a.status === "pending").map((a) => domainOf(a.email)))];
}

const isPaid = () => !!me && viewFor({ signedIn: true, me, target, awaitingPayment: false }) === "done";

// ---- views ----------------------------------------------------------------------------------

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
      "Sign in, choose your addresses, verify your domain and pay. Then install the extension and you're sending. About five minutes.",
    ),
    card(
      button("Continue with Google", start, "btn btn-primary btn-lg w-full"),
      h(
        "p",
        { class: "hint text-center" },
        "Google only tells us which account you are. We never see your inbox and can't read, send or change anything in Gmail.",
      ),
    ),
    h(
      "p",
      { class: "mt-6 text-center text-muted-foreground" },
      "Rather run everything yourself, free and with no account? ",
      h("a", { class: "link", href: "/docs/manual" }, "Manual setup"),
    ),
  ];
}

function countView(): (Node | null)[] {
  let n = target ?? 1;
  const value = h("output", { class: "block text-6xl font-bold tabular-nums", "aria-live": "polite" }, String(n));
  const total = h("p", { class: "mt-2 text-center text-lg" });
  const sync = () => {
    value.textContent = String(n);
    total.replaceChildren(h("strong", {}, `${usd(n)} per month`), ` for ${plural(n)}`);
  };
  const step = (delta: number) => () => {
    n = clampTarget(n + delta);
    sync();
  };
  sync();
  return [
    ...heading(
      null,
      "How many addresses do you want to send from?",
      `Each one is ${formatUsd(pricing.pricePerAddress)} a month. For example you@yourbiz.com and sales@yourbiz.com are two. You can change this later.`,
    ),
    card(
      h(
        "div",
        { class: "flex items-center justify-center gap-8" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn-secondary btn-icon text-2xl",
            "aria-label": "One fewer",
            onclick: step(-1),
          },
          "−",
        ),
        h(
          "div",
          { class: "min-w-24 text-center" },
          value,
          h("span", { class: "text-sm text-muted-foreground" }, "addresses"),
        ),
        h(
          "button",
          { type: "button", class: "btn btn-secondary btn-icon text-2xl", "aria-label": "One more", onclick: step(1) },
          "+",
        ),
      ),
      total,
      h(
        "div",
        { class: "mt-6" },
        button(
          "Continue",
          () => {
            setTarget(n);
            render();
          },
          "btn btn-primary btn-lg w-full",
        ),
      ),
      h("p", { class: "hint text-center" }, "You set them up next, and pay only after that."),
    ),
  ];
}

function setupView(m: Me): (Node | null)[] {
  const index = m.addresses.length + 1;
  const goal = target ?? index;
  const email = h("input", {
    id: "email",
    class: "input",
    type: "email",
    required: true,
    autocomplete: "off",
    placeholder: "you@yourbiz.com",
  });
  const name = h("input", {
    id: "name",
    class: "input",
    type: "text",
    autocomplete: "name",
    placeholder: "Your name or business",
  });
  const error = h("p", { class: "mt-3 text-sm text-danger", role: "alert" });
  const submit = async () => {
    error.textContent = "";
    const address = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(address)) {
      email.setAttribute("aria-invalid", "true");
      error.textContent = "Enter the address you want to send from, like you@yourbiz.com.";
      return email.focus();
    }
    try {
      const { domain } = await api.addAddress(address, name.value.trim());
      toast(
        domain.status === "verified"
          ? `${address} is ready.`
          : `${address} added. Verify ${domain.domain} below or later.`,
      );
      await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) error.textContent = e.message;
      else throw e;
    }
  };
  const add = button("Add address", submit, "btn btn-primary btn-lg w-full");
  email.addEventListener("keydown", (e) => e.key === "Enter" && add.click());
  name.addEventListener("keydown", (e) => e.key === "Enter" && add.click());
  return [
    ...heading(
      `Address ${index} of ${goal}`,
      "Which address do you want to send from?",
      "Mail will arrive from this address. Replies keep coming to your usual inbox.",
    ),
    card(
      h("label", { class: "label", for: "email" }, "Email address"),
      email,
      h("label", { class: "label mt-5", for: "name" }, "Name people see"),
      name,
      h("p", { class: "hint" }, "Shown as “Name <you@yourbiz.com>”. Leave it blank to show only the address."),
      error,
      h("div", { class: "mt-6" }, add),
      addressList(m.addresses, true),
      ...pendingDomains(m.addresses).map((d) => dnsPanel(d)),
      h(
        "div",
        { class: "mt-6 flex flex-wrap gap-3 text-sm" },
        h("button", { type: "button", class: "link", onclick: () => (setTarget(null), render()) }, "Change how many"),
        m.addresses.length
          ? h(
              "button",
              { type: "button", class: "link", onclick: () => (setTarget(m.addresses.length), render()) },
              `Skip the rest and pay for ${plural(m.addresses.length)}`,
            )
          : null,
      ),
    ),
  ];
}

function payView(m: Me): (Node | null)[] {
  const count = m.addresses.length;
  const pending = pendingDomains(m.addresses);
  return [
    ...heading(null, "Review and pay", `${plural(count)} · ${usd(count)} per month. Cancel any time.`),
    card(
      addressList(m.addresses, true),
      pending.length
        ? h(
            "p",
            { class: "alert alert-warning mt-6" },
            `Still waiting for DNS on ${pending.join(", ")}. You can pay now and finish it afterwards; those addresses start sending as soon as they're verified.`,
          )
        : null,
      h(
        "div",
        { class: "mt-6 grid gap-3" },
        button(
          `Pay ${usd(count)} per month`,
          async () => {
            const { url } = await api.checkout();
            location.assign(url);
          },
          "btn btn-primary btn-lg w-full",
        ),
        h(
          "button",
          { type: "button", class: "btn btn-secondary w-full", onclick: () => (setTarget(count + 1), render()) },
          "Add another address",
        ),
      ),
      h("p", { class: "hint text-center" }, "Secure payment by Stripe. You come straight back here afterwards."),
    ),
    ...pending.map((d) => dnsPanel(d)),
  ];
}

function confirmingView(): (Node | null)[] {
  return [
    ...heading(null, "Confirming your payment…", "This usually takes a few seconds."),
    card(
      h(
        "div",
        { class: "flex justify-center text-3xl text-brand" },
        h("span", { class: "spinner", "aria-hidden": "true" }),
      ),
    ),
  ];
}

function doneView(m: Me): (Node | null)[] {
  const free = m.billing.quantity - m.addresses.length;
  const pending = pendingDomains(m.addresses);
  return [
    ...heading(
      "Last step",
      "Install the extension",
      "It adds a “From” picker to Gmail's compose window. Everything else is managed here.",
    ),
    card(
      h(
        "ol",
        { class: "grid list-decimal gap-3 pl-5 text-pretty" },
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
        { class: "mt-6" },
        h("a", { class: "btn btn-primary btn-lg w-full", href: "/install" }, "Get the extension"),
      ),
    ),
    card(
      h("h2", { class: "text-xl font-semibold" }, "Your addresses"),
      addressList(m.addresses, true),
      free > 0
        ? h(
            "p",
            { class: "mt-4 text-sm" },
            `Your plan has room for ${plural(free)} more. `,
            h(
              "button",
              { type: "button", class: "link", onclick: () => (setTarget(m.addresses.length + 1), renderAdd(m)) },
              "Add one",
            ),
          )
        : null,
    ),
    ...pending.map((d) => dnsPanel(d)),
    card(
      h("h2", { class: "text-xl font-semibold" }, "Your plan"),
      h(
        "p",
        { class: "mt-2 text-muted-foreground" },
        `${plural(m.billing.quantity)} · ${usd(m.billing.quantity)} per month · ${m.email}`,
      ),
      h(
        "div",
        { class: "mt-4 flex flex-wrap gap-3" },
        button(
          "Change plan or billing",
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

/** Paid accounts with spare room: the same friendly add form, then back to the overview. */
function renderAdd(m: Me) {
  mount("done", setupView({ ...m, billing: { ...m.billing } }));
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
        h("button", { type: "button", class: "link", onclick: () => (signOut(), render()) }, "Sign out"),
      )
    : null;
  root.replaceChildren(...[header, progress(view), ...nodes].filter((n): n is Node => !!n));
  root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
}

function render() {
  const view = viewFor({ signedIn: !!session, me, target, awaitingPayment });
  const nodes =
    view === "signin"
      ? signInView()
      : view === "count"
        ? countView()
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

async function refresh() {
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
      h("div", { class: "mt-4" }, button("Try again", refresh, "btn btn-secondary")),
    );
    return;
  }
  // A paid plan with room left and an open "add" goal stays on the add form until it's used.
  if (isPaid() && target !== null && me.addresses.length < target && me.addresses.length < me.billing.quantity)
    return renderAdd(me);
  render();
}

/** Back from Stripe: the webhook can take a moment, so poll until the plan shows up. */
async function confirmPayment() {
  awaitingPayment = true;
  render();
  for (let i = 0; i < 20; i++) {
    me = await api.me().catch(() => me);
    if (isPaid()) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  awaitingPayment = false;
  setTarget(null);
  if (isPaid()) toast("Payment received. Thank you!");
  else toast("We haven't got the payment confirmation yet. Refresh this page in a minute.", "info", 8000);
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
      try {
        session = await api.signIn(redirect.idToken, oauth!.nonce);
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch (error) {
        handleError(error);
      }
    }
  }
  const checkout = url.searchParams.get("checkout");
  const installed = url.searchParams.has("installed"); // opened by the extension right after it was installed
  if (checkout || installed) history.replaceState(null, "", url.pathname);
  if (installed)
    toast(
      session
        ? "Extension installed. Click its icon and choose Log in with Google."
        : "Extension installed. Sign in to set up your addresses.",
      "info",
      8000,
    );
  if (checkout === "cancel") toast("No payment was made. You can pay whenever you're ready.", "info");
  if (checkout === "success" && session) return confirmPayment();
  await refresh();
}

void start();
