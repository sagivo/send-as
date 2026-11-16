/**
 * Open Graph images (1200×630), rendered at build time with Satori + Resvg.
 * Every page and blog post gets a branded, legible social card for free.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { site } from "../config/site";
import { logoSvg, optimizePng } from "./icons";

const require = createRequire(import.meta.url);
const font = (weight: 400 | 700) =>
  readFile(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`));

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700; style: "normal" }[]> | undefined;
const loadFonts = () =>
  (fonts ??= Promise.all([font(400), font(700)]).then(([regular, bold]) => [
    { name: "Inter", data: regular, weight: 400 as const, style: "normal" as const },
    { name: "Inter", data: bold, weight: 700 as const, style: "normal" as const },
  ]));

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (
  type: string,
  style: Record<string, unknown>,
  children?: unknown,
  extra: Record<string, unknown> = {},
): Node => ({
  type,
  props: { style, children, ...extra },
});

export async function renderOgImage({
  title,
  subtitle,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
}) {
  const logo = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString("base64")}`;
  const tree = h(
    "div",
    {
      width: "100%",
      height: "100%",
      boxSizing: "border-box", // keep the padding inside the 1200×630 canvas
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "72px 80px",
      backgroundColor: "#09090b",
      backgroundImage:
        "radial-gradient(circle at 85% -10%, rgba(99,102,241,0.55), transparent 55%), radial-gradient(circle at 0% 110%, rgba(217,70,239,0.35), transparent 50%)",
      color: "#fafafa",
      fontFamily: "Inter",
    },
    [
      h("div", { display: "flex", alignItems: "center", gap: 18 }, [
        h("img", { width: 56, height: 56 }, undefined, { src: logo, width: 56, height: 56 }),
        h("div", { fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }, site.name),
      ]),
      h(
        "div",
        { display: "flex", flexDirection: "column", gap: 24 },
        [
          eyebrow
            ? h(
                "div",
                { fontSize: 26, fontWeight: 700, color: "#a5b4fc", textTransform: "uppercase", letterSpacing: 2 },
                eyebrow,
              )
            : null,
          h(
            "div",
            {
              display: "block",
              fontSize: title.length > 80 ? 56 : title.length > 40 ? 64 : 72,
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: -2,
              maxWidth: 1000,
              lineClamp: 3,
            },
            title,
          ),
          subtitle
            ? h(
                "div",
                { display: "block", fontSize: 30, color: "#a1a1aa", lineHeight: 1.4, maxWidth: 940, lineClamp: 2 },
                subtitle,
              )
            : null,
        ].filter(Boolean),
      ),
      h("div", { display: "flex", fontSize: 24, color: "#71717a" }, new URL(site.url).host),
    ],
  );
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts: await loadFonts() });
  return optimizePng(new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng());
}
