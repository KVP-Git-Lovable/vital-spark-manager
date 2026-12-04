import { createFileRoute } from "@tanstack/react-router";
import Index from "@/pages/pages/Index";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/")({
  component: () => (
    <ProtectedRoute moduleKey="dashboard"><Index /></ProtectedRoute>
  ),
});
