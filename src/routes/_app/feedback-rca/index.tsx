import { createFileRoute } from "@tanstack/react-router";
import FeedbackRca from "@/pages/FeedbackRca";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/feedback-rca/")({
  component: () => (
    <ProtectedRoute moduleKey="feedback_rca"><FeedbackRca /></ProtectedRoute>
  ),
});
