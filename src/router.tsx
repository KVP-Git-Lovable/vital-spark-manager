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
    /**
     * Start fetching a module the moment somebody aims at it.
     *
     * Each module is its own chunk - billing is 116 KB, appointments 128 KB,
     * and they pull further chunks of their own for charts or PDF. With
     * preloading off, none of that is asked for until the click, so every
     * first visit to a module in a session is a download the clinic waits
     * through while the screen still shows the module they left. That is the
     * "it doesn't change to that module quickly" they reported.
     *
     * "intent" starts the fetch on hover or keyboard focus, so by the time
     * the click lands the chunk is usually already there. It costs nothing
     * when the guess is wrong: the chunk is cached for the rest of the
     * session, and there are no route loaders here, so this fetches code and
     * never data.
     */
    defaultPreload: "intent",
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
