import { createFileRoute } from "@tanstack/react-router";
import Campaigns from "@/pages/pages/Campaigns";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/campaigns/")({
  component: () => (
    <ProtectedRoute moduleKey="campaigns"><Campaigns /></ProtectedRoute>
  ),
});
