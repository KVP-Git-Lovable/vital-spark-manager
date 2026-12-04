import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import TaxMaster from "@/pages/TaxMaster";

export const Route = createFileRoute("/_app/tax-master/")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><TaxMaster /></ProtectedRoute>
  ),
});
