import { createFileRoute } from "@tanstack/react-router";
import DashboardView from "@/pages/pages/DashboardView";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/dashboards/$id")({
  component: () => (
    <ProtectedRoute moduleKey="dashboards"><DashboardView /></ProtectedRoute>
  ),
});
