import type { MetadataRoute } from "next";

/**
 * Makes the app installable — "Add to Home screen" on Android and iPhone opens it
 * full screen with its own icon, the step before a store app (docs/responsive-ui-rules.md
 * §2a). It opens on the sign-in page, which sends a signed-in person to their panel.
 * No service worker: nothing is cached offline, because a clinic's data must be live.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FlexicaAI",
    short_name: "FlexicaAI",
    description: "AI-powered health management platform",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f7fafb",
    theme_color: "#14b8b8",
    // Real PNG sizes for the phone's splash screen and home screen (owner, 2026-12-04:
    // the splash logo looked pixelated). Android draws the splash icon at ~400–600 px and
    // picks the largest PNG; the only one was 180 px, stretched about four times. All of
    // these are rendered from the vector mark in src/app/icon.svg. The maskable one keeps
    // the mark inside the 80% safe zone, so a round launcher icon never cuts it.
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
