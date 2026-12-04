import { createFileRoute } from "@tanstack/react-router";
import { AdminRoute } from "@/components/auth/RouteGuards";
import UserManagement from "@/pages/pages/UserManagement";

export const Route = createFileRoute("/_app/user-management")({
  component: () => (
    <AdminRoute><UserManagement /></AdminRoute>
  ),
});
