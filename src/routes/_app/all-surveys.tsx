import { createFileRoute } from "@tanstack/react-router";
import AllSurveys from "@/pages/pages/AllSurveys";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/all-surveys")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><AllSurveys /></ProtectedRoute>
  ),
});
