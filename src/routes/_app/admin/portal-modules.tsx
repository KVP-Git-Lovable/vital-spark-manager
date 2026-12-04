import { createFileRoute } from "@tanstack/react-router";
import PortalModules from "@/pages/pages/admin/PortalModules";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/portal-modules")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><PortalModules /></ProtectedRoute>
  ),
});
