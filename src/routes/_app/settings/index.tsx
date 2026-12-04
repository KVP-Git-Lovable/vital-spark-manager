import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import Settings from "@/pages/Settings";

export const Route = createFileRoute("/_app/settings/")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><Settings /></ProtectedRoute>
  ),
});
