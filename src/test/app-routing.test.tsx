import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  /**
   * Every link in the sidebar has to land somewhere real.
   *
   * The migration generated a route file per page and missed two: /reports and
   * /reports/$key. The pages were still there and the sidebar still linked to
   * Reports, so clicking it fell through to the catch-all. Nothing failed -
   * routeTree.gen.ts still named the routes, so it read as correct until the
   * generator next ran and quietly dropped them.
   *
   * Source text for the URLs, because the nav arrays are module-local and this
   * is about the links a person can actually click.
   */
  it("matches a real page for every link in the sidebar, not the catch-all", () => {
    const source = readFileSync("src/components/layout/AppSidebar.tsx", "utf8");
    const urls = [...source.matchAll(/url:\s*"([^"]+)"/g)].map((m) => m[1]);
    // Reading zero would mean the regex had gone stale and this was passing on
    // an empty list, which is the failure mode it exists to prevent.
    expect(urls.length).toBeGreaterThan(20);

    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const stranded = urls.filter((url) => {
      const id = router.matchRoutes(url).at(-1)?.routeId;
      return id === rootRouteId || String(id).endsWith("/$");
    });
    expect(stranded).toEqual([]);
  });
});
