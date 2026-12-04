import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import SurveyTemplateDetail from "@/pages/pages/SurveyTemplateDetail";

export const Route = createFileRoute("/_app/survey-templates/$id")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><SurveyTemplateDetail /></ProtectedRoute>
  ),
});
