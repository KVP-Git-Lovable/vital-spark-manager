import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import TaxMasterForm from "@/pages/pages/TaxMasterForm";

export const Route = createFileRoute("/_app/settings/tax-master/$id")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><TaxMasterForm /></ProtectedRoute>
  ),
});
