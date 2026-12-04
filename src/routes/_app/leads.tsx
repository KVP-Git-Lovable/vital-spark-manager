import { createFileRoute } from "@tanstack/react-router";
import Leads from "@/pages/pages/Leads";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/leads")({
  component: () => (
    <ProtectedRoute moduleKey="leads"><Leads /></ProtectedRoute>
  ),
});
