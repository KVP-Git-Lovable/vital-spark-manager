import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import ReportConfigurator from "@/pages/pages/ReportConfigurator";

export const Route = createFileRoute("/_app/report-builder")({
  component: () => (
    <ProtectedRoute moduleKey="report_builder"><ReportConfigurator /></ProtectedRoute>
  ),
});
