import { createFileRoute } from "@tanstack/react-router";
import Orders from "@/pages/pages/Orders";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/orders")({
  component: () => (
    <ProtectedRoute moduleKey="portal_orders"><Orders /></ProtectedRoute>
  ),
});
