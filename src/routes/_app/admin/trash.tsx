import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import TrashAdmin from "@/pages/pages/TrashAdmin";

export const Route = createFileRoute("/_app/admin/trash")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><TrashAdmin /></ProtectedRoute>
  ),
});
