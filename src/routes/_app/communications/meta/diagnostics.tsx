import { createFileRoute } from "@tanstack/react-router";
import MetaDiagnostics from "@/pages/pages/communications/meta/MetaDiagnostics";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/diagnostics")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaDiagnostics /></ProtectedRoute>
  ),
});
