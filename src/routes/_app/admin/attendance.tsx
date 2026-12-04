import { createFileRoute } from "@tanstack/react-router";
import AttendanceAdmin from "@/pages/pages/admin/AttendanceAdmin";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/attendance")({
  component: () => (
    <ProtectedRoute moduleKey="attendance_admin"><AttendanceAdmin /></ProtectedRoute>
  ),
});
