import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

export const Route = createFileRoute("/api/public/comms-journey-runner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;

        const supabaseUrl = process.env["VITE_SUPABASE_URL"];
        if (!supabaseUrl) return Response.json({ error: "Journey sender is not configured" }, { status: 500 });

        try {
          const response = await fetch(`${supabaseUrl}/functions/v1/comms-process-journeys`, {
            method: "POST",
            headers: {
              Authorization: request.headers.get("authorization") ?? "",
              "Content-Type": "application/json",
            },
            body: "{}",
          });
          const body = await response.text();
          return new Response(body, {
            status: response.status,
            headers: {
              "Content-Type": response.headers.get("content-type") ?? "application/json",
              "Cache-Control": "no-store",
            },
          });
        } catch (error) {
          console.error("Journey recovery callback could not reach the sender", error instanceof Error ? error.message : error);
          return Response.json({ error: "Journey sender could not be reached" }, { status: 502 });
        }
      },
    },
  },
});
