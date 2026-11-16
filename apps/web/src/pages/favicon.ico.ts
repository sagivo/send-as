import type { APIRoute } from "astro";
import { logoSvg, pngResponse, pngToIco, renderPng } from "../lib/icons";

export const GET: APIRoute = async () => pngResponse(pngToIco(await renderPng(logoSvg, 32), 32), "image/x-icon");
