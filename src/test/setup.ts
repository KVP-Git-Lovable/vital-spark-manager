import "@testing-library/jest-dom/vitest";

// Only when there is a window to patch. A test file may declare
// `@vitest-environment node` - the SSR tests do, because under jsdom a
// document always exists and an SSR guard cannot be shown to work - and this
// setup runs for those too. Unguarded it threw before the test body was
// reached.
if (typeof window !== "undefined") {
Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
}
