import { createFileRoute } from "@tanstack/react-router";
import AdPerformance from "@/pages/pages/communications/meta/AdPerformance";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/ads/$id/performance")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><AdPerformance /></ProtectedRoute>
  ),
});
