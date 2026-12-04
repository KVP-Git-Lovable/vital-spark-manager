import { createFileRoute } from "@tanstack/react-router";
import Appointments from "@/pages/pages/Appointments";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/appointments/")({
  component: () => (
    <ProtectedRoute moduleKey="appointments"><Appointments /></ProtectedRoute>
  ),
});
