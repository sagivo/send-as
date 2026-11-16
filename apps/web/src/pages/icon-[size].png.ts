import type { APIRoute, GetStaticPaths } from "astro";
import { fullBleedSvg, logoSvg, pngResponse, renderPng } from "../lib/icons";

// /icon-192.png, /icon-512.png and /icon-maskable.png for the web app manifest.
export const getStaticPaths = (() => [
  { params: { size: "192" } },
  { params: { size: "512" } },
  { params: { size: "maskable" } },
]) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) =>
  pngResponse(
    await (params.size === "maskable" ? renderPng(fullBleedSvg, 512) : renderPng(logoSvg, Number(params.size))),
  );
