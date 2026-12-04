import { createFileRoute } from "@tanstack/react-router";
import PatientArticlePage from "@/pages/pages/PatientArticlePage";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/knowledge/$id/patient")({
  component: () => (
    <ProtectedRoute moduleKey="services"><PatientArticlePage /></ProtectedRoute>
  ),
});
