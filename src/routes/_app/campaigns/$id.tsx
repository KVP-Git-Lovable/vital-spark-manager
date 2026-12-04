import { createFileRoute } from "@tanstack/react-router";
import CampaignDetail from "@/pages/pages/CampaignDetail";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/campaigns/$id")({
  component: () => (
    <ProtectedRoute moduleKey="campaigns"><CampaignDetail /></ProtectedRoute>
  ),
});
