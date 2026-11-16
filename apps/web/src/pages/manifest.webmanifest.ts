import type { APIRoute } from "astro";
import { site } from "../config/site";

export const GET: APIRoute = () =>
  Response.json(
    {
      id: "/",
      name: site.name,
      short_name: site.name,
      description: site.description,
      start_url: "/dashboard",
      scope: "/",
      display: "standalone",
      background_color: site.themeColor.light,
      theme_color: site.themeColor.light,
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "content-type": "application/manifest+json" } },
  );
