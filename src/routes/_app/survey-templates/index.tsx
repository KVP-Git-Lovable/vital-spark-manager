import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import SurveyTemplates from "@/pages/pages/SurveyTemplates";

export const Route = createFileRoute("/_app/survey-templates/")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><SurveyTemplates /></ProtectedRoute>
  ),
});
