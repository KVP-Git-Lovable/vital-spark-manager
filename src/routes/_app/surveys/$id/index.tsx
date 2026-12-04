import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import SurveyResponseDetail from "@/pages/pages/SurveyResponseDetail";

export const Route = createFileRoute("/_app/surveys/$id/")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><SurveyResponseDetail /></ProtectedRoute>
  ),
});
