// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

/**
 * The theme provider has to survive a server render.
 *
 * The move to TanStack Start turned on SSR, and ThemeProvider sets the CSS
 * variables from inside a useState initialiser - which is to say, during
 * render. On the server there is no document, so it threw "document is not
 * defined" and EVERY route answered 500, including /login. The clinic saw
 * "This page didn't load" on a white screen.
 *
 * `// @vitest-environment node` at the top is the whole point: under the
 * default jsdom environment `document` exists and this test cannot fail,
 * however broken the guard is.
 */

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) },
}));
vi.mock("./useAuth", () => ({
  useAuth: () => ({ staffProfile: null, user: null, loading: false }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

describe("rendering the theme on the server", () => {
  it("renders without a document", async () => {
    expect(typeof document).toBe("undefined");
    const { ThemeProvider } = await import("./useTheme");
    expect(() => renderToString(<ThemeProvider><p>clinic</p></ThemeProvider>)).not.toThrow();
  });

  it("still renders what it wraps", async () => {
    const { ThemeProvider } = await import("./useTheme");
    expect(renderToString(<ThemeProvider><p>clinic</p></ThemeProvider>)).toContain("clinic");
  });
});
