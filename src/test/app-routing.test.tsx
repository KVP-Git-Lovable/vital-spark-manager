import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { routeTree } from "@/routeTree.gen";
import { getRouter } from "@/router";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });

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

    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });
    const stranded = urls.filter((url) => {
      const id = router.matchRoutes(url).at(-1)?.routeId;
      return id === rootRouteId || String(id).endsWith("/$");
    });
    expect(stranded).toEqual([]);
  });

  /**
   * The real router, not one assembled here, writes an unquoted query.
   *
   * The serializer has its own tests. This one asks a different question:
   * whether the application's own router is actually using it. The clinic
   * could not book an appointment for a day because the answer to that
   * question was no - navigate("/appointments?new=1") reached the address bar
   * as ?new="1" and the page reading it never matched.
   */
  it("writes a query the pages can read back, through the app's own router", () => {
    const router = getRouter();

    const location = router.buildLocation({
      to: "/appointments",
      search: { new: "1", patient_id: "a8939c43-11cd-4176-abaa-40503053a009" },
    } as never);

    expect(location.searchStr).toBe(
      "?new=1&patient_id=a8939c43-11cd-4176-abaa-40503053a009",
    );
    // What Appointments.tsx actually asks, spelled out: the comparison that
    // was failing.
    expect(new URLSearchParams(location.searchStr).get("new")).toBe("1");
  });

  /**
   * Modules are fetched before the click, not after it.
   *
   * Every module is its own chunk, so with preloading off the first visit to
   * one in a session is a download the user waits through while the screen
   * still shows the module they left. The clinic reported exactly that.
   *
   * Asked of the application's own router, because this is one option in one
   * file and nothing else would notice it being dropped.
   */
  it("preloads a module when somebody aims at it", () => {
    expect(getRouter().options.defaultPreload).toBe("intent");
  });
});
