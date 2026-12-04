import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import StaffDetail from "@/pages/pages/StaffDetail";

export const Route = createFileRoute("/_app/staff/$id")({
  component: () => (
    <ProtectedRoute moduleKey="staff"><StaffDetail /></ProtectedRoute>
  ),
});
