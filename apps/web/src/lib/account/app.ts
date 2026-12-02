import { PUBLIC_GOOGLE_CLIENT_ID, PUBLIC_HOSTED_URL } from "astro:env/client";
import { formatUsd, monthlyCost, pricing } from "../../config/pricing";
import { celebratePayment } from "../celebrate";
import { toast } from "../toast";
import {
  ApiError,
  cardLabel,
  createApi,
  domainOf,
  formatCents,
  formatDate,
  gmailFilterLink,
  isFreeWebmail,
  isPastDue,
  isSubscribed,
  recordName,
  type Address,
  type BillingSummary,
  type DomainState,
  type Me,
} from "./api";
import { DNS_HOSTS, detectHost, hostById, lookupZone, zoneFile, type DnsHost, type ZoneInfo } from "./dns-hosts";
import { h } from "./dom";
import { needsDns, STEPS, stepOf, viewFor, type View } from "./flow";
import { googleAuthUrl, readRedirect } from "./google";

/**
 * The account app at /app: sign in → choose addresses → pay → set up DNS → install, then the dashboard
 * (addresses, DNS, billing) on every later visit.
 * Domains are registered with the provider only after payment, so DNS setup comes after checkout.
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
let dnsLater = false;
/** Paid during this visit: walk through DNS and install once before the dashboard. */
let onboarding = false;
/** Renewal date, cancellation and card, read live from Stripe for the dashboard (null until loaded or if unavailable). */
let summary: BillingSummary | null = null;
/** The DNS step shows one domain at a time: the domains pending when it opened, and which one is on screen. */
let dnsDomains: string[] | null = null;
let dnsIndex = 0;
let addingInDone = false;
/** Buying one more address on a full plan: the address chosen and what it costs, shown for confirmation before charging. */
interface Purchase {
  email: string;
  name: string;
  dueTodayCents: number | null;
  monthlyCents: number;
  quantity: number;
}
let purchase: Purchase | null = null;
let editingEmail: string | null = null;
let confirmingRemove: string | null = null;
let timers: ReturnType<typeof setInterval>[] = [];
const domainCache = new Map<string, DomainState>();
/** Per domain: its DNS zone + nameservers (looked up once per page load), and the DNS host the user picked. */
const zoneLookups = new Map<string, Promise<ZoneInfo | null>>();
const hostChoice = new Map<string, string>();
const hostDetailsOpen = new Set<string>();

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
  dnsLater = false;
  onboarding = false;
  summary = null;
  dnsDomains = null;
  dnsIndex = 0;
  addingInDone = false;
  purchase = null;
  editingEmail = null;
  confirmingRemove = null;
  domainCache.clear();
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("sendas:session"));
}

// ---- building blocks ------------------------------------------------------------------------

/** Steps the progress bar lets you jump to from the current view. */
function jumps(view: View): Partial<Record<number, () => void>> {
  if (view === "pay" && me && !isPastDue(me)) return { 2: () => (readyToActivate = false) };
  if (view === "dns") return { 5: () => (dnsLater = true) };
  if (view === "done" && me && needsDns(me.addresses)) return { 4: () => (dnsLater = false) };
  return {};
}

function progress(view: View): HTMLElement | null {
  const current = stepOf(view);
  if (current == null) return null;
  const jump = jumps(view);
  return h(
    "ol",
    { class: "mb-8 grid grid-cols-5 gap-2 text-xs sm:text-sm", "aria-label": "Progress" },
    ...STEPS.map((label, i) => {
      const n = i + 1;
      const state = n < current ? "done" : n === current ? "current" : "todo";
      const go = jump[n];
      const content = go
        ? h(
            "button",
            {
              type: "button",
              class: "text-left underline-offset-4 hover:underline",
              onclick: () => {
                go();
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

/**
 * `showStatus` is off before payment: DNS isn't set up until then, so there is no status to show yet.
 * `subscribed` is the paid dashboard: a removed address stays until the next renewal (no refund or credit) and can be
 * kept again until then, and the last address can't be removed.
 */
function addressList(addresses: Address[], editable: boolean, showStatus = true, subscribed = false) {
  if (!addresses.length) return null;
  const staying = addresses.filter((a) => a.removeAt == null).length;
  const renewal = summary?.renewsAt ? `your renewal on ${formatDate(summary.renewsAt)}` : "your next renewal";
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

      const leaving = subscribed && a.removeAt != null;
      if (leaving)
        return h(
          "li",
          { class: "flex flex-wrap items-center gap-3 px-4 py-3" },
          h(
            "div",
            { class: "min-w-0 flex-1 basis-48" },
            h("p", { class: "truncate font-medium text-muted-foreground line-through" }, a.email),
            h(
              "p",
              { class: "text-sm text-muted-foreground" },
              `Works until ${formatDate(a.removeAt!)}, then it's removed`,
            ),
          ),
          h("span", { class: "badge border bg-muted text-muted-foreground" }, `Leaving ${formatDate(a.removeAt!)}`),
          editable
            ? button(
                "Keep",
                async () => {
                  await api.restoreAddress(a.email);
                  toast(`${a.email} stays on your plan. Nothing is charged until your next renewal.`);
                  await refresh();
                },
                "btn btn-secondary btn-sm",
              )
            : null,
        );

      return h(
        "li",
        { class: "flex flex-wrap items-center gap-3 px-4 py-3", "data-address-domain": domainOf(a.email) },
        h(
          "div",
          { class: "min-w-0 flex-1 basis-48" },
          h("p", { class: "truncate font-medium" }, a.email),
          h("p", { class: "text-sm text-muted-foreground" }, a.name || "No display name"),
        ),
        showStatus ? statusBadge(a) : null,
        editable
          ? isConfirming
            ? h(
                "div",
                { class: "flex items-center gap-1.5" },
                button(
                  "Remove",
                  async () => {
                    const { removeAt } = await api.removeAddress(a.email);
                    confirmingRemove = null;
                    toast(
                      removeAt
                        ? `${a.email} works until ${formatDate(removeAt)}, then it's removed. Your plan is ${usd(staying - 1)}/month from then.`
                        : `Removed ${a.email}.`,
                      "info",
                      removeAt ? 8000 : undefined,
                    );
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
                  "Cancel",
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
                subscribed && staying <= 1
                  ? null
                  : h(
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
        editable && isConfirming && subscribed
          ? h(
              "p",
              { class: "w-full text-sm text-muted-foreground text-pretty" },
              `It keeps working until ${renewal}, then it's removed. No refund or credit for this period. From then your plan is ${plural(staying - 1)} · ${usd(staying - 1)}/month. You can keep it again until then.`,
            )
          : null,
      );
    }),
  );
}

const OTHER_HOST = "other";

function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = h("a", { href: url, download: filename, class: "hidden" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * "Your DNS is at Cloudflare → Open Cloudflare DNS": detects the domain's DNS host from its nameservers (DNS over HTTPS,
 * from this browser), links straight to that host's DNS editor, shows its quirks, and offers a zone file where the host
 * can import one. A picker corrects or replaces the guess. Built once per panel so polling never resets the picker.
 */
function hostHelp(domain: string): HTMLElement {
  const box = h("div", { class: "mt-3 rounded-xl border bg-card p-3 text-sm" });
  let lookup = zoneLookups.get(domain);
  if (!lookup) {
    lookup = lookupZone(domain).catch(() => null);
    zoneLookups.set(domain, lookup);
  }

  const draw = (info: ZoneInfo | null, detected: DnsHost | null) => {
    const zone = info?.zone ?? domain;
    const choice = hostChoice.get(domain) ?? detected?.id ?? "";
    const host = choice === OTHER_HOST ? null : hostById(choice);

    const select = h(
      "select",
      { class: "input", id: `dns-host-${domain}` },
      h("option", { value: "", disabled: true, selected: !choice }, "Choose your DNS host"),
      ...DNS_HOSTS.map((x) =>
        h(
          "option",
          { value: x.id, selected: x.id === choice },
          x.id === detected?.id ? `${x.name} (detected)` : x.name,
        ),
      ),
      h("option", { value: OTHER_HOST, selected: choice === OTHER_HOST }, "Other / not listed (cPanel, registrar…)"),
    );
    select.addEventListener("change", () => {
      hostChoice.set(domain, select.value);
      hostDetailsOpen.add(domain);
      draw(info, detected);
      box.querySelector<HTMLSelectElement>("select")?.focus();
    });

    const details: (Node | null)[] = [];
    if (host) {
      details.push(
        h(
          "ul",
          { class: "mt-3 grid list-disc gap-1 pl-5 text-muted-foreground" },
          ...host.tips.map((tip) => h("li", {}, tip)),
        ),
      );
      if (host.zoneImport) {
        const filename = `${domain}-send-as.zone.txt`;
        const text = () => zoneFile(domain, domainCache.get(domain)?.records ?? []);
        details.push(
          h(
            "div",
            { class: "mt-3 border-t pt-3" },
            h("p", { class: "font-medium" }, "Faster: add them all at once"),
            h(
              "p",
              { class: "mt-0.5 text-muted-foreground" },
              `${host.zoneImport.mode === "file" ? "Download" : "Copy"} this zone file, then import it in ${host.name}: ${host.zoneImport.where}.`,
            ),
            h(
              "div",
              { class: "mt-2 flex flex-wrap gap-2" },
              host.zoneImport.mode === "file"
                ? button("Download zone file", () => downloadText(filename, text()), "btn btn-secondary btn-sm")
                : null,
              zoneCopyButton(text),
            ),
          ),
        );
      }
    } else if (choice === OTHER_HOST) {
      details.push(
        h(
          "p",
          { class: "mt-3 text-muted-foreground" },
          "Sign in where you bought the domain or host your website, and look for DNS, DNS records or Zone Editor (in cPanel: Domains → Zone Editor). Add each record below.",
        ),
      );
    }

    const pickerLabel = h(
      "label",
      { class: "label mt-3", for: `dns-host-${domain}` },
      detected ? "Not right? Choose your DNS host" : "DNS host",
    );
    const headline = h(
      "p",
      { class: "font-medium" },
      detected
        ? `Your DNS is at ${detected.name}.`
        : info
          ? `We couldn't tell who runs DNS for ${zone}.`
          : `Where do you manage DNS for ${domain}?`,
    );
    const nameservers =
      info && !detected
        ? h(
            "p",
            { class: "mt-0.5 break-all text-xs text-muted-foreground" },
            `Nameservers: ${info.nameservers.join(", ")}`,
          )
        : null;

    // Detected host: one line with the main action; the picker, tips and zone file fold away until needed.
    const children: (Node | null)[] =
      detected && host
        ? [
            h(
              "div",
              { class: "flex flex-wrap items-center justify-between gap-x-3 gap-y-2" },
              headline,
              h(
                "a",
                { class: "btn btn-primary btn-sm", href: host.url(zone), target: "_blank", rel: "noreferrer" },
                `Open ${host.name} DNS ↗`,
              ),
            ),
            h(
              "details",
              { class: "mt-2", open: hostDetailsOpen.has(domain) },
              h("summary", { class: "cursor-pointer text-muted-foreground" }, "Wrong host, tips or zone file import"),
              pickerLabel,
              select,
              ...details,
            ),
          ]
        : [
            headline,
            nameservers,
            pickerLabel,
            select,
            host
              ? h(
                  "a",
                  {
                    class: "btn btn-primary btn-sm mt-3 w-full sm:w-auto",
                    href: host.url(zone),
                    target: "_blank",
                    rel: "noreferrer",
                  },
                  `Open ${host.name} DNS ↗`,
                )
              : null,
            ...details,
          ];
    box.replaceChildren(...children.filter((n): n is Node => !!n));
    box.querySelector("details")?.addEventListener("toggle", (e) => {
      if ((e.currentTarget as HTMLDetailsElement).open) hostDetailsOpen.add(domain);
      else hostDetailsOpen.delete(domain);
    });
  };

  box.append(h("p", { class: "skeleton h-5 w-2/3" }));
  void lookup.then((info) => draw(info, info ? detectHost(info.nameservers) : null));
  return box;
}

/** Copy button whose text is computed at click time (the records can change while the page polls). */
function zoneCopyButton(text: () => string) {
  return button(
    "Copy zone file",
    async (b) => {
      try {
        await navigator.clipboard.writeText(text());
        toast("Zone file copied.");
      } catch {
        toast("Couldn't copy automatically. Use Download, or add the records one by one.", "error");
      }
      b.blur();
    },
    "btn btn-secondary btn-sm",
  );
}

/** DNS records for one domain, with Name + Value copy buttons, per-record status, and focus-safe polling. */
function dnsPanel(domain: string, options: { stay?: boolean } = {}): HTMLElement {
  const cached = domainCache.get(domain);
  const body = h("div", {}, h("p", { class: "skeleton mt-4 h-6 w-1/2" }));
  const status = h("p", { class: "hint", "aria-live": "polite" });
  const panel = h(
    "section",
    {
      class: `${options.stay ? "mt-4" : "mt-6"} rounded-2xl border border-warning/30 bg-warning-soft/40 p-3 sm:p-4`,
      "aria-label": `DNS for ${domain}`,
    },
    options.stay ? null : h("h2", { class: "text-lg font-semibold" }, `Verify ${domain}`),
    options.stay
      ? null
      : h(
          "p",
          { class: "mt-1 text-sm text-muted-foreground" },
          `Add these DNS records where you manage ${domain}. Takes ~2 minutes; we check automatically.`,
        ),
    hostHelp(domain),
    body,
    status,
  );

  const show = (state: DomainState) => {
    domainCache.set(domain, state);
    if (state.status === "verified") {
      toast(`${domain} is verified and ready to send!`);
      // If the user is actively typing in a form input, update in-place so we don't wipe their text.
      const active = document.activeElement;
      if (options.stay || (active instanceof HTMLInputElement && root.contains(active))) {
        panel.className = "mt-4 rounded-2xl border border-success/30 bg-success-soft/40 p-3 sm:p-4";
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
        if (options.stay) {
          // One-domain-per-screen DNS step: keep the user here (Next is now the primary action), sync the account quietly.
          void api.me().then(
            (fresh) => {
              me = fresh;
              const next = root.querySelector<HTMLElement>("[data-dns-next]");
              if (next) next.className = "btn btn-primary";
            },
            () => {},
          );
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
      const field = (label: string, text: string, copyLabel: string) =>
        h(
          "div",
          { class: "flex min-w-0 items-start justify-between gap-2" },
          h(
            "div",
            { class: "min-w-0 flex-1" },
            h("span", { class: "block text-xs font-medium text-muted-foreground" }, label),
            h("code", { class: "block break-all font-mono text-xs sm:text-sm" }, text),
          ),
          done ? null : copyButton(text, copyLabel),
        );
      return h(
        "div",
        { class: `rounded-xl border p-3 text-sm ${done ? "border-success/30 bg-card/70" : "bg-card"}` },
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
          { class: "mt-2 grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4" },
          field("Name / Host", name, `Copy DNS name ${name}`),
          field("Value", val, `Copy DNS value for ${name}`),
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
          h("div", { class: "mt-3 grid gap-2" }, ...cards),
          h(
            "div",
            { class: "mt-3 flex flex-wrap items-center gap-3" },
            button("Check DNS now", () => check(true), "btn btn-secondary"),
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

  // The first call sets the domain up (registers it after payment, or reports it if it already is); later ones re-check.
  let registered = !!cached;
  const check = async (manual = false) => {
    try {
      const state = registered ? await api.checkDomain(domain) : await api.setupDomain(domain);
      registered = true;
      show(state);
      if (state.status !== "verified")
        status.textContent = `${manual ? "Not visible yet — DNS can take a few minutes. " : ""}Checked at ${new Date().toLocaleTimeString()}. Auto-checking while this page is open.`;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return handleError(error);
      if (!registered) {
        // Setting the domain up failed (taken by another account, provider error…): show why, retry on request only.
        body.replaceChildren(
          h(
            "p",
            { class: "alert alert-danger mt-4", role: "alert" },
            error instanceof Error ? error.message : `Couldn't set up ${domain}.`,
          ),
          h(
            "div",
            { class: "mt-3" },
            button("Try again", () => check(true), "btn btn-secondary"),
          ),
        );
        status.textContent = "";
        return;
      }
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
      if (registered && !document.hidden && panel.isConnected) void check();
    }, 15_000),
  );
  return panel;
}

function pendingDomains(addresses: Address[]): string[] {
  return [...new Set(addresses.filter((a) => a.status === "pending").map((a) => domainOf(a.email)))];
}

/** Shared add-address form used in Step 2 (addresses) and inline in Step 5 (done). */
function addAddressForm(options: {
  ctaLabel: string;
  ctaClass: string;
  onAdded?: (address: string, domain: DomainState | null) => Promise<void> | void;
  onCancel?: () => void;
  /** Replaces saving the address (used to continue to a purchase confirmation instead). */
  submit?: (address: string, name: string) => Promise<void>;
  initial?: { email: string; name: string };
}) {
  const email = h("input", {
    id: "add-email",
    class: "input",
    type: "email",
    required: true,
    autocomplete: "off",
    placeholder: "you@yourbiz.com",
    value: options.initial?.email ?? "",
  });
  const name = h("input", {
    id: "add-name",
    class: "input",
    type: "text",
    autocomplete: "name",
    placeholder: "Your name or business (optional)",
    value: options.initial?.name ?? "",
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
      if (options.submit) return await options.submit(address, name.value.trim());
      const { domain } = await api.addAddress(address, name.value.trim());
      if (domain) domainCache.set(domain.domain, domain);
      toast(
        !domain
          ? `${address} added.`
          : domain.status === "verified"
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

/** Transparent pricing breakdown box (with a credit line only if the server offers one). */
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
      `Sign in with Google, choose your custom domain addresses, subscribe (${formatUsd(pricing.pricePerAddress)} per address per month), verify your domains and install the extension.`,
    ),
    card(
      h(
        "div",
        { class: "mb-5 flex flex-wrap gap-2" },
        h(
          "span",
          { class: "badge border bg-muted text-muted-foreground" },
          `${formatUsd(pricing.pricePerAddress)}/address/mo · Cancel any time`,
        ),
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

/** Running total while choosing addresses: how many, and what they cost per month. */
function totalBar(m: Me): HTMLElement {
  const count = m.addresses.length;
  const { monthlyCents, creditCents } = billingNumbers(m, count);
  return h(
    "div",
    {
      class: "mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border bg-muted/40 px-4 py-3",
    },
    h(
      "div",
      {},
      h("p", { class: "font-semibold" }, `Total: ${plural(count)}`),
      h(
        "p",
        { class: "text-xs text-muted-foreground" },
        `${formatUsd(pricing.pricePerAddress)} per address per month${creditCents > 0 ? " · first month credited" : ""}`,
      ),
    ),
    h("p", { class: "text-xl font-bold tabular-nums" }, `${formatCents(monthlyCents)}/mo`),
  );
}

function setupView(m: Me): (Node | null)[] {
  const count = m.addresses.length;
  const { creditCents } = billingNumbers(m, Math.max(1, count));

  return [
    ...heading(
      "Step 2 of 5",
      count ? "Your send-as addresses" : "Which address do you want to send from?",
      count
        ? "Add as many addresses as you need, or remove the ones you don't. You'll set up DNS for each domain right after payment."
        : `Enter your custom domain email (like you@yourbiz.com) and the name recipients see. ${formatUsd(pricing.pricePerAddress)}/address/month${creditCents > 0 ? " — your first month is credited ($0 today)." : "."}`,
    ),
    card(
      addAddressForm({
        ctaLabel: count ? "Add another address" : "Add address",
        ctaClass: count ? "btn btn-secondary w-full sm:w-auto" : "btn btn-primary btn-lg w-full",
      }),
      addressList(m.addresses, true, false),
      count
        ? h(
            "div",
            {},
            totalBar(m),
            h(
              "div",
              { class: "mt-4" },
              button(
                "Continue to payment",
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
  ];
}

function payView(m: Me): (Node | null)[] {
  const count = m.addresses.length;
  const { dueTodayCents, monthlyCents } = billingNumbers(m, count);

  return [
    ...heading(
      "Step 3 of 5",
      dueTodayCents === 0 ? "Activate your plan ($0 today)" : "Review and pay",
      `${plural(count)} · ${usd(count)} per month${dueTodayCents < monthlyCents ? " after your first month" : ""}. Cancel any time.`,
    ),
    card(
      addressList(m.addresses, false, false),
      orderSummary(m),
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
          "Change addresses",
        ),
      ),
      h(
        "p",
        { class: "hint text-center" },
        `${dueTodayCents === 0 ? "Confirmed via Stripe at $0 today." : "Secure payment by Stripe."} You come straight back here to set up DNS for each domain.`,
      ),
    ),
  ];
}

function dnsView(m: Me): (Node | null)[] {
  // Snapshot the pending domains when the step opens, so a domain that verifies stays on screen until the user moves on.
  const known = dnsDomains ?? [];
  dnsDomains = [...known, ...pendingDomains(m.addresses).filter((d) => !known.includes(d))];
  const domains = dnsDomains;
  dnsIndex = Math.min(Math.max(dnsIndex, 0), domains.length - 1);
  const domain = domains[dnsIndex]!;
  const last = dnsIndex === domains.length - 1;
  const multiple = domains.length > 1;
  const go = (to: number) => () => {
    dnsIndex = to;
    render();
  };
  const verified = (d: string) => !pendingDomains(me?.addresses ?? m.addresses).includes(d);
  const addressesOf = (d: string) => m.addresses.filter((a) => domainOf(a.email) === d);
  const finish = () => {
    if (domains.every(verified)) dnsDomains = null;
    else dnsLater = true;
    dnsIndex = 0;
    render();
  };
  const verifiedCount = domains.filter(verified).length;
  const nextClass = () => (verified(domain) ? "btn btn-primary" : "btn btn-secondary");

  const navigator = multiple
    ? h(
        "nav",
        {
          class: "mt-4 flex flex-wrap gap-2",
          "aria-label": `Domains to verify, ${verifiedCount} of ${domains.length} verified`,
        },
        ...domains.map((d, i) => {
          const current = i === dnsIndex;
          const ok = verified(d);
          return h(
            "button",
            {
              type: "button",
              class: `inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border px-3.5 text-sm pointer-fine:min-h-9 ${current ? "border-primary bg-accent font-semibold" : "hover:bg-accent"}`,
              "aria-current": current ? "step" : undefined,
              onclick: go(i),
            },
            h("span", { class: ok ? "text-success" : "text-warning", "aria-hidden": "true" }, ok ? "✓" : "●"),
            h("span", { class: "truncate" }, d),
            h("span", { class: "sr-only" }, ok ? "verified" : "DNS needed"),
          );
        }),
      )
    : null;

  const nav = h(
    "div",
    { class: "mt-4 flex flex-wrap items-center justify-between gap-3" },
    dnsIndex > 0
      ? button("← Previous domain", go(dnsIndex - 1), "btn btn-ghost")
      : h("span", { class: "hidden sm:block" }),
    h(
      "div",
      { class: "flex flex-wrap items-center gap-3" },
      last
        ? h(
            "button",
            { type: "button", "data-dns-next": "", class: nextClass(), onclick: finish },
            "Continue to install",
          )
        : h(
            "button",
            { type: "button", "data-dns-next": "", class: nextClass(), onclick: go(dnsIndex + 1) },
            verified(domain) ? "Next domain →" : "Skip for now →",
          ),
    ),
  );

  return [
    h(
      "p",
      { class: "eyebrow mb-1" },
      multiple ? `Step 4 of 5 · Domain ${dnsIndex + 1} of ${domains.length}` : "Step 4 of 5",
    ),
    h(
      "h1",
      { class: "break-all text-2xl font-semibold tracking-tight outline-none sm:text-3xl", tabindex: "-1" },
      domain,
    ),
    h(
      "p",
      { class: "mt-1 text-sm text-muted-foreground text-pretty" },
      `Add these DNS records so you can send from ${addressesOf(domain)
        .map((a) => a.email)
        .join(", ")}. Takes ~2 minutes; we check automatically.`,
    ),
    navigator,
    dnsPanel(domain, { stay: true }),
    nav,
  ];
}

function confirmingView(): (Node | null)[] {
  return [
    ...heading(
      "Step 3 of 5",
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

/** Confirmation before charging for one more address: what's due now, and the new monthly total. */
function purchaseConfirm(p: Purchase): HTMLElement {
  const error = h("p", { class: "mt-3 text-sm text-danger empty:hidden", role: "alert" });
  const buy = button(
    p.dueTodayCents == null ? "Pay and add address" : `Pay ${formatCents(p.dueTodayCents)} and add address`,
    async () => {
      error.textContent = "";
      try {
        const { domain } = await api.buyAddress(p.email, p.name);
        if (domain) domainCache.set(domain.domain, domain);
        purchase = null;
        addingInDone = false;
        toast(`${p.email} added. Your plan is now ${usd(p.quantity)}/month.`);
        await refresh();
      } catch (e) {
        if (e instanceof ApiError && e.status !== 401) error.textContent = e.message;
        else throw e;
      }
    },
    "btn btn-primary",
  );
  return h(
    "div",
    { class: "mt-5 border-t pt-5" },
    h("h3", { class: "text-lg font-semibold" }, "Review and pay"),
    h(
      "div",
      { class: "mt-3 rounded-xl border bg-muted/40 p-4 text-sm" },
      h(
        "div",
        { class: "flex items-center justify-between gap-2" },
        h("span", { class: "min-w-0 truncate font-medium" }, p.email),
        h("span", { class: "shrink-0 text-muted-foreground" }, p.name || "No display name"),
      ),
      h(
        "div",
        { class: "mt-3 flex items-baseline justify-between gap-2 border-t pt-3" },
        h("span", { class: "font-semibold" }, "Due today"),
        h(
          "span",
          { class: "text-xl font-bold tabular-nums" },
          p.dueTodayCents == null ? "Prorated" : formatCents(p.dueTodayCents),
        ),
      ),
      h(
        "p",
        { class: "mt-1.5 text-xs text-muted-foreground" },
        `Charged to ${summary?.card ? cardLabel(summary.card) : "your card on file"}, pro rata for the rest of this billing period.`,
      ),
      h(
        "div",
        { class: "mt-3 flex items-baseline justify-between gap-2 border-t pt-3" },
        h(
          "span",
          { class: "text-muted-foreground" },
          `From ${summary?.renewsAt ? formatDate(summary.renewsAt) : "your next renewal"} · ${plural(p.quantity)}`,
        ),
        h("span", { class: "font-medium tabular-nums" }, `${formatCents(p.monthlyCents)}/mo`),
      ),
    ),
    error,
    h(
      "div",
      { class: "mt-4 flex flex-wrap items-center gap-3" },
      buy,
      h(
        "button",
        {
          type: "button",
          class: "btn btn-ghost",
          onclick: () => {
            // Back to the form with what was typed.
            purchase = null;
            render();
            const typed = root.querySelector<HTMLInputElement>("#add-email");
            if (typed) typed.value = p.email;
            const named = root.querySelector<HTMLInputElement>("#add-name");
            if (named) named.value = p.name;
          },
        },
        "Back",
      ),
    ),
  );
}

/** Adding an address from the dashboard: free while the plan has room (rare), otherwise the purchase flow. */
function addAddressSection(m: Me, free: number, overLimit: number): HTMLElement | null {
  const unitCents = billingNumbers(m).unitCents;
  if (!addingInDone) {
    if (overLimit > 0) return null;
    return h(
      "div",
      { class: "mt-4 flex flex-wrap items-center justify-between gap-2 text-sm" },
      h(
        "span",
        { class: "text-muted-foreground" },
        free > 0
          ? `Your plan has room for ${plural(free)} more.`
          : `A new address is ${formatCents(unitCents)}/month, charged pro rata for the rest of this billing period.`,
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn-secondary btn-sm",
          onclick: () => {
            addingInDone = true;
            purchase = null;
            render();
          },
        },
        free > 0 ? "Add address" : `Buy another address · ${formatCents(unitCents)}/mo`,
      ),
    );
  }
  const cancel = () => {
    addingInDone = false;
    purchase = null;
    render();
  };
  if (free > 0)
    return h(
      "div",
      { class: "mt-5 border-t pt-5" },
      addAddressForm({
        ctaLabel: "Add address",
        ctaClass: "btn btn-primary",
        onAdded: async () => {
          addingInDone = false;
          await refresh();
        },
        onCancel: cancel,
      }),
    );
  if (purchase) return purchaseConfirm(purchase);
  return h(
    "div",
    { class: "mt-5 border-t pt-5" },
    h("h3", { class: "mb-4 text-lg font-semibold" }, "Buy another address"),
    addAddressForm({
      ctaLabel: "Continue",
      ctaClass: "btn btn-primary",
      onCancel: cancel,
      submit: async (email, name) => {
        if (m.addresses.some((a) => a.email === email))
          throw new ApiError("That address is already on your account.", 409);
        const quote = await api.previewAddress();
        purchase = { email, name, ...quote };
        render();
      },
    }),
  );
}

/** Brand marks for the install step. Chrome is a static, trusted SVG string parsed without `innerHTML`; Firefox is /browsers/firefox.svg. */
const BROWSER_ICONS = {
  chrome: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true"><path fill="#ea4335" d="M6.68 14A20 20 0 0 1 41.32 14L31.79 19.5A9 9 0 0 0 16.21 19.5Z"/><path fill="#fbbc04" d="M41.32 14A20 20 0 0 1 24 44V33A9 9 0 0 0 31.79 19.5Z"/><path fill="#34a853" d="M24 44A20 20 0 0 1 6.68 14L16.21 19.5A9 9 0 0 0 24 33Z"/><circle cx="24" cy="24" r="8" fill="#fff"/><circle cx="24" cy="24" r="6" fill="#4285f4"/></svg>`,
} as const;

function browserIcon(kind: "chrome" | "firefox"): Node {
  if (kind === "firefox") return h("img", { src: "/browsers/firefox.svg", alt: "", width: "56", height: "56" });
  const svg = new DOMParser().parseFromString(BROWSER_ICONS.chrome, "image/svg+xml").documentElement;
  return document.importNode(svg, true);
}

function doneView(): (Node | null)[] {
  const option = (kind: "chrome" | "firefox", label: string, href: string) =>
    h(
      "a",
      {
        class:
          "flex flex-1 flex-col items-center gap-3 rounded-2xl border bg-background p-6 text-center font-semibold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2",
        href,
      },
      browserIcon(kind),
      h("span", {}, `Add to ${label}`),
    );
  return [
    ...heading(null, "Install the browser extension", "Install the extension to use Send As directly in Gmail."),
    card(
      h(
        "div",
        { class: "flex flex-col gap-4 sm:flex-row" },
        option("chrome", "Chrome", "/install#chrome-and-chromium-browsers"),
        option("firefox", "Firefox", "/install#firefox"),
      ),
    ),
    h(
      "div",
      { class: "mt-6 flex justify-center" },
      button(
        "Go to your dashboard →",
        async () => {
          onboarding = false;
          await refresh();
        },
        "btn btn-ghost",
      ),
    ),
  ];
}

// ---- dashboard --------------------------------------------------------------------------------

/** Stripe's billing portal: invoices, the card, cancelling. The number of addresses is changed only here. */
async function openPortal() {
  const { url } = await api.portal();
  location.assign(url);
}

function notice(tone: "danger" | "warning", text: string, action: HTMLElement | null = null) {
  return h(
    "div",
    {
      class: `alert alert-${tone} mt-6 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`,
      role: tone === "danger" ? "alert" : "status",
    },
    h("p", { class: "text-pretty" }, text),
    action,
  );
}

function dashboardAlerts(m: Me): (HTMLElement | null)[] {
  const pastDue = isPastDue(m);
  const overLimit = m.billing.addresses - m.billing.quantity;
  const pending = pendingDomains(m.addresses);
  const cancelAt = summary?.cancelAt ?? null;
  return [
    pastDue
      ? notice(
          "danger",
          "Your latest invoice is unpaid, so sending is paused. Update your payment method to resume.",
          button("Update payment method", openPortal, "btn btn-danger btn-sm shrink-0"),
        )
      : null,
    !pastDue && overLimit > 0
      ? notice(
          "danger",
          `Your plan covers ${plural(m.billing.quantity)}, but ${plural(m.billing.addresses)} are set up. Remove ${plural(overLimit)} to keep sending.`,
        )
      : null,
    cancelAt
      ? notice(
          "warning",
          `Your plan ends on ${formatDate(cancelAt)}. After that, Send As stops sending from your addresses.`,
          button("Keep my plan", openPortal, "btn btn-secondary btn-sm shrink-0"),
        )
      : null,
    !pastDue && pending.length
      ? notice(
          "warning",
          pending.length === 1
            ? `${pending[0]} still needs DNS. Its addresses can't send until it's verified.`
            : `${pending.length} domains still need DNS. Their addresses can't send until they're verified.`,
          h("a", { class: "btn btn-secondary btn-sm shrink-0", href: "#domains" }, "Set up DNS"),
        )
      : null,
  ];
}

function addressesCard(m: Me): HTMLElement {
  const pastDue = isPastDue(m);
  const paying = m.billing.addresses;
  return card(
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "text-xl font-semibold" }, "Addresses"),
      h("span", { class: "text-sm text-muted-foreground" }, `${plural(paying)} on your plan · ${usd(paying)}/month`),
    ),
    addressList(m.addresses, !pastDue, true, true),
    pastDue ? null : addAddressSection(m, m.billing.quantity - paying, paying - m.billing.quantity),
  );
}

/** Verified domains as a list; pending ones get their DNS records (re-checked automatically). */
function domainsCard(m: Me): HTMLElement | null {
  const domains = [...new Set(m.addresses.map((a) => domainOf(a.email)))];
  if (!domains.length) return null;
  const pending = new Set(pendingDomains(m.addresses));
  const pastDue = isPastDue(m);
  const listed = pastDue ? domains : domains.filter((d) => !pending.has(d));
  const count = (d: string) => m.addresses.filter((a) => domainOf(a.email) === d).length;
  return h(
    "section",
    { class: "card mt-6 scroll-mt-24 p-5 sm:p-7", id: "domains", "aria-labelledby": "domains-title" },
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "text-xl font-semibold", id: "domains-title" }, "Domains"),
      h(
        "span",
        { class: "text-sm text-muted-foreground" },
        `${domains.length - pending.size} of ${domains.length} verified`,
      ),
    ),
    listed.length
      ? h(
          "ul",
          { class: "mt-5 divide-y rounded-xl border" },
          ...listed.map((d) =>
            h(
              "li",
              { class: "flex flex-wrap items-center gap-3 px-4 py-3" },
              h("span", { class: "min-w-0 flex-1 truncate font-medium" }, d),
              h("span", { class: "text-sm text-muted-foreground" }, plural(count(d))),
              pending.has(d)
                ? h("span", { class: "badge bg-warning-soft text-warning" }, "DNS needed")
                : h("span", { class: "badge bg-success-soft text-success" }, "✓ Verified"),
            ),
          ),
        )
      : null,
    ...(pastDue ? [] : [...pending].map((d) => dnsPanel(d))),
  );
}

function billingCard(m: Me): HTMLElement {
  const unitCents = billingNumbers(m).unitCents;
  const monthlyCents = summary?.monthlyCents ?? m.billing.quantity * unitCents;
  const leaving = m.addresses.filter((a) => a.removeAt != null);
  const field = (label: string, value: string) =>
    h(
      "div",
      {},
      h("dt", { class: "text-sm text-muted-foreground" }, label),
      h("dd", { class: "mt-0.5 font-semibold tabular-nums" }, value),
    );
  const status = isPastDue(m)
    ? h("span", { class: "badge bg-danger-soft text-danger" }, "Payment overdue")
    : summary?.cancelAt
      ? h("span", { class: "badge bg-warning-soft text-warning" }, `Ends ${formatDate(summary.cancelAt)}`)
      : h("span", { class: "badge bg-success-soft text-success" }, "Active");
  return card(
    h(
      "div",
      { class: "flex flex-wrap items-center justify-between gap-2" },
      h("h2", { class: "text-xl font-semibold" }, "Billing"),
      status,
    ),
    h(
      "dl",
      { class: "mt-5 grid gap-4 sm:grid-cols-2" },
      field("Plan", `${plural(m.billing.quantity)} × ${formatCents(unitCents)}`),
      field("Monthly total", `${formatCents(monthlyCents)}/month`),
      summary?.cancelAt
        ? field("Plan ends", formatDate(summary.cancelAt))
        : field(
            "Next renewal",
            summary?.renewsAt ? `${formatDate(summary.renewsAt)} · ${formatCents(monthlyCents)}` : "—",
          ),
      field("Payment method", summary?.card ? cardLabel(summary.card) : "—"),
    ),
    leaving.length
      ? h(
          "p",
          { class: "mt-4 text-sm text-muted-foreground text-pretty" },
          `${leaving.map((a) => a.email).join(", ")} ${leaving.length === 1 ? "is" : "are"} leaving at your next renewal and ${leaving.length === 1 ? "isn't" : "aren't"} on the next invoice.`,
        )
      : null,
    h(
      "div",
      { class: "mt-6 flex flex-wrap items-center gap-x-4 gap-y-2" },
      button("Manage billing in Stripe ↗", openPortal, "btn btn-secondary"),
      h(
        "p",
        { class: "text-sm text-muted-foreground" },
        "Invoices, receipts, your card and cancelling. Add or remove addresses above.",
      ),
    ),
  );
}

function extensionCard(m: Me): HTMLElement {
  return card(
    h("h2", { class: "text-xl font-semibold" }, "Browser extension"),
    h(
      "p",
      { class: "mt-2 text-muted-foreground text-pretty" },
      "Click the Send As icon in your toolbar and choose ",
      h("strong", {}, "Log in with Google"),
      ` with ${m.email}. Addresses you add here show up in Gmail's From picker on their own.`,
    ),
    h(
      "div",
      { class: "mt-5 flex flex-wrap gap-3" },
      h("a", { class: "btn btn-secondary", href: "/install#chrome-and-chromium-browsers" }, "Install for Chrome"),
      h("a", { class: "btn btn-secondary", href: "/install#firefox" }, "Install for Firefox"),
      h(
        "a",
        { class: "btn btn-ghost", href: "https://mail.google.com/", target: "_blank", rel: "noreferrer" },
        "Open Gmail ↗",
      ),
    ),
    gmailFilterHelper(m.addresses),
  );
}

function dashboardView(m: Me): (Node | null)[] {
  return [
    ...heading(null, "Your account", "Your send-as addresses, their DNS, and billing."),
    ...dashboardAlerts(m),
    addressesCard(m),
    domainsCard(m),
    billingCard(m),
    extensionCard(m),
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
  const view = viewFor({ signedIn: !!session, me, readyToActivate, awaitingPayment, dnsLater, onboarding });
  if (view !== "dns") {
    dnsDomains = null;
    dnsIndex = 0;
  }
  const nodes =
    view === "signin"
      ? signInView()
      : view === "setup"
        ? setupView(me!)
        : view === "pay"
          ? payView(me!)
          : view === "confirming"
            ? confirmingView()
            : view === "dns"
              ? dnsView(me!)
              : view === "dashboard"
                ? dashboardView(me!)
                : doneView();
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
  // The dashboard's live billing details; skipped while there's no plan yet (the first load doesn't know, so it asks).
  const wantSummary = !me || isSubscribed(me) || isPastDue(me);
  try {
    const [fresh, live] = await Promise.all([
      api.me(),
      wantSummary ? api.billingSummary().catch(() => null) : Promise.resolve(null),
    ]);
    me = fresh;
    summary = live;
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
  onboarding = true;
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
  if (me && isSubscribed(me))
    celebratePayment("Your account is active. You can now use Send As to send from your own addresses.");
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
