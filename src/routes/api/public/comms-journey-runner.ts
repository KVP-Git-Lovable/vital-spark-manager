import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/comms-journey-runner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        // VITE_ variables are inlined by Vite at BUILD time; they are not put
        // into the deployed server's runtime environment. Reading this one from
        // process.env returned undefined on every single cron pass, so this
        // route answered 500 and comms-process-journeys was never called - the
        // journey sender was silently dead from the day this file was added
        // until someone noticed that scheduled retries were not going out.
        //
        // import.meta.env is the form src/integrations/supabase/client.ts has
        // always used. The process.env names stay as fallbacks in case the host
        // ever provides it at runtime instead.
        const supabaseUrl =
          import.meta.env.VITE_SUPABASE_URL ??
          process.env["VITE_SUPABASE_URL"] ??
          process.env["SUPABASE_URL"];
        if (!supabaseUrl)
          return Response.json(
            { error: "Journey sender is not configured" },
            { status: 500 },
          );

        try {
          const response = await fetch(
            `${supabaseUrl}/functions/v1/comms-process-journeys`,
            {
              method: "POST",
              headers: {
                Authorization: request.headers.get("authorization") ?? "",
                "Content-Type": "application/json",
              },
              body: "{}",
            },
          );
          const body = await response.text();
          return new Response(body, {
            status: response.status,
            headers: {
              "Content-Type":
                response.headers.get("content-type") ?? "application/json",
              "Cache-Control": "no-store",
            },
          });
        } catch (error) {
          console.error(
            "Journey recovery callback could not reach the sender",
            error instanceof Error ? error.message : error,
          );
          return Response.json(
            { error: "Journey sender could not be reached" },
            { status: 502 },
          );
        }
      },
    },
  },
});
