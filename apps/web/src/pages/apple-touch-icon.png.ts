import type { APIRoute } from "astro";
import { fullBleedSvg, pngResponse, renderPng } from "../lib/icons";

export const GET: APIRoute = async () => pngResponse(await renderPng(fullBleedSvg, 180));
