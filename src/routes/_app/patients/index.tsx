import { createFileRoute } from "@tanstack/react-router";
import Patients from "@/pages/pages/Patients";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/patients/")({
  component: () => (
    <ProtectedRoute moduleKey="patients"><Patients /></ProtectedRoute>
  ),
});
