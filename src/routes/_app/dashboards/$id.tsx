import { createFileRoute } from "@tanstack/react-router";
import DashboardView from "@/pages/DashboardView";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/dashboards/$id")({
  component: () => (
    <ProtectedRoute moduleKey="dashboards"><DashboardView /></ProtectedRoute>
  ),
});
