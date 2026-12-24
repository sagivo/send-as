import { PUBLIC_GOOGLE_CLIENT_ID, PUBLIC_HOSTED_URL } from "astro:env/client";
import { formatUsd, monthlyCost, pricing } from "../../config/pricing";
import { site } from "../../config/site";
import { celebratePayment } from "../celebrate";
import { toast } from "../toast";
import {
  activeAddresses,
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
  leavingAddresses,
  recordName,
  recordType,
  sortDnsRecords,
  type Address,
  type BillingSummary,
  type ConnectLink,
  type DnsRecord,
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
/** Set once this browser has the extension (it opens /app?installed, or the user says so); only drives the checklist. */
const EXTENSION_KEY = "sendas.extension";
const extensionInstalled = () => localStorage.getItem(EXTENSION_KEY) === "1";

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
/** The dashboard's Domains tab: the domain whose DNS records are open (undefined: the first pending one). */
let openDomain: string | null | undefined;
let currentView: View | null = null;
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
let confirmingDomainRemove: string | null = null;
/** Prefills the add-address form ("Add again" on an archived address). */
let addPrefill: { email: string; name: string } | null = null;
let timers: ReturnType<typeof setInterval>[] = [];
const domainCache = new Map<string, DomainState>();
/** Per domain: its DNS zone + nameservers (looked up once per page load), and the DNS host the user picked. */
const zoneLookups = new Map<string, Promise<ZoneInfo | null>>();
const connectLookups = new Map<string, Promise<ConnectLink | null>>();
const hostChoice = new Map<string, string>();
const hostPickerOpen = new Set<string>();
const hostDetailsOpen = new Set<string>();
const manualRecordsOpen = new Set<string>();
let gmailFilterOpen = false;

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
  openDomain = undefined;
  purchase = null;
  editingEmail = null;
  confirmingRemove = null;
  confirmingDomainRemove = null;
  addPrefill = null;
  domainCache.clear();
  hostChoice.clear();
  hostPickerOpen.clear();
  hostDetailsOpen.clear();
  manualRecordsOpen.clear();
  gmailFilterOpen = false;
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
  const b = h(
    "button",
    { type: "button", class: "btn btn-secondary btn-sm shrink-0", "aria-label": ariaLabel },
    icon("copy", "size-3.5 shrink-0"),
    "Copy",
  );
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      b.replaceChildren(icon("check", "size-3.5 shrink-0 text-success"), "Copied");
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (b.isConnected) b.replaceChildren(icon("copy", "size-3.5 shrink-0"), "Copy");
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
 * `subscribed` is the paid dashboard: a removed address moves to Archived but keeps working until the next renewal
 * (no refund or credit), and the last address can't be removed.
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

      return h(
        "li",
        { class: "flex flex-wrap items-center gap-3 px-4 py-3", "data-address-domain": domainOf(a.email) },
        h(
          "div",
          { class: "min-w-0 flex-1 basis-48" },
          h("p", { class: "truncate font-medium" }, a.email),
          h("p", { class: "text-sm text-muted-foreground" }, a.name || "No display name"),
        ),
        showStatus
          ? subscribed && a.status !== "verified"
            ? h(
                "a",
                {
                  class: "badge bg-warning-soft text-warning hover:underline",
                  href: "#domains",
                  onclick: () => {
                    openDomain = domainOf(a.email);
                  },
                },
                "DNS needed →",
              )
            : statusBadge(a)
          : null,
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
                        ? `${a.email} moved to Archived. It works until ${formatDate(removeAt)}. Your plan is ${usd(staying - 1)}/month from then.`
                        : `${a.email} moved to Archived.`,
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
              `It moves to Archived but keeps working until ${renewal}. No refund or credit for this period. From then your plan is ${plural(staying - 1)} · ${usd(staying - 1)}/month. You can keep it again until then.`,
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

/** Click-to-copy monospace cell for DNS names and values: single-line truncated, copies the full value verbatim. */
function copyCell(value: string, ariaLabel: string, done: boolean): HTMLElement {
  if (done) {
    return h(
      "code",
      { class: "block min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground sm:text-[13px]", title: value },
      value,
    );
  }
  const indicator = h(
    "span",
    {
      class: "inline-flex shrink-0 items-center text-muted-foreground/70 transition-colors group-hover:text-foreground",
    },
    icon("copy", "size-3.5 shrink-0"),
  );
  const btn = h(
    "button",
    {
      type: "button",
      class:
        "group flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 text-left transition-colors hover:bg-muted/70 sm:-mx-1.5 sm:bg-transparent sm:px-1.5 pointer-fine:min-h-8",
      title: value,
      "aria-label": ariaLabel,
    },
    h("code", { class: "min-w-0 flex-1 truncate font-mono text-xs text-foreground sm:text-[13px]" }, value),
    indicator,
  );
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value);
      indicator.className = "inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success";
      indicator.replaceChildren(icon("check", "size-3.5 shrink-0"), "Copied");
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (!btn.isConnected) return;
        indicator.className =
          "inline-flex shrink-0 items-center text-muted-foreground/70 transition-colors group-hover:text-foreground";
        indicator.replaceChildren(icon("copy", "size-3.5 shrink-0"));
      }, 1600);
    } catch {
      toast("Couldn't copy automatically — select and copy the text manually.", "error");
    }
  });
  return btn;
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

/**
 * DNS setup panel for one domain: detects the DNS host (via DNS-over-HTTPS from this browser), offers one-click
 * Domain Connect when available, otherwise a compact click-to-copy records table with focus-safe 15s polling and
 * progressive help (tips, zone file import, host picker).
 * `stay`: the one-domain-per-screen DNS step. `compact`: inset inside the dashboard's domain row.
 */
function dnsPanel(domain: string, options: { stay?: boolean; compact?: boolean } = {}): HTMLElement {
  const cached = domainCache.get(domain);
  const hostSlot = h("div", {}, h("div", { class: "skeleton h-9 w-2/3" }));
  const prefilledHeading = h("p", { class: "text-sm font-semibold" }, "1. Approve prefilled records");
  const prefilledSlot = h("div");
  const prefilledDetails = h(
    "details",
    { hidden: true },
    h(
      "summary",
      {
        class:
          "min-h-11 cursor-pointer content-center text-xs text-muted-foreground hover:text-foreground pointer-fine:min-h-8",
      },
      "View prefilled records",
    ),
    prefilledSlot,
  );
  const manualToggleSlot = h("div", { hidden: true });
  const recordsSlot = h("div", { class: "mt-3" }, h("div", { class: "skeleton h-32 w-full rounded-xl" }));
  const progressNote = h("span", { class: "text-xs font-medium text-success", hidden: true });
  const status = h("span", { class: "text-xs text-muted-foreground", "aria-live": "polite" });
  const helpToggleLabel = h("span", {}, "Tips & help");
  const helpChevron = icon("chevron-down", "size-3.5 shrink-0 transition-transform");
  const helpToggle = h(
    "button",
    {
      type: "button",
      "aria-expanded": String(hostDetailsOpen.has(domain)),
      class:
        "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-8",
    },
    helpToggleLabel,
    helpChevron,
  );
  const helpSlot = h("div", { hidden: true });

  let zoneInfo: ZoneInfo | null | undefined = undefined;
  let detected: DnsHost | null = null;
  let connect: ConnectLink | null = null;
  let latestState: DomainState | null = cached ?? null;
  let lastRecordsKey: string | null = null;

  const resolveHost = () => {
    const zone = zoneInfo?.zone ?? domain;
    const choice = hostChoice.get(domain) ?? detected?.id ?? "";
    const host = choice === OTHER_HOST ? null : hostById(choice);
    return { zone, choice, host };
  };

  const buildHostSelect = (choice: string, inHelp = false) => {
    const select = h(
      "select",
      { class: "input sm:max-w-xs", id: `dns-host-${domain}`, "aria-label": "Choose your DNS host" },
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
      if (select.value !== OTHER_HOST) hostPickerOpen.delete(domain);
      drawHost();
      if (latestState && latestState.status !== "verified") drawRecords(latestState);
      if (inHelp) helpSlot.querySelector<HTMLSelectElement>("select")?.focus();
      else if (select.value === OTHER_HOST) hostSlot.querySelector<HTMLSelectElement>("select")?.focus();
    });
    return select;
  };

  const syncManualVisibility = () => {
    if (!connect || connect.manualCname) {
      manualToggleSlot.hidden = true;
      manualToggleSlot.replaceChildren();
      recordsSlot.hidden = false;
      return;
    }
    const open = manualRecordsOpen.has(domain);
    const count = latestState?.records.length ?? 0;
    const chevron = icon("chevron-down", `size-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`);
    const toggle = h(
      "button",
      {
        type: "button",
        "aria-expanded": String(open),
        class:
          "mt-3 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-8",
        onclick: () => {
          if (manualRecordsOpen.has(domain)) manualRecordsOpen.delete(domain);
          else manualRecordsOpen.add(domain);
          syncManualVisibility();
        },
      },
      chevron,
      count ? `Or add ${count} records manually` : "Or add records manually",
    );
    manualToggleSlot.hidden = false;
    manualToggleSlot.replaceChildren(toggle);
    recordsSlot.hidden = !open;
  };

  const drawHelp = () => {
    const open = hostDetailsOpen.has(domain);
    const { zone, choice, host } = resolveHost();
    helpToggleLabel.textContent = host?.zoneImport ? "Zone file & tips" : "Tips & help";
    helpToggle.setAttribute("aria-expanded", String(open));
    helpChevron.setAttribute("class", `size-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`);
    if (!open) {
      helpSlot.hidden = true;
      helpSlot.replaceChildren();
      return;
    }
    const blocks: (Node | null)[] = [];
    if (connect) {
      blocks.push(
        h(
          "div",
          {},
          h("label", { class: "label", for: `dns-host-${domain}` }, "DNS host"),
          h(
            "div",
            { class: "flex flex-wrap items-center gap-2" },
            buildHostSelect(choice, true),
            host
              ? h(
                  "a",
                  {
                    class: "btn btn-secondary btn-sm",
                    href: host.url(zone),
                    target: "_blank",
                    rel: "noreferrer",
                  },
                  `Open ${host.name} DNS ↗`,
                )
              : null,
          ),
        ),
      );
    }
    if (host) {
      blocks.push(
        h(
          "div",
          { class: blocks.length ? "border-t pt-3" : "" },
          h("p", { class: "font-medium text-foreground" }, `${host.name} tips`),
          h(
            "ul",
            { class: "mt-1.5 grid list-disc gap-1 pl-4 text-xs text-muted-foreground sm:text-sm" },
            ...host.tips.map((tip) => h("li", {}, tip)),
          ),
        ),
      );
      if (host.zoneImport) {
        const filename = `${domain}-send-as.zone.txt`;
        const text = () => zoneFile(domain, domainCache.get(domain)?.records ?? []);
        blocks.push(
          h(
            "div",
            { class: "border-t pt-3" },
            h("p", { class: "font-medium text-foreground" }, "Import all records at once"),
            h(
              "p",
              { class: "mt-0.5 text-xs text-muted-foreground sm:text-sm" },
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
    } else {
      blocks.push(
        h(
          "p",
          { class: `text-xs text-muted-foreground sm:text-sm ${blocks.length ? "border-t pt-3" : ""}` },
          "Sign in where you bought the domain or host your website, and look for DNS records or Zone Editor (in cPanel: Domains → Zone Editor).",
        ),
      );
    }
    blocks.push(
      h(
        "div",
        { class: blocks.length ? "border-t pt-2.5" : "" },
        h(
          "a",
          {
            class: "link text-xs sm:text-sm",
            href: "/docs/hosted#adding-the-dns-records",
            target: "_blank",
            rel: "noreferrer",
          },
          "Full DNS setup guide ↗",
        ),
      ),
    );
    helpSlot.hidden = false;
    helpSlot.replaceChildren(
      h("div", { class: "mt-4 space-y-3 border-t pt-4 text-sm" }, ...blocks.filter((n): n is Node => !!n)),
    );
  };

  helpToggle.addEventListener("click", () => {
    if (hostDetailsOpen.has(domain)) hostDetailsOpen.delete(domain);
    else hostDetailsOpen.add(domain);
    drawHelp();
  });

  const drawHost = () => {
    if (zoneInfo === undefined) return;
    const { zone, choice, host } = resolveHost();
    const picking = hostPickerOpen.has(domain);

    if (connect?.manualCname) {
      const dnsUrl = hostById("cloudflare")?.url(zone);
      hostSlot.replaceChildren(
        h(
          "div",
          { class: "flex flex-wrap items-center justify-between gap-2" },
          prefilledHeading,
          h(
            "a",
            { class: "btn btn-primary btn-sm", href: connect.url, target: "_blank", rel: "noreferrer" },
            "Review in Cloudflare ↗",
          ),
        ),
        prefilledDetails,
        h(
          "div",
          { class: "mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3" },
          h(
            "div",
            {},
            h("p", { class: "text-sm font-semibold" }, "2. Add 1 CNAME manually"),
            h(
              "p",
              { class: "mt-0.5 text-xs text-muted-foreground" },
              "In Cloudflare DNS, set Proxy status to DNS only.",
            ),
          ),
          dnsUrl
            ? h(
                "a",
                { class: "btn btn-secondary btn-sm", href: dnsUrl, target: "_blank", rel: "noreferrer" },
                "Open Cloudflare DNS ↗",
              )
            : null,
        ),
      );
    } else if (connect) {
      hostSlot.replaceChildren(
        h(
          "div",
          { class: "flex flex-wrap items-center justify-between gap-x-4 gap-y-2" },
          h(
            "div",
            { class: "min-w-0" },
            h(
              "p",
              { class: "text-sm text-foreground" },
              "Your DNS is at ",
              h("strong", { class: "font-semibold" }, connect.provider),
              ".",
            ),
            h(
              "p",
              { class: "mt-0.5 text-xs text-muted-foreground" },
              "Approve the records in one click — we verify automatically.",
            ),
          ),
          h(
            "a",
            { class: "btn btn-primary btn-sm", href: connect.url, target: "_blank", rel: "noreferrer" },
            `Add records in ${connect.provider} ↗`,
          ),
        ),
      );
    } else if (host && !picking) {
      hostSlot.replaceChildren(
        h(
          "div",
          { class: "flex flex-wrap items-center justify-between gap-x-3 gap-y-2" },
          h(
            "div",
            { class: "flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm" },
            h("p", { class: "text-foreground" }, "Your DNS is at ", h("strong", { class: "font-semibold" }, host.name)),
            h(
              "button",
              {
                type: "button",
                class:
                  "cursor-pointer text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
                onclick: () => {
                  hostPickerOpen.add(domain);
                  drawHost();
                  hostSlot.querySelector<HTMLSelectElement>("select")?.focus();
                },
              },
              "Change",
            ),
          ),
          h(
            "a",
            { class: "btn btn-primary btn-sm", href: host.url(zone), target: "_blank", rel: "noreferrer" },
            `Open ${host.name} DNS ↗`,
          ),
        ),
      );
    } else {
      const select = buildHostSelect(choice);
      hostSlot.replaceChildren(
        ...(
          [
            h(
              "div",
              { class: "flex flex-wrap items-baseline justify-between gap-2" },
              h(
                "p",
                { class: "text-sm font-medium text-foreground" },
                picking
                  ? "Choose your DNS host"
                  : zoneInfo
                    ? `Where do you manage DNS for ${zone}?`
                    : `Where do you manage DNS for ${domain}?`,
              ),
              picking && host
                ? h(
                    "button",
                    {
                      type: "button",
                      class:
                        "cursor-pointer text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
                      onclick: () => {
                        hostPickerOpen.delete(domain);
                        drawHost();
                      },
                    },
                    "Cancel",
                  )
                : null,
            ),
            zoneInfo && !detected
              ? h(
                  "p",
                  { class: "mt-0.5 break-all text-xs text-muted-foreground" },
                  `Nameservers: ${zoneInfo.nameservers.join(", ")}`,
                )
              : null,
            h(
              "div",
              { class: "mt-2 flex flex-wrap items-center gap-2" },
              select,
              host
                ? h(
                    "a",
                    { class: "btn btn-primary btn-sm", href: host.url(zone), target: "_blank", rel: "noreferrer" },
                    `Open ${host.name} DNS ↗`,
                  )
                : null,
            ),
            choice === OTHER_HOST
              ? h(
                  "p",
                  { class: "mt-2 text-xs text-muted-foreground" },
                  "Sign in where you bought the domain or host your website, and open DNS records or Zone Editor (in cPanel: Domains → Zone Editor).",
                )
              : null,
          ] as (Node | null)[]
        ).filter((n): n is Node => !!n),
      );
    }

    syncManualVisibility();
    drawHelp();
  };

  const drawRecords = (state: DomainState) => {
    const { host } = resolveHost();
    const isCloudflare = host?.id === "cloudflare";
    const sorted = sortDnsRecords(state.records);
    const manualCname = connect?.manualCname;
    const key = `${isCloudflare ? "cf" : ""}:${manualCname ?? ""}:${JSON.stringify(sorted)}`;
    if (key === lastRecordsKey) return;
    lastRecordsKey = key;

    const total = sorted.length;
    const verifiedCount = sorted.filter((r) => r.status === "verified").length;
    if (total > 0 && verifiedCount > 0) {
      progressNote.hidden = false;
      progressNote.textContent = `${verifiedCount} of ${total} verified`;
    } else {
      progressNote.hidden = true;
      progressNote.textContent = "";
    }

    if (!total) {
      prefilledDetails.hidden = true;
      recordsSlot.replaceChildren(h("p", { class: "text-sm text-muted-foreground" }, "Waiting for DNS records…"));
      return;
    }

    const row = (r: DnsRecord) => {
      const done = r.status === "verified";
      const type = recordType(r);
      const name = recordName(r);
      const val = r.value ?? "";
      const sublabel =
        r.priority != null ? `Priority ${r.priority}` : isCloudflare && type === "CNAME" ? "DNS only" : null;

      return h(
        "div",
        {
          class: `py-2.5 sm:grid sm:grid-cols-[4.75rem_minmax(0,1fr)_minmax(0,1.65fr)_1.25rem] sm:items-center sm:gap-4 sm:py-2 ${done ? "opacity-70" : ""}`,
        },
        h(
          "div",
          { class: "flex items-center justify-between gap-2 sm:block" },
          h(
            "div",
            { class: "flex items-baseline gap-2 sm:block" },
            h(
              "span",
              { class: `font-mono text-xs font-semibold ${done ? "text-muted-foreground" : "text-foreground"}` },
              type,
            ),
            sublabel
              ? h("span", { class: "text-[11px] leading-tight text-muted-foreground tabular-nums sm:block" }, sublabel)
              : null,
          ),
          done
            ? h(
                "span",
                { class: "inline-flex items-center gap-1 text-xs font-medium text-success sm:hidden" },
                icon("check", "size-3.5 shrink-0"),
                "Verified",
              )
            : h(
                "span",
                { class: "inline-flex items-center gap-1.5 text-xs text-muted-foreground sm:hidden" },
                h("span", { class: "size-1.5 rounded-full bg-warning", "aria-hidden": "true" }),
                "Pending",
              ),
        ),
        h(
          "div",
          { class: "mt-1.5 flex min-w-0 items-center gap-2 sm:mt-0" },
          h("span", { class: "w-11 shrink-0 text-xs text-muted-foreground sm:hidden" }, "Name"),
          copyCell(name, `Copy DNS name ${name}`, done),
        ),
        h(
          "div",
          { class: "mt-1 flex min-w-0 items-center gap-2 sm:mt-0" },
          h("span", { class: "w-11 shrink-0 text-xs text-muted-foreground sm:hidden" }, "Value"),
          copyCell(val, `Copy DNS value for ${name}`, done),
        ),
        h(
          "div",
          { class: "hidden sm:flex sm:justify-end" },
          done
            ? h(
                "span",
                { class: "inline-flex text-success", title: "Verified" },
                icon("check", "size-4 shrink-0"),
                h("span", { class: "sr-only" }, "Verified"),
              )
            : h(
                "span",
                { class: "inline-flex size-4 items-center justify-center", title: "Pending" },
                h("span", { class: "size-2 rounded-full bg-warning/75", "aria-hidden": "true" }),
                h("span", { class: "sr-only" }, "Pending"),
              ),
        ),
      );
    };

    const table = (items: DnsRecord[]) =>
      h(
        "div",
        { class: "divide-y divide-border/70 border-y" },
        h(
          "div",
          {
            class:
              "hidden py-2 text-xs font-medium text-muted-foreground sm:grid sm:grid-cols-[4.75rem_minmax(0,1fr)_minmax(0,1.65fr)_1.25rem] sm:items-center sm:gap-4",
            "aria-hidden": "true",
          },
          h("span", {}, "Type"),
          h("span", {}, "Name"),
          h("span", {}, "Value"),
          h("span", {}, ""),
        ),
        ...items.map(row),
      );
    // The relay validates the template and identifies the one record outside it.
    const manual = sorted.find((r) => recordType(r) === "CNAME" && recordName(r) === manualCname);
    if (manual) {
      const prefilled = sorted.filter((r) => r !== manual);
      prefilledHeading.textContent = `1. Approve ${prefilled.length} prefilled ${prefilled.length === 1 ? "record" : "records"}`;
      prefilledSlot.replaceChildren(table(prefilled));
      prefilledDetails.hidden = false;
      recordsSlot.replaceChildren(table([manual]));
    } else {
      prefilledDetails.hidden = true;
      recordsSlot.replaceChildren(table(sorted));
    }
  };

  // The first call sets the domain up (registers it after payment, or reports it if it already is); later ones re-check.
  let registered = !!cached;
  const checkBtn = button("Check now", () => check(true), "btn btn-secondary btn-sm");
  const footerBar = h(
    "div",
    { class: "mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2", hidden: !cached },
    h("div", { class: "flex flex-wrap items-center gap-x-3 gap-y-1.5" }, checkBtn, progressNote, status),
    helpToggle,
  );

  const panel = h(
    "section",
    {
      class: options.compact ? "pt-1 pb-4" : `${options.stay ? "mt-5" : "mt-6"} card p-5 sm:p-6`,
      "aria-label": `DNS for ${domain}`,
    },
    options.stay || options.compact ? null : h("h2", { class: "mb-3 text-lg font-semibold" }, `Verify ${domain}`),
    hostSlot,
    manualToggleSlot,
    recordsSlot,
    footerBar,
    helpSlot,
  );

  const show = (state: DomainState) => {
    latestState = state;
    domainCache.set(domain, state);
    if (state.status === "verified") {
      toast(`${domain} is verified and ready to send!`);
      // If the user is actively typing in a form input, update in-place so we don't wipe their text.
      const active = document.activeElement;
      if (options.stay || (active instanceof HTMLInputElement && root.contains(active))) {
        panel.className = options.compact
          ? "pt-1 pb-4"
          : "mt-5 rounded-2xl border border-success/40 bg-success-soft/40 p-4 sm:p-5";
        panel.replaceChildren(
          h("p", { class: "text-sm font-medium text-success" }, `✓ ${domain} is verified and ready to send.`),
        );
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

    footerBar.hidden = false;
    drawRecords(state);
    syncManualVisibility();
  };

  const check = async (manual = false) => {
    try {
      const state = registered ? await api.checkDomain(domain) : await api.setupDomain(domain);
      registered = true;
      show(state);
      if (state.status !== "verified") {
        const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        status.textContent = manual ? `Not visible yet · checked ${time}` : `Checked ${time} · auto-checking`;
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return handleError(error);
      if (!registered) {
        // Setting the domain up failed (taken by another account, provider error…): show why, retry on request only.
        lastRecordsKey = null;
        recordsSlot.hidden = false;
        recordsSlot.replaceChildren(
          h(
            "p",
            { class: "alert alert-danger", role: "alert" },
            error instanceof Error ? error.message : `Couldn't set up ${domain}.`,
          ),
          h(
            "div",
            { class: "mt-3" },
            button("Try again", () => check(true), "btn btn-secondary btn-sm"),
          ),
        );
        footerBar.hidden = true;
        helpSlot.hidden = true;
        status.textContent = "";
        return;
      }
      status.textContent = "Couldn't check just now · retrying soon";
    }
  };

  // Detect the DNS host from nameservers (DNS-over-HTTPS from this browser), then check for one-click Domain Connect.
  let lookup = zoneLookups.get(domain);
  if (!lookup) {
    lookup = lookupZone(domain).catch(() => null);
    zoneLookups.set(domain, lookup);
  }
  void lookup.then((info) => {
    if (!hostSlot.isConnected) return;
    zoneInfo = info;
    detected = info ? detectHost(info.nameservers) : null;
    if (!info) return drawHost();
    // Don't offer the plain dashboard while the signed approval link is still loading.
    hostSlot.replaceChildren(h("p", { class: "text-sm text-muted-foreground" }, "Checking for prefilled DNS setup…"));
    let link = connectLookups.get(domain);
    if (!link) {
      link = api.connectDomain(domain, info.zone).catch(() => {
        connectLookups.delete(domain);
        return null;
      });
      connectLookups.set(domain, link);
    }
    void link.then((found) => {
      if (!hostSlot.isConnected) return;
      connect = found;
      drawHost();
      if (latestState && latestState.status !== "verified") drawRecords(latestState);
    });
  });

  if (cached) {
    show(cached);
    status.textContent = "Auto-checking every 15s";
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

function gmailFilterCard(addresses: Address[]): HTMLElement | null {
  if (!addresses.length) return null;
  const chevron = icon(
    "chevron-down",
    `size-4 shrink-0 text-muted-foreground transition-transform ${gmailFilterOpen ? "rotate-180" : ""}`,
  );
  const body = h(
    "div",
    { class: "mt-4 border-t pt-4", hidden: !gmailFilterOpen },
    h(
      "p",
      { class: "text-sm text-muted-foreground text-pretty" },
      "Send As BCCs a copy of each sent message to your Gmail so it stays in the thread. Create a one-time filter to auto-label and archive it out of your inbox:",
    ),
    h(
      "ul",
      { class: "mt-3 divide-y border-t" },
      ...addresses.map((a) =>
        h(
          "li",
          { class: "flex flex-wrap items-center justify-between gap-3 py-3 first:pt-3 last:pb-0" },
          h("code", { class: "min-w-0 truncate font-mono text-xs text-foreground sm:text-sm" }, a.email),
          h(
            "a",
            {
              class: "btn btn-secondary btn-sm shrink-0",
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
  const toggle = h(
    "button",
    {
      type: "button",
      "aria-expanded": String(gmailFilterOpen),
      class: "flex min-h-11 w-full cursor-pointer items-center justify-between gap-4 text-left pointer-fine:min-h-0",
      onclick: () => {
        gmailFilterOpen = !gmailFilterOpen;
        toggle.setAttribute("aria-expanded", String(gmailFilterOpen));
        chevron.setAttribute(
          "class",
          `size-4 shrink-0 text-muted-foreground transition-transform ${gmailFilterOpen ? "rotate-180" : ""}`,
        );
        body.hidden = !gmailFilterOpen;
      },
    },
    h(
      "div",
      { class: "min-w-0" },
      h(
        "div",
        { class: "flex flex-wrap items-center gap-2" },
        h(
          "span",
          { class: "text-sm font-semibold text-foreground sm:text-base" },
          "Keep sent copies out of your Gmail inbox",
        ),
        h("span", { class: "badge bg-muted text-muted-foreground" }, "Optional · 30s"),
      ),
      h(
        "p",
        { class: "mt-0.5 text-sm text-muted-foreground text-pretty" },
        "Create a Gmail filter so BCC'd sent copies skip your inbox.",
      ),
    ),
    chevron,
  );
  return h("section", { class: "card mt-4 p-5 sm:px-7 sm:py-5" }, toggle, body);
}

const ADD_BOX = "mt-5 rounded-xl border bg-muted/30 p-4 sm:p-5";

/** After adding an address whose domain still needs DNS, land on the Domains tab with its records open. */
function showDnsFor(domain: DomainState | null) {
  if (!domain || domain.status === "verified") return;
  openDomain = domain.domain;
  history.pushState(null, "", "#domains");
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
        showDnsFor(domain);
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
    { class: ADD_BOX },
    h("h3", { class: "text-lg font-semibold" }, "Review and pay"),
    h(
      "div",
      { class: "mt-3 rounded-xl border bg-card p-4 text-sm" },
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

/** Adding an address from the dashboard (open once the user asks): free while the plan has room (rare), otherwise the purchase flow. */
function addAddressSection(m: Me, free: number): HTMLElement | null {
  if (!addingInDone) return null;
  const unitCents = billingNumbers(m).unitCents;
  const cancel = () => {
    addingInDone = false;
    purchase = null;
    addPrefill = null;
    render();
  };
  if (free > 0)
    return h(
      "div",
      { class: ADD_BOX },
      h("h3", { class: "mb-4 text-lg font-semibold" }, "Add an address"),
      addAddressForm({
        ctaLabel: "Add address",
        ctaClass: "btn btn-primary",
        initial: addPrefill ?? undefined,
        onAdded: async (_address, domain) => {
          addingInDone = false;
          addPrefill = null;
          showDnsFor(domain);
          await refresh();
        },
        onCancel: cancel,
      }),
    );
  if (purchase) return purchaseConfirm(purchase);
  return h(
    "div",
    { class: ADD_BOX },
    h("h3", { class: "text-lg font-semibold" }, "Add an address"),
    h(
      "p",
      { class: "mt-1 mb-4 text-sm text-muted-foreground text-pretty" },
      `${formatCents(unitCents)}/month. You see what's due today (pro rata for the rest of this billing period) before you pay.`,
    ),
    addAddressForm({
      ctaLabel: "Continue",
      ctaClass: "btn btn-primary",
      onCancel: cancel,
      initial: addPrefill ?? undefined,
      submit: async (email, name) => {
        const known = m.addresses.find((a) => a.email === email);
        if (known)
          throw new ApiError(
            known.removeAt != null
              ? "That address is leaving at your next renewal. Choose Keep on it under Archived."
              : "That address is already on your account.",
            409,
          );
        const quote = await api.previewAddress();
        purchase = { email, name, ...quote };
        render();
      },
    }),
  );
}

/** Brand marks for the install guide. Chrome is a static, trusted SVG string parsed without `innerHTML`; Firefox is /browsers/firefox.svg. */
const BROWSER_ICONS = {
  chrome: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true"><path fill="#ea4335" d="M6.68 14A20 20 0 0 1 41.32 14L31.79 19.5A9 9 0 0 0 16.21 19.5Z"/><path fill="#fbbc04" d="M41.32 14A20 20 0 0 1 24 44V33A9 9 0 0 0 31.79 19.5Z"/><path fill="#34a853" d="M24 44A20 20 0 0 1 6.68 14L16.21 19.5A9 9 0 0 0 24 33Z"/><circle cx="24" cy="24" r="8" fill="#fff"/><circle cx="24" cy="24" r="6" fill="#4285f4"/></svg>`,
} as const;

type Browser = "chrome" | "firefox";

function browserIcon(kind: Browser, size = 56): Node {
  if (kind === "firefox")
    return h("img", {
      src: "/browsers/firefox.svg",
      alt: "",
      width: String(size),
      height: String(size),
      class: "shrink-0",
    });
  const svg = new DOMParser().parseFromString(BROWSER_ICONS.chrome, "image/svg+xml").documentElement;
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "shrink-0");
  return document.importNode(svg, true);
}

/** The browser the install guide opens on: this one if it's Firefox, else Chrome (which covers Edge, Brave…). */
let installBrowser: Browser = /firefox\//i.test(navigator.userAgent) ? "firefox" : "chrome";

interface InstallGuideOptions {
  title?: string;
  subtitle?: string;
  badge?: HTMLElement | null;
  installed?: boolean;
  onMarkInstalled?: () => void;
}

/**
 * Step-by-step install for Chrome or Firefox, on this page: the store button once a listing is live (`site.extension`),
 * until then the GitHub download and the unpacked/temporary install, then logging in. Redraws in place on a browser switch.
 */
function installGuide(email: string, options: InstallGuideOptions = {}): HTMLElement {
  const box = h("div", {});
  const installed = options.installed ?? false;
  const draw = () => {
    const kind = installBrowser;
    const chrome = kind === "chrome";
    const name = chrome ? "Chrome" : "Firefox";
    // On localhost (astro dev) the guide links the latest local build (served by astro.config.ts), never the store.
    const local = import.meta.env.DEV;
    const store = local ? null : chrome ? site.extension.chromeStore : site.extension.firefoxStore;
    const storeName = chrome ? "the Chrome Web Store" : "Firefox Add-ons";

    const pick = (k: Browser, label: string) =>
      h(
        "button",
        {
          type: "button",
          "aria-pressed": String(kind === k),
          class: `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors pointer-fine:min-h-8 ${kind === k ? "bg-card text-foreground shadow-xs ring-1 ring-border/70 dark:bg-muted dark:ring-border" : "text-muted-foreground hover:text-foreground"}`,
          onclick: () => {
            installBrowser = k;
            draw();
            box.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
          },
        },
        browserIcon(k, 16),
        label,
      );

    const browserSwitcher = h(
      "div",
      {
        class:
          "inline-flex shrink-0 items-center gap-1 rounded-xl border border-border/80 bg-muted/60 p-1 dark:bg-background/70",
        role: "group",
        "aria-label": "Your browser",
      },
      pick("chrome", "Chrome"),
      pick("firefox", "Firefox"),
    );

    const headerRow = options.title
      ? h(
          "div",
          { class: "flex flex-wrap items-start justify-between gap-4" },
          h(
            "div",
            { class: "min-w-0 flex-1 basis-56" },
            h(
              "div",
              { class: "flex flex-wrap items-center gap-2.5" },
              h("h2", { class: "text-xl font-semibold" }, options.title),
              options.badge ?? null,
            ),
            options.subtitle
              ? h("p", { class: "mt-1 text-sm text-muted-foreground text-pretty" }, options.subtitle)
              : null,
          ),
          browserSwitcher,
        )
      : h(
          "div",
          { class: "flex flex-wrap items-center justify-between gap-3" },
          h("span", { class: "text-sm font-medium text-muted-foreground" }, "Browser"),
          browserSwitcher,
        );

    const primaryActionClass = installed ? "btn btn-secondary mt-3" : "btn btn-primary mt-3";
    const detail = (...children: (Node | string)[]) =>
      h("p", { class: "mt-1 text-sm text-muted-foreground text-pretty" }, ...children);
    const pasteUrl = (url: string) =>
      h(
        "div",
        { class: "mt-2.5 flex max-w-md items-center gap-2 rounded-xl border bg-muted/40 py-1.5 pr-1.5 pl-3.5" },
        h("code", { class: "min-w-0 flex-1 truncate font-mono text-xs text-foreground sm:text-[13px]" }, url),
        copyButton(url, `Copy ${url}`),
      );
    const strong = (text: string) => h("strong", { class: "font-semibold text-foreground" }, text);

    interface StepDef {
      title: string;
      body: (Node | null)[];
    }

    const loginStep: StepDef = {
      title: "Sign in from your toolbar",
      body: [
        detail(
          "Click the Send As icon in your toolbar and choose ",
          strong("Sign in with Google"),
          " with ",
          strong(email),
          ". Your addresses appear in Gmail's From picker automatically.",
        ),
      ],
    };

    const downloadStep: StepDef = local
      ? {
          title: "Download your local build",
          body: [
            detail(
              "Zipped from ",
              h("code", { class: "font-mono text-xs text-foreground sm:text-[13px]" }, `apps/extension/dist/${kind}`),
              ", which ",
              h("code", { class: "font-mono text-xs text-foreground sm:text-[13px]" }, "bun run dev"),
              " keeps rebuilding. Reload the extension after downloading again.",
            ),
            h(
              "a",
              { class: primaryActionClass, href: `/dev/extension/send-as-${kind}.zip`, download: "" },
              "Download local build",
            ),
          ],
        }
      : {
          title: "Download the latest release",
          body: [
            detail(
              "On GitHub Releases, under Assets, download ",
              h("code", { class: "font-mono text-xs text-foreground sm:text-[13px]" }, `send-as-${kind}-….zip`),
              ".",
            ),
            h(
              "a",
              { class: primaryActionClass, href: site.extension.releases, target: "_blank", rel: "noreferrer" },
              "Download from GitHub ↗",
            ),
          ],
        };

    const stepDefs: StepDef[] = store
      ? [
          {
            title: `Add Send As to ${name}`,
            body: [
              detail(`Installs from ${storeName} and updates automatically.`),
              h(
                "a",
                { class: primaryActionClass, href: store, target: "_blank", rel: "noreferrer" },
                `Add to ${name} ↗`,
              ),
            ],
          },
          loginStep,
        ]
      : chrome
        ? [
            downloadStep,
            {
              title: "Unzip to a folder you'll keep",
              body: [detail("Chrome loads the extension directly from that folder.")],
            },
            {
              title: "Open Chrome's extensions page",
              body: [
                detail(
                  "Paste this into the address bar (sites can't link to it), then switch on ",
                  strong("Developer mode"),
                  " in the top right.",
                ),
                pasteUrl("chrome://extensions"),
              ],
            },
            {
              title: "Load the folder",
              body: [
                detail(
                  "Click ",
                  strong("Load unpacked"),
                  " and choose the unzipped folder, then pin Send As from the puzzle-piece menu.",
                ),
              ],
            },
            loginStep,
          ]
        : [
            downloadStep,
            {
              title: "Open Firefox's add-on debugging page",
              body: [
                detail("Paste this into the address bar (sites can't link to it)."),
                pasteUrl("about:debugging#/runtime/this-firefox"),
              ],
            },
            {
              title: "Load the temporary add-on",
              body: [
                detail(
                  "Click ",
                  strong("Load Temporary Add-on"),
                  " and choose the zip. Firefox clears temporary add-ons on restart until the store listing is live.",
                ),
              ],
            },
            loginStep,
          ];

    const stepNodes = stepDefs.map((s, i) => {
      const hasNext = i < stepDefs.length - 1;
      return h(
        "li",
        { class: "flex gap-3.5" },
        h(
          "div",
          { class: "flex flex-col items-center", "aria-hidden": "true" },
          h(
            "span",
            {
              class:
                "grid size-7 shrink-0 place-items-center rounded-full border border-border bg-muted/70 text-xs font-semibold text-foreground",
            },
            String(i + 1),
          ),
          hasNext ? h("span", { class: "mt-1.5 w-px flex-1 bg-border/80" }) : null,
        ),
        h(
          "div",
          { class: `min-w-0 flex-1 pt-0.5 ${hasNext ? "pb-6" : ""}` },
          h("p", { class: "text-[15px] leading-snug font-semibold text-foreground" }, s.title),
          ...s.body,
        ),
      );
    });

    const sideloadNote = store
      ? null
      : h(
          "p",
          {
            class:
              "mt-5 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground text-pretty",
          },
          local
            ? "Local development build, not the store version."
            : `Not in ${storeName} yet — installs from GitHub in about a minute.${chrome ? " Also works in Edge, Brave and other Chromium browsers." : ""}`,
        );

    const markInstalledBtn =
      !installed && options.onMarkInstalled
        ? h(
            "button",
            {
              type: "button",
              class: "btn btn-ghost btn-sm text-muted-foreground hover:text-foreground",
              onclick: options.onMarkInstalled,
            },
            icon("check", "size-4 shrink-0"),
            "Mark as installed",
          )
        : null;

    box.replaceChildren(
      headerRow,
      ...(sideloadNote ? [sideloadNote] : []),
      h("ol", { class: sideloadNote ? "mt-5" : "mt-6" }, ...stepNodes),
      h(
        "div",
        { class: "mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-5" },
        h(
          "div",
          { class: "flex flex-wrap items-center gap-4" },
          h(
            "a",
            {
              class: installed ? "btn btn-primary" : "btn btn-secondary",
              href: "https://mail.google.com/",
              target: "_blank",
              rel: "noreferrer",
            },
            "Open Gmail ↗",
          ),
          h(
            "a",
            {
              class:
                "text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline",
              href: chrome ? "/install#chrome-and-chromium-browsers" : "/install#firefox",
            },
            "Full install guide",
          ),
        ),
        markInstalledBtn,
      ),
    );
  };
  draw();
  return box;
}

function doneView(): (Node | null)[] {
  return [
    ...heading(
      "Step 5 of 5",
      "Install the browser extension",
      "Send As works inside Gmail through a small browser extension. Install it on each computer you send from.",
    ),
    card(installGuide(me?.email ?? session?.email ?? "your Google account")),
    h(
      "div",
      { class: "mt-6 flex justify-center" },
      button(
        "Go to your dashboard →",
        async () => {
          onboarding = false;
          history.replaceState(null, "", location.pathname);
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

/** Lucide icon nodes for the sidebar (built as SVG elements, never parsed from a string). */
const ICONS = {
  mail: [
    ["path", { d: "m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" }],
    ["rect", { x: "2", y: "4", width: "20", height: "16", rx: "2" }],
  ],
  globe: [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" }],
    ["path", { d: "M2 12h20" }],
  ],
  archive: [
    ["rect", { width: "20", height: "5", x: "2", y: "3", rx: "1" }],
    ["path", { d: "M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" }],
    ["path", { d: "M10 12h4" }],
  ],
  puzzle: [
    [
      "path",
      {
        d: "M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z",
      },
    ],
  ],
  "credit-card": [
    ["rect", { width: "20", height: "14", x: "2", y: "5", rx: "2" }],
    ["line", { x1: "2", x2: "22", y1: "10", y2: "10" }],
    ["path", { d: "M6 14h2" }],
  ],
  copy: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" }],
  ],
  check: [["path", { d: "M20 6 9 17l-5-5" }]],
  "chevron-down": [["path", { d: "m6 9 6 6 6-6" }]],
} as const satisfies Record<string, readonly (readonly [string, Record<string, string>])[]>;

function icon(name: keyof typeof ICONS, cls = "size-4 shrink-0"): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: cls,
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  for (const [tag, attrs] of ICONS[name]) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

/** The dashboard's sections, one at a time, chosen by the URL hash (so links, Back and reloads keep the tab). */
const TABS = [
  { id: "addresses", label: "Addresses", icon: "mail" },
  { id: "domains", label: "Domains", icon: "globe" },
  { id: "archived", label: "Archived", icon: "archive" },
  { id: "extension", label: "Extension", icon: "puzzle" },
  { id: "billing", label: "Billing", icon: "credit-card" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function currentTab(): Tab {
  const id = location.hash.slice(1);
  return TABS.find((t) => t.id === id)?.id ?? "addresses";
}

/** A new address is possible unless an invoice is unpaid or the plan already has more addresses than it pays for. */
const canAdd = (m: Me) => !isPastDue(m) && m.billing.addresses <= m.billing.quantity;

function startAdding(prefill: { email: string; name: string } | null = null) {
  addingInDone = true;
  addPrefill = prefill;
  purchase = null;
  if (currentTab() !== "addresses") history.pushState(null, "", "#addresses");
  render();
  const input = root.querySelector<HTMLInputElement>("#add-email");
  input?.focus({ preventScroll: true });
  input?.scrollIntoView({ block: "center", behavior: "smooth" });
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

/** Problems that stop sending. Pending DNS is in the setup checklist instead. */
function dashboardAlerts(m: Me): (HTMLElement | null)[] {
  const pastDue = isPastDue(m);
  const overLimit = m.billing.addresses - m.billing.quantity;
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
  ];
}

/** "Finish setting up": paid → verify domains → install the extension. Gone once everything is done. */
function setupChecklist(m: Me): HTMLElement | null {
  if (isPastDue(m)) return null;
  const live = activeAddresses(m);
  const pending = pendingDomains(live);
  const domainCount = new Set(live.map((a) => domainOf(a.email))).size;
  const steps = [
    {
      done: true,
      title: "Choose your addresses and subscribe",
      detail: `${plural(m.billing.addresses)} on your plan.`,
    },
    {
      done: pending.length === 0,
      title: domainCount > 1 ? "Verify your domains" : "Verify your domain",
      detail: pending.length
        ? `${pending.join(", ")} ${pending.length === 1 ? "needs" : "need"} a few DNS records (about 2 minutes). Addresses can't send until their domain is verified.`
        : "Every domain is verified.",
      href: "#domains",
      cta: "Set up DNS",
    },
    {
      done: extensionInstalled(),
      title: "Install the extension and log in",
      detail: `Add Send As to Chrome or Firefox, then log in with Google as ${m.email}.`,
      href: "#extension",
      cta: "Install",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const next = steps.findIndex((s) => !s.done);
  return h(
    "section",
    { class: "card mt-6 p-5 sm:p-6", "aria-labelledby": "checklist-title" },
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "text-lg font-semibold", id: "checklist-title" }, "Finish setting up"),
      h("span", { class: "text-sm text-muted-foreground" }, `${doneCount} of ${steps.length} done`),
    ),
    h(
      "div",
      { class: "mt-3 grid grid-cols-3 gap-1.5", "aria-hidden": "true" },
      ...steps.map((s) => h("span", { class: `h-1.5 rounded-full ${s.done ? "bg-primary" : "bg-muted"}` })),
    ),
    h(
      "ol",
      { class: "mt-5 grid gap-4" },
      ...steps.map((s, i) =>
        h(
          "li",
          { class: "flex flex-wrap items-start gap-3 sm:flex-nowrap" },
          h(
            "span",
            {
              class: `grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${s.done ? "bg-success-soft text-success" : i === next ? "bg-primary text-primary-foreground" : "border text-muted-foreground"}`,
              "aria-hidden": "true",
            },
            s.done ? "✓" : String(i + 1),
          ),
          h(
            "div",
            { class: "min-w-0 flex-1 basis-52 pt-0.5" },
            h(
              "p",
              { class: `font-medium ${s.done ? "text-muted-foreground" : ""}` },
              h("span", { class: "sr-only" }, s.done ? "Done: " : "To do: "),
              s.title,
            ),
            s.done ? null : h("p", { class: "mt-0.5 text-sm text-muted-foreground text-pretty" }, s.detail),
          ),
          !s.done && s.href
            ? h(
                "a",
                { class: `btn btn-sm ml-10 sm:ml-0 ${i === next ? "btn-primary" : "btn-secondary"}`, href: s.href },
                `${s.cta} →`,
              )
            : null,
        ),
      ),
    ),
  );
}

/** Left navigation on wide screens; a scrolling row of the same items on phones. */
function sidebar(m: Me, active: Tab): HTMLElement {
  const pending = pendingDomains(activeAddresses(m)).length;
  const archivedCount = leavingAddresses(m).length + (m.archived?.length ?? 0);
  const count = (text: string, srText: string, tone = "bg-muted text-muted-foreground") =>
    h(
      "span",
      { class: `badge ml-auto tabular-nums ${tone}` },
      text,
      srText ? h("span", { class: "sr-only" }, ` ${srText}`) : null,
    );
  const extra: Record<Tab, HTMLElement | null> = {
    addresses: count(String(activeAddresses(m).length), ""),
    domains: pending ? count(String(pending), "need DNS", "bg-warning-soft text-warning") : null,
    archived: archivedCount ? count(String(archivedCount), "") : null,
    extension: null,
    billing: isPastDue(m) ? count("!", "payment overdue", "bg-danger-soft text-danger") : null,
  };
  return h(
    "aside",
    { class: "mb-6 lg:sticky lg:top-24 lg:mb-0 lg:self-start" },
    h(
      "div",
      {
        class:
          "mb-3 flex items-center justify-between gap-3 text-sm text-muted-foreground lg:mb-5 lg:flex-col lg:items-start lg:gap-1 lg:px-3",
      },
      h("span", { class: "min-w-0 max-w-full truncate" }, session ? session.email : ""),
      h(
        "button",
        {
          type: "button",
          class:
            "shrink-0 cursor-pointer text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline",
          onclick: () => (signOut(), render()),
        },
        "Sign out",
      ),
    ),
    h(
      "nav",
      { class: "-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0 lg:overflow-visible", "aria-label": "Account sections" },
      h(
        "ul",
        { class: "flex min-w-max gap-1 lg:min-w-0 lg:flex-col" },
        ...TABS.map((t) =>
          h(
            "li",
            {},
            h(
              "a",
              {
                href: `#${t.id}`,
                "data-tab": t.id,
                "aria-current": t.id === active ? "page" : undefined,
                class: `flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors pointer-fine:min-h-10 ${t.id === active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`,
              },
              icon(t.icon),
              t.label,
              extra[t.id],
            ),
          ),
        ),
      ),
    ),
  );
}

function addressesCard(m: Me): HTMLElement {
  const pastDue = isPastDue(m);
  const paying = m.billing.addresses;
  const unitCents = billingNumbers(m).unitCents;
  const free = m.billing.quantity - paying;
  return card(
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "text-xl font-semibold" }, "Addresses"),
      h("span", { class: "text-sm text-muted-foreground" }, `${plural(paying)} on your plan · ${usd(paying)}/month`),
    ),
    pastDue ? null : addAddressSection(m, free),
    addressList(activeAddresses(m), !pastDue, true, true),
    canAdd(m) && !addingInDone
      ? h(
          "button",
          {
            type: "button",
            class:
              "mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed px-4 text-sm font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground pointer-fine:min-h-10",
            onclick: () => startAdding(),
          },
          free > 0 ? "+ Add another address" : `+ Add another address · ${formatCents(unitCents)}/month`,
        )
      : null,
  );
}

/** Removing a domain removes all of its addresses (they move to Archived). The account must keep one address. */
function domainRemoveControl(m: Me, domain: string): HTMLElement | null {
  if (confirmingDomainRemove === domain) return null;
  const live = activeAddresses(m);
  const here = live.filter((a) => domainOf(a.email) === domain).length;
  if (isSubscribed(m) && live.length - here < 1)
    return h("span", { class: "text-sm text-muted-foreground" }, "Your only domain");
  return h(
    "button",
    {
      type: "button",
      class: "btn btn-ghost btn-sm text-danger",
      onclick: () => {
        confirmingDomainRemove = domain;
        render();
      },
    },
    "Remove",
  );
}

function domainRemoveConfirm(m: Me, domain: string): HTMLElement {
  const addresses = activeAddresses(m).filter((a) => domainOf(a.email) === domain);
  const subscribed = isSubscribed(m);
  const staying = activeAddresses(m).length - addresses.length;
  return h(
    "div",
    { class: "mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-muted/40 px-3.5 py-3" },
    h(
      "p",
      { class: "min-w-0 flex-1 basis-60 text-sm text-muted-foreground text-pretty" },
      subscribed
        ? `${domain} and its ${plural(addresses.length)} move to Archived. They keep working until your renewal, with no refund or credit. From then your plan is ${plural(staying)} · ${usd(staying)}/month.`
        : `${domain} and its ${plural(addresses.length)} move to Archived.`,
    ),
    h(
      "div",
      { class: "flex items-center gap-1.5" },
      button(
        `Remove ${domain}`,
        async () => {
          for (const a of addresses) await api.removeAddress(a.email);
          confirmingDomainRemove = null;
          toast(`${domain} moved to Archived.`, "info");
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
            confirmingDomainRemove = null;
            render();
          },
        },
        "Cancel",
      ),
    ),
  );
}

/** One row per domain; a pending domain opens its DNS records (re-checked automatically) one at a time. */
function domainsCard(m: Me): HTMLElement {
  const live = activeAddresses(m);
  const domains = [...new Set(live.map((a) => domainOf(a.email)))];
  const pending = new Set(pendingDomains(live));
  const pastDue = isPastDue(m);
  const open = openDomain === undefined ? ([...pending][0] ?? null) : openDomain;
  const addressesOf = (d: string) => live.filter((a) => domainOf(a.email) === d).map((a) => a.email);
  return h(
    "section",
    { class: "card mt-6 p-5 sm:p-7", "aria-labelledby": "domains-title" },
    h(
      "div",
      { class: "flex flex-wrap items-baseline justify-between gap-2" },
      h("h2", { class: "text-xl font-semibold", id: "domains-title" }, "Domains"),
      domains.length
        ? h(
            "span",
            { class: "text-sm text-muted-foreground" },
            `${domains.length - pending.size} of ${domains.length} verified`,
          )
        : null,
    ),
    h(
      "p",
      { class: "mt-1 text-sm text-muted-foreground text-pretty" },
      domains.length
        ? "Each domain needs a few DNS records before its addresses can send. We check automatically while this page is open. Removed domains are under Archived."
        : "Add an address to set up its domain.",
    ),
    domains.length
      ? h(
          "ul",
          { class: "mt-5 divide-y border-t" },
          ...domains.map((d) => {
            const needs = pending.has(d);
            const expanded = needs && !pastDue && open === d;
            return h(
              "li",
              { class: "last:[&>div:only-child]:pb-0 last:[&>section]:pb-0" },
              h(
                "div",
                { class: "flex flex-wrap items-center gap-3 py-4" },
                h(
                  "div",
                  { class: "min-w-0 flex-1 basis-40" },
                  h("p", { class: "truncate font-medium" }, d),
                  h("p", { class: "truncate text-sm text-muted-foreground" }, addressesOf(d).join(", ")),
                ),
                needs
                  ? h("span", { class: "badge bg-warning-soft text-warning" }, "DNS needed")
                  : h("span", { class: "badge bg-success-soft text-success" }, "✓ Verified"),
                needs && !pastDue
                  ? h(
                      "button",
                      {
                        type: "button",
                        "data-domain-toggle": d,
                        "aria-expanded": String(expanded),
                        class: `btn btn-sm ${expanded ? "btn-ghost" : "btn-primary"}`,
                        onclick: () => {
                          openDomain = expanded ? null : d;
                          render();
                          root
                            .querySelector<HTMLElement>(`[data-domain-toggle="${CSS.escape(d)}"]`)
                            ?.focus({ preventScroll: true });
                        },
                      },
                      expanded ? "Hide records" : "Set up DNS",
                    )
                  : null,
                pastDue ? null : domainRemoveControl(m, d),
              ),
              expanded ? dnsPanel(d, { compact: true }) : null,
              confirmingDomainRemove === d && !pastDue ? domainRemoveConfirm(m, d) : null,
            );
          }),
        )
      : null,
  );
}

/** Removed addresses and domains. Ones still working until renewal can be kept; ones that have ended can be added again. */
function archivedCard(m: Me): HTMLElement {
  const leaving = leavingAddresses(m);
  const ended = m.archived ?? [];
  const pastDue = isPastDue(m);
  const liveDomains = new Set(activeAddresses(m).map((a) => domainOf(a.email)));
  const domainRows = new Map<string, { emails: string[]; leaving: boolean }>();
  for (const [email, isLeaving] of [
    ...leaving.map((a) => [a.email, true] as const),
    ...ended.map((a) => [a.email, false] as const),
  ]) {
    const d = domainOf(email);
    if (liveDomains.has(d)) continue;
    const row = domainRows.get(d) ?? { emails: [], leaving: false };
    row.emails.push(email);
    row.leaving ||= isLeaving;
    domainRows.set(d, row);
  }
  const section = (title: string, lead: string, rows: HTMLElement[]) =>
    h(
      "section",
      { class: "mt-6 first:mt-5" },
      h("h3", { class: "text-sm font-semibold" }, title),
      h("p", { class: "mt-0.5 text-sm text-muted-foreground text-pretty" }, lead),
      h("ul", { class: "mt-3 divide-y rounded-xl border" }, ...rows),
    );
  const rowShell = (...children: (Node | null)[]) =>
    h("li", { class: "flex flex-wrap items-center gap-3 px-4 py-3" }, ...children);
  const label = (title: string, detail: string) =>
    h(
      "div",
      { class: "min-w-0 flex-1 basis-48" },
      h("p", { class: "truncate font-medium text-muted-foreground" }, title),
      h("p", { class: "text-sm text-muted-foreground" }, detail),
    );
  const addAgain = (a: { email: string; name: string }) =>
    pastDue
      ? null
      : h(
          "button",
          {
            type: "button",
            class: "btn btn-secondary btn-sm",
            onclick: () => startAdding({ email: a.email, name: a.name }),
          },
          "Add again",
        );

  const addressRows = [
    ...leaving.map((a) =>
      rowShell(
        label(a.email, `Works until ${formatDate(a.removeAt!)}, then it ends`),
        h("span", { class: "badge border bg-muted text-muted-foreground" }, `Leaving ${formatDate(a.removeAt!)}`),
        pastDue
          ? null
          : button(
              "Keep",
              async () => {
                await api.restoreAddress(a.email);
                toast(`${a.email} stays on your plan. Nothing is charged until your next renewal.`);
                await refresh();
              },
              "btn btn-secondary btn-sm",
            ),
      ),
    ),
    ...ended.map((a) =>
      rowShell(
        label(a.email, `Archived ${formatDate(a.archivedAt)}${a.name ? ` · ${a.name}` : ""}`),
        h("span", { class: "badge border bg-muted text-muted-foreground" }, "Archived"),
        addAgain(a),
      ),
    ),
  ];
  const domainList = [...domainRows].map(([d, info]) =>
    rowShell(
      label(d, info.emails.join(", ")),
      h(
        "span",
        { class: "badge border bg-muted text-muted-foreground" },
        info.leaving ? "Leaving at renewal" : "Archived",
      ),
    ),
  );
  return card(
    h("h2", { class: "text-xl font-semibold" }, "Archived"),
    addressRows.length || domainList.length
      ? h(
          "div",
          {},
          addressRows.length
            ? section(
                "Addresses",
                "Removed addresses. They can't send once they end, and they aren't on your invoice.",
                addressRows,
              )
            : null,
          domainList.length ? section("Domains", "Domains with no address left on your account.", domainList) : null,
        )
      : h(
          "p",
          { class: "mt-2 text-sm text-muted-foreground text-pretty" },
          "Nothing here yet. When you remove an address or a domain it moves here, and you can bring it back.",
        ),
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
        "Invoices, receipts, your card and cancelling. Add or remove addresses on the ",
        h("a", { class: "link", href: "#addresses" }, "Addresses"),
        " tab.",
      ),
    ),
  );
}

function extensionCard(m: Me): HTMLElement {
  const installed = extensionInstalled();
  return h(
    "div",
    {},
    card(
      installGuide(m.email, {
        title: "Install the extension",
        subtitle: "Adds a From picker to Gmail. Install it on each computer you send from.",
        badge: installed ? h("span", { class: "badge bg-success-soft text-success" }, "✓ Installed here") : null,
        installed,
        onMarkInstalled: () => {
          localStorage.setItem(EXTENSION_KEY, "1");
          toast("Marked as installed. Open Gmail and pick your address in the From field.");
          render();
        },
      }),
    ),
    gmailFilterCard(activeAddresses(m)),
  );
}

function dashboardView(m: Me): (Node | null)[] {
  const tab = currentTab();
  const paying = m.billing.addresses;
  const unitCents = billingNumbers(m).unitCents;
  const free = m.billing.quantity - paying;
  const renewal = summary?.cancelAt
    ? `ends ${formatDate(summary.cancelAt)}`
    : summary?.renewsAt
      ? `renews ${formatDate(summary.renewsAt)}`
      : null;
  const summaryLine = [plural(paying), `${usd(paying)}/month`, renewal].filter(Boolean).join(" · ");
  return [
    h(
      "div",
      { class: "lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10" },
      sidebar(m, tab),
      h(
        "div",
        { class: "min-w-0" },
        h(
          "div",
          { class: "flex flex-wrap items-end justify-between gap-x-6 gap-y-4" },
          h(
            "div",
            { class: "min-w-0" },
            h(
              "h1",
              { class: "text-2xl font-semibold tracking-tight text-balance outline-none sm:text-3xl", tabindex: "-1" },
              "Your account",
            ),
            h("p", { class: "mt-1.5 text-sm text-muted-foreground sm:text-base" }, summaryLine),
          ),
          canAdd(m)
            ? h(
                "button",
                {
                  type: "button",
                  class: `btn w-full sm:w-auto ${tab === "addresses" ? "btn-primary" : "btn-secondary"}`,
                  onclick: () => startAdding(),
                },
                free > 0 ? "+ Add address" : `+ Add address · ${formatCents(unitCents)}/mo`,
              )
            : null,
        ),
        ...dashboardAlerts(m),
        tab === "addresses" ? setupChecklist(m) : null,
        tab === "domains"
          ? domainsCard(m)
          : tab === "archived"
            ? archivedCard(m)
            : tab === "extension"
              ? extensionCard(m)
              : tab === "billing"
                ? billingCard(m)
                : addressesCard(m),
      ),
    ),
  ];
}

// ---- routing ----------------------------------------------------------------------------------

function mount(view: View, nodes: (Node | null)[]) {
  for (const t of timers) clearInterval(t);
  timers = [];
  const header =
    session && view !== "dashboard"
      ? h(
          "div",
          { class: "mb-6 flex items-center justify-between gap-3 text-sm text-muted-foreground" },
          h("span", { class: "truncate" }, `Signed in as ${session.email}`),
          h("button", { type: "button", class: "link shrink-0", onclick: () => (signOut(), render()) }, "Sign out"),
        )
      : null;
  // The dashboard (sidebar + content) gets the full page width; the setup steps stay one narrow column.
  root.parentElement?.classList.toggle("max-w-6xl", view === "dashboard");
  root.parentElement?.classList.toggle("max-w-2xl", view !== "dashboard");
  root.replaceChildren(...[header, progress(view), ...nodes].filter((n): n is Node => !!n));
  root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
}

function render() {
  const view = viewFor({ signedIn: !!session, me, readyToActivate, awaitingPayment, dnsLater, onboarding });
  currentView = view;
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
  if (installed) localStorage.setItem(EXTENSION_KEY, "1");
  if (installed)
    toast(
      session
        ? "Extension installed. Click its icon and choose Sign in with Google."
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

// Dashboard tabs live in the URL hash: switching tabs (links, Back/Forward) re-renders and keeps focus on the tab.
window.addEventListener("hashchange", () => {
  if (currentView !== "dashboard") return;
  render();
  root.querySelector<HTMLElement>('[data-tab][aria-current="page"]')?.focus({ preventScroll: true });
});

void start();
