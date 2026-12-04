import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import Services from "@/pages/pages/Services";

export const Route = createFileRoute("/_app/services")({
  component: () => (
    <ProtectedRoute moduleKey="services"><Services /></ProtectedRoute>
  ),
});
