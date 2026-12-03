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
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
