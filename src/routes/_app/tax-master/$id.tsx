import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import TaxMasterDetail from "@/pages/pages/TaxMasterDetail";

export const Route = createFileRoute("/_app/tax-master/$id")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><TaxMasterDetail /></ProtectedRoute>
  ),
});
