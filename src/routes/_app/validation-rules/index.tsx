import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import ValidationRules from "@/pages/pages/ValidationRules";

export const Route = createFileRoute("/_app/validation-rules/")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><ValidationRules /></ProtectedRoute>
  ),
});
