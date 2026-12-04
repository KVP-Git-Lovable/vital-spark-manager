import { createFileRoute } from "@tanstack/react-router";
import CustomFields from "@/pages/pages/CustomFields";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/custom-fields")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><CustomFields /></ProtectedRoute>
  ),
});
