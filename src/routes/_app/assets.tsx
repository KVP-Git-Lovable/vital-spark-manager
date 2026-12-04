import { createFileRoute } from "@tanstack/react-router";
import Assets from "@/pages/Assets";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/assets")({
  component: () => (
    <ProtectedRoute moduleKey="assets"><Assets /></ProtectedRoute>
  ),
});
