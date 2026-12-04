import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import SurveyResponseEdit from "@/pages/pages/SurveyResponseEdit";

export const Route = createFileRoute("/_app/surveys/$id/edit")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><SurveyResponseEdit /></ProtectedRoute>
  ),
});
