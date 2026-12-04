import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import ValidationRuleBuilder from "@/pages/pages/ValidationRuleBuilder";

export const Route = createFileRoute("/_app/validation-rules/$id")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><ValidationRuleBuilder /></ProtectedRoute>
  ),
});
