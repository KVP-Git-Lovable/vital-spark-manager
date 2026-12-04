import { createFileRoute } from "@tanstack/react-router";
import FeedbackSettings from "@/pages/pages/admin/FeedbackSettings";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/feedback")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><FeedbackSettings /></ProtectedRoute>
  ),
});
