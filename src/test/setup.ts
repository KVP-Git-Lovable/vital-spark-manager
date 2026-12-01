import "@testing-library/jest-dom";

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

/**
 * jsdom has no IntersectionObserver, and framer-motion's `whileInView` asks
 * for one the moment a component using it mounts. Without this the component
 * throws during commit and every test in the file fails with a reference
 * error rather than anything to do with the component.
 *
 * It reports nothing as intersecting, which is the honest stub: a test that
 * cares about reveal-on-scroll has to drive it itself, and a test that does
 * not is unaffected because the project's reveal wrapper renders its children
 * either way.
 */
class TestIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly scrollMargin = "";
  readonly thresholds: ReadonlyArray<number> = [];
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }
}
if (!("IntersectionObserver" in window)) {
  Object.defineProperty(window, "IntersectionObserver", {
    writable: true, configurable: true, value: TestIntersectionObserver,
  });
  Object.defineProperty(globalThis, "IntersectionObserver", {
    writable: true, configurable: true, value: TestIntersectionObserver,
  });
}
