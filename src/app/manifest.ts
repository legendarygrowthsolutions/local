import type { MetadataRoute } from "next";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/utils";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: `Local plans, local people. ${SITE_TAGLINE}`,
    start_url: "/",
    display: "standalone",
    background_color: "#FFF7EB",
    theme_color: "#470937",
    icons: [
      { src: "/brand/tonite-icon-tn.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/brand/tonite-icon-tn-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png", purpose: "any" },
    ],
  };
}
