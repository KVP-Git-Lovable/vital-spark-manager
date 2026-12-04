import { createFileRoute } from "@tanstack/react-router";
import PatientDetail from "@/pages/pages/PatientDetail";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/patients/$id")({
  component: () => (
    <ProtectedRoute moduleKey="patients"><PatientDetail /></ProtectedRoute>
  ),
});
