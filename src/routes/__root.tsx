import type { ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, Suspense, type ReactNode } from "react";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
  Scripts,
  useRouter,
} from "@tanstack/react-router";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import appCss from "../styles.css?url";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { ThemeProvider } from "@/hooks/useTheme";
import { ModalProvider } from "@/hooks/useModal";
import { InstallBanner } from "@/components/pwa/InstallBanner";
import { AppErrorBoundary } from "@/components/shared/AppErrorBoundary";
import { AppLoadingScreen } from "@/components/shared/AppLoadingScreen";
import { useCurrencySettings } from "@/lib/currency";
import NotFound from "@/pages/NotFound";

/** Loads admin currency settings once so every amount formats consistently. */
function CurrencyLoader() {
  useCurrencySettings();
  return null;
}

/** Shown briefly while a lazy-loaded page chunk downloads. */
function PageLoader() {
  // A page file that stalls (rather than fails) used to spin for ever.
  return <AppLoadingScreen variant="spinner" />;
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // viewport-fit=cover is REQUIRED by the black-translucent status bar below:
      // without it the safe-area insets resolve to 0px and the header sits under
      // the clock and the notch in the installed app. No maximum-scale /
      // user-scalable=no: pinch zoom must keep working (WCAG 1.4.4).
      { name: "viewport", content: "width=device-width, initial-scale=1.0, viewport-fit=cover" },
      { title: "The Skin Clinic" },
      { name: "description", content: "The Skin Clinic — clinic management made simple" },
      { name: "author", content: "The Skin Clinic" },
      { name: "theme-color", content: "#f5f7fa", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#1e293b", media: "(prefers-color-scheme: dark)" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "The Skin Clinic" },
      { property: "og:title", content: "The Skin Clinic" },
      { property: "og:description", content: "The Skin Clinic — clinic management made simple" },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "/pwa-512.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@ClinicQuickapp" },
      { name: "twitter:image", content: "/pwa-512.png" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico?v=2" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon.png?v=2" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png?v=2" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: () => <NotFound />,
  errorComponent: RootErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <ThemeProvider>
              <ModalProvider>
                <Toaster />
                <Sonner />
                <InstallBanner />
                <CurrencyLoader />
                <Suspense fallback={<PageLoader />}>
                  <Outlet />
                </Suspense>
              </ModalProvider>
            </ThemeProvider>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

function RootErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="max-w-sm text-center">
        <h1 className="text-lg font-semibold">This page didn't load</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Something went wrong. Try again, or go back to the start.
        </p>
        <div className="mt-4 flex items-center justify-center gap-3">
          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Try again
          </button>
          <Link to="/" className="rounded-md border px-4 py-2 text-sm font-medium">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
