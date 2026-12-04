import { createFileRoute } from "@tanstack/react-router";
import CurrencyBilling from "@/pages/pages/admin/CurrencyBilling";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/currency")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><CurrencyBilling /></ProtectedRoute>
  ),
});
