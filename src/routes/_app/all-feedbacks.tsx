import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import ReportView from "@/pages/pages/ReportView";
import { ALL_FEEDBACKS_KEY } from "@/lib/reportsCatalog";

export const Route = createFileRoute("/_app/all-feedbacks")({
  component: () => (
    <ProtectedRoute moduleKey="feedback_rca"><ReportView reportKey={ALL_FEEDBACKS_KEY} /></ProtectedRoute>
  ),
});
