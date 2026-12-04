import { createFileRoute } from "@tanstack/react-router";
import HistoryTracking from "@/pages/pages/admin/HistoryTracking";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/history-tracking")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><HistoryTracking /></ProtectedRoute>
  ),
});
