import { createFileRoute } from "@tanstack/react-router";
import DuplicateManagement from "@/pages/pages/DuplicateManagement";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/duplicate-management")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><DuplicateManagement /></ProtectedRoute>
  ),
});
