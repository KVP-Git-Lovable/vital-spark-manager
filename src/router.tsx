import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { parseSearch, stringifySearch } from "./lib/searchSerializer";

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: 2,
        networkMode: "always",
        // Without these two every query was stale the instant it resolved AND
        // refetched whenever the window regained focus - so clicking back into
        // the browser re-ran every query on the page, whole-table fetches
        // included. A minute of staleness is the right trade: mutations already
        // invalidate the keys they touch.
        staleTime: 60_000,
        refetchOnWindowFocus: false,
      },
      mutations: {
        // No retry. A mutation is not idempotent: retrying a failed INSERT is how
        // you get two invoices for one bill (PostgREST's row-scope SELECT over
        // RETURNING can fail after the row was written).
        retry: 0,
        networkMode: "always",
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        console.error("Query failed:", query.queryKey, error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        console.error("Mutation failed:", mutation.options.mutationKey, error);
      },
    }),
  });

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = makeQueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
    // A search value goes out exactly as it came in. The default serializer
    // JSON-encodes anything that looks like JSON, so navigate("?new=1")
    // arrived as new="1" and every reader comparing it to "1" failed - which
    // is how booking an appointment stopped working. See searchSerializer.ts.
    parseSearch,
    stringifySearch,
  });

  return router;
};
