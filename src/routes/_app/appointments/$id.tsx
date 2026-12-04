import { createFileRoute } from "@tanstack/react-router";
import AppointmentDetail from "@/pages/pages/AppointmentDetail";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/appointments/$id")({
  component: () => (
    <ProtectedRoute moduleKey="appointments"><AppointmentDetail /></ProtectedRoute>
  ),
});
