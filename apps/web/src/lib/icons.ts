/**
 * App icons rendered at build time from one SVG (keep in sync with
 * components/LogoMark.astro and public/favicon.svg).
 */
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

const GRADIENT = `<defs><linearGradient id="g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop stop-color="#2e76e2"/><stop offset="1" stop-color="#044ba8"/></linearGradient></defs>`;
const MARK = `<g transform="translate(0 -2.5)"><path d="M6.5 9.5h19a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-19A1.5 1.5 0 0 1 5 21V11a1.5 1.5 0 0 1 1.5-1.5Z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="m5.5 10.5 10.5 7.5 10.5-7.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g><path d="M10 26h12m-4-4 4 4-4 4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Rounded mark with transparent corners (favicons, "any" purpose icons). */
export const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${GRADIENT}<rect width="32" height="32" rx="9" fill="url(#g)"/>${MARK}</svg>`;

/** Full-bleed square with the mark inside the safe zone (iOS & Android maskable). */
export const fullBleedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${GRADIENT}<rect width="32" height="32" fill="url(#g)"/><g transform="translate(16 16) scale(0.7) translate(-16 -16)">${MARK}</g></svg>`;

export function renderPng(svg: string, size: number): Promise<Buffer> {
  return optimizePng(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng());
}

/**
 * Lossless recompression (resvg's PNGs are 2–4× larger than needed). Avoid
 * sharp's `palette`/`effort`/`quality` options: they quantise colours, which
 * bands the OG image gradients.
 */
export function optimizePng(png: Buffer): Promise<Buffer> {
  return sharp(png).png({ compressionLevel: 9 }).toBuffer();
}

/** Wraps a PNG in an ICO container (all modern browsers accept PNG-in-ICO). */
export function pngToIco(png: Buffer, size: number): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // one image
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(header.length + entry.length, 12);
  return Buffer.concat([header, entry, png]);
}

export const pngResponse = (body: Buffer, type = "image/png") =>
  new Response(new Uint8Array(body), { headers: { "content-type": type } });
