import { createFileRoute } from "@tanstack/react-router";
import Reports from "@/pages/Reports";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/reports/")({
  component: () => (
    <ProtectedRoute moduleKey="reports"><Reports /></ProtectedRoute>
  ),
});
