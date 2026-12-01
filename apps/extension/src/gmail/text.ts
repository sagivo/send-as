const BLOCK = new Set([
  "DIV",
  "P",
  "LI",
  "UL",
  "OL",
  "BLOCKQUOTE",
  "TR",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "PRE",
  "TABLE",
  "HR",
]);

/** Plain-text rendering of an HTML subtree (the text/plain alternative part). */
export function htmlToText(root: Node): string {
  let out = "";
  const walk = (node: Node, quoted: boolean) => {
    if (node.nodeType === 3) {
      out += (node.textContent ?? "").replace(/ /g, " ");
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName;
    if (tag === "SCRIPT" || tag === "STYLE") return;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    if (tag === "IMG") {
      out += el.getAttribute("alt") ?? "";
      return;
    }
    const block = BLOCK.has(tag);
    if (block && out && !out.endsWith("\n")) out += "\n";
    const start = out.length;
    for (const child of el.childNodes) walk(child, quoted);
    if (tag === "A") {
      const href = el.getAttribute("href");
      const label = out.slice(start).trim();
      if (href && /^https?:/i.test(href) && href !== label) out += ` (${href})`;
    }
    if (tag === "BLOCKQUOTE") {
      const quote = out
        .slice(start)
        .split("\n")
        .map((line) => (line ? `> ${line}` : line))
        .join("\n");
      out = out.slice(0, start) + quote;
    }
    if (block && !out.endsWith("\n")) out += "\n";
  };
  walk(root, false);
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
