import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, type Attachment, type PublicSender } from "../core/types";

export type StatusKind = "info" | "error" | "success";

export interface PickerOptions {
  doc: Document;
  senders: PublicSender[];
  /** Label for the no-op choice that leaves Gmail's own sending untouched. */
  defaultLabel: string;
  selectedId: string | null;
  onChange(senderId: string | null): void;
  onUnlock(): void;
}

export interface Picker {
  element: HTMLElement;
  selected(): string | null;
  select(senderId: string | null): void;
  /** Files added with "Attach files". */
  attachments(): Attachment[];
  clearAttachments(): void;
  setSenders(senders: PublicSender[]): void;
  setStatus(text: string, kind?: StatusKind, action?: { label: string; run(): void }): void;
  setBusy(busy: boolean): void;
  floating(): void;
}

const STYLE = `
:host { all: initial; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 6px 12px; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #202124; background: #f6f8fc; border-bottom: 1px solid #e0e3e7; }
.bar.floating { position: absolute; z-index: 9999; top: 4px; right: 40px; border: 1px solid #c4c7c5; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,.2); }
label { color: #5f6368; font-weight: 500; }
select { font: inherit; padding: 3px 6px; border: 1px solid #c4c7c5; border-radius: 6px; background: #fff; color: inherit; max-width: 260px; }
select:focus-visible, button:focus-visible { outline: 2px solid #055bcc; outline-offset: 1px; }
.status { flex: 1 1 100%; }
.status.error { color: #b3261e; } .status.success { color: #146c2e; } .status.info { color: #5f6368; }
button { font: inherit; border: 0; background: none; color: #055bcc; cursor: pointer; padding: 0; text-decoration: underline; }
.attach { display: none; align-items: center; gap: 6px; flex-wrap: wrap; }
.bar.custom .attach { display: flex; }
.chip { display: inline-flex; gap: 4px; align-items: center; border: 1px solid #c4c7c5; border-radius: 99px; padding: 1px 4px 1px 10px; font-size: 12px; background: #fff; }
.chip button { text-decoration: none; color: inherit; font-size: 14px; line-height: 1; padding: 2px 5px; }
.brand { margin-left: auto; color: #80868b; font-size: 11px; }
@media (prefers-color-scheme: dark) { .bar { background: #1f2124; color: #e3e3e3; border-color: #3c4043; } select, .chip { background: #2b2d30; border-color: #5f6368; } label, .status.info { color: #9aa0a6; } .status.error { color: #f2b8b5; } .status.success { color: #81c995; } button { color: #8ab4f8; } }
`;

/** The "From" picker injected into a compose window. Lives in a shadow root so Gmail's CSS can't touch it. */
export function createPicker(options: PickerOptions): Picker {
  const { doc } = options;
  const host = doc.createElement("div");
  host.setAttribute("data-sendas-bridge", "picker");
  const shadow = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const bar = doc.createElement("div");
  bar.className = "bar";

  const label = doc.createElement("label");
  label.textContent = "From";
  const select = doc.createElement("select");
  select.id = "from";
  label.htmlFor = "from";
  const brand = doc.createElement("span");
  brand.className = "brand";
  brand.textContent = "SendAs Bridge";
  const status = doc.createElement("div");
  status.className = "status info";
  status.setAttribute("role", "status");
  status.hidden = true;

  // Our own attach control: Gmail's paperclip files can't be read by an extension.
  const attach = doc.createElement("div");
  attach.className = "attach";
  const fileInput = doc.createElement("input");
  fileInput.type = "file";
  fileInput.multiple = true;
  fileInput.hidden = true;
  const attachButton = doc.createElement("button");
  attachButton.type = "button";
  attachButton.textContent = "Attach files";
  attachButton.addEventListener("click", () => fileInput.click());
  const chips = doc.createElement("span");
  attach.append(attachButton, fileInput, chips);
  let files: Attachment[] = [];

  const renderChips = () => {
    chips.replaceChildren();
    for (const [index, file] of files.entries()) {
      const chip = doc.createElement("span");
      chip.className = "chip";
      chip.append(doc.createTextNode(file.filename));
      const remove = doc.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${file.filename}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        files = files.filter((_, i) => i !== index);
        renderChips();
      });
      chip.append(remove);
      chips.append(chip);
    }
  };
  const size = (list: Attachment[]) =>
    list.reduce((sum, file) => sum + Math.floor((file.contentBase64.length * 3) / 4), 0);
  fileInput.addEventListener("change", async () => {
    const picked = [...(fileInput.files ?? [])];
    fileInput.value = "";
    const next: Attachment[] = [];
    for (const file of picked) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      next.push({
        filename: file.name || "attachment",
        contentType: file.type || "application/octet-stream",
        contentBase64: btoa(binary),
      });
    }
    const all = [...files, ...next];
    if (all.length > MAX_ATTACHMENTS || size(all) > MAX_ATTACHMENT_BYTES) {
      picker.setStatus(`Attachments are limited to ${MAX_ATTACHMENTS} files and 14 MB in total.`, "error");
      return;
    }
    files = all;
    picker.setStatus("");
    renderChips();
  });

  bar.append(label, select, attach, brand, status);
  shadow.append(style, bar);

  let busy = false;
  let senders = options.senders;

  const fill = (selectedId: string | null) => {
    select.replaceChildren();
    const def = doc.createElement("option");
    def.value = "";
    def.textContent = options.defaultLabel;
    select.append(def);
    for (const sender of senders) {
      const option = doc.createElement("option");
      option.value = sender.id;
      option.textContent = sender.name ? `${sender.name} <${sender.email}>` : sender.email;
      select.append(option);
    }
    select.value = senders.some((s) => s.id === selectedId) ? (selectedId as string) : "";
  };
  fill(options.selectedId);

  const sync = () => bar.classList.toggle("custom", !!select.value);
  select.addEventListener("change", () => {
    sync();
    picker.setStatus("");
    options.onChange(select.value || null);
  });

  sync();

  const picker: Picker = {
    element: host,
    selected: () => select.value || null,
    select(senderId) {
      select.value = senders.some((s) => s.id === senderId) ? (senderId as string) : "";
      sync();
    },
    attachments: () => files,
    clearAttachments() {
      files = [];
      renderChips();
    },
    setSenders(next) {
      const current = select.value || null;
      senders = next;
      fill(current);
      sync();
    },
    setStatus(text, kind = "info", action) {
      status.replaceChildren();
      status.hidden = !text;
      status.className = `status ${kind}`;
      if (!text) return;
      status.append(doc.createTextNode(text));
      if (action) {
        status.append(doc.createTextNode(" "));
        const button = doc.createElement("button");
        button.type = "button";
        button.textContent = action.label;
        button.addEventListener("click", action.run);
        status.append(button);
      }
    },
    setBusy(next) {
      busy = next;
      select.disabled = busy;
    },
    floating() {
      bar.classList.add("floating");
    },
  };
  return picker;
}
