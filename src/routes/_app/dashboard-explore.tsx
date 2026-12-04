import { createFileRoute } from "@tanstack/react-router";
import DashboardExplore from "@/pages/pages/DashboardExplore";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/dashboard-explore")({
  component: () => (
    <ProtectedRoute moduleKey="dashboard"><DashboardExplore /></ProtectedRoute>
  ),
});
