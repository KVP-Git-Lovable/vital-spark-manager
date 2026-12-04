import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import SurveyNew from "@/pages/pages/SurveyNew";

export const Route = createFileRoute("/_app/surveys/new")({
  component: () => (
    <ProtectedRoute moduleKey="surveys"><SurveyNew /></ProtectedRoute>
  ),
});
