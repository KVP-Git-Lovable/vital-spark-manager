import { createFileRoute } from "@tanstack/react-router";
import FeedbackRcaDetail from "@/pages/pages/FeedbackRcaDetail";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/feedback-rca/$id")({
  component: () => (
    <ProtectedRoute moduleKey="feedback_rca"><FeedbackRcaDetail /></ProtectedRoute>
  ),
});
