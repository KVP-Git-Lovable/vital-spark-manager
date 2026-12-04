import { createFileRoute } from "@tanstack/react-router";
import Attendance from "@/pages/pages/Attendance";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/attendance")({
  component: () => (
    <ProtectedRoute moduleKey="attendance"><Attendance /></ProtectedRoute>
  ),
});
