import { createFileRoute } from "@tanstack/react-router";
import ReportView from "@/pages/ReportView";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/reports/$key")({
  component: () => (
    <ProtectedRoute moduleKey="reports"><ReportView /></ProtectedRoute>
  ),
});
