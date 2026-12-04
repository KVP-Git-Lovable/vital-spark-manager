import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import StaffManagement from "@/pages/pages/StaffManagement";

export const Route = createFileRoute("/_app/staff/")({
  component: () => (
    <ProtectedRoute moduleKey="staff"><StaffManagement /></ProtectedRoute>
  ),
});
