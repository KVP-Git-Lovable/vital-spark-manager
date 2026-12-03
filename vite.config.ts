import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";
import { PATIENT_ARTICLE_NAVIGATION } from "./src/lib/patientArticlePath";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),
    VitePWA({
      // "prompt", not "autoUpdate". With autoUpdate the service worker took
      // control and reloaded every open tab the moment a new build shipped -
      // and this app is deployed several times a day, so staff had the page
      // vanish under them mid-form.
      //
      // "prompt" alone went too far the other way: a waiting build was applied
      // only if somebody noticed a toast, and navigations are answered from the
      // old worker's precache, so everyone sat on a stale copy of the app for
      // days with reloading making no difference. registerPwa now applies a
      // build that was already waiting when the page loaded - nothing is typed
      // at that point - and only asks about one that turns up mid-session.
      registerType: "prompt",
      injectRegister: null,
      devOptions: { enabled: false },
      includeAssets: ["favicon.png", "skin-clinic-logo.png", "apple-touch-icon.png"],
      workbox: {
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // Navigations are answered from the precached index.html of whichever
        // build the installed worker belongs to - vite-plugin-pwa defaults
        // navigateFallback to "index.html", and the NavigationRoute that
        // creates is registered before the NetworkFirst rule below, which
        // workbox's first-match router therefore never reaches. A path named
        // here makes that route stand down, so the request falls through to
        // NetworkFirst and the browser fetches the CURRENT app.
        //
        // The patient-version page is on this list because a new tab opened on
        // it was being served an app too old to have its route, and showed the
        // clinic sidebar with a 404 instead of the article.
        navigateFallbackDenylist: [/^\/~oauth/, PATIENT_ARTICLE_NAVIGATION],
        // The new worker activates on its own. Without this, a phone running an
        // old page bundle (whose old registration code never applies a waiting
        // worker) stays stuck on that build for ever - even reinstalling the
        // home-screen app keeps Chrome's site storage and the old worker. This
        // does not reload anything: an open page keeps running until the next
        // time it is opened or navigated, so no form is interrupted.
        skipWaiting: true,
        clientsClaim: true,
        // Workbox's default keeps every superseded precache for ever, so a
        // phone could go on being served an index.html from a build whose
        // hashed chunks no longer exist on the server.
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "skin-clinic-pages",
              // Only the paths on navigateFallbackDenylist above ever reach
              // this rule; everything else is handled by the NavigationRoute
              // before it. precacheFallback keeps those paths working offline:
              // no network and no cached copy of that page falls back to the
              // precached shell, rather than the browser's offline error.
              precacheFallback: { fallbackURL: "index.html" },
            },
          },
          {
            urlPattern: ({ request }) =>
              ["script", "style", "font", "image"].includes(request.destination),
            handler: "CacheFirst",
            options: {
              cacheName: "skin-clinic-assets",
              // Without this the cache kept every superseded chunk for ever, so
              // a long-lived browser hoarded old builds it could never use.
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
        ],
      },
      manifest: {
        name: "The Skin Clinic",
        short_name: "Skin Clinic",
        description: "Clinic management made simple",
        theme_color: "#1e293b",
        background_color: "#f5f7fa",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-query"],
  },
  optimizeDeps: {
    include: ["react", "react-dom", "@tanstack/react-query"],
  },
}));
