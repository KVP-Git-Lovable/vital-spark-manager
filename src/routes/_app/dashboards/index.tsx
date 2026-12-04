import { createFileRoute } from "@tanstack/react-router";
import Dashboards from "@/pages/pages/Dashboards";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/dashboards/")({
  component: () => (
    <ProtectedRoute moduleKey="dashboards"><Dashboards /></ProtectedRoute>
  ),
});
