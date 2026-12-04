import { createFileRoute } from "@tanstack/react-router";
import Billing from "@/pages/pages/Billing";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/billing")({
  component: () => (
    <ProtectedRoute moduleKey="billing"><Billing /></ProtectedRoute>
  ),
});
