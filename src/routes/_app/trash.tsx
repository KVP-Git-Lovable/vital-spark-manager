import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import TrashPage from "@/pages/pages/Trash";

export const Route = createFileRoute("/_app/trash")({
  component: () => (
    <ProtectedRoute moduleKey="trash"><TrashPage /></ProtectedRoute>
  ),
});
