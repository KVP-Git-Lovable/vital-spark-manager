import { createFileRoute } from "@tanstack/react-router";
import LeaveManagement from "@/pages/pages/LeaveManagement";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/leave")({
  component: () => (
    <ProtectedRoute moduleKey="leave"><LeaveManagement /></ProtectedRoute>
  ),
});
