import { createFileRoute } from "@tanstack/react-router";
import Admin from "@/pages/pages/Admin";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><Admin /></ProtectedRoute>
  ),
});
