import { createFileRoute } from "@tanstack/react-router";
import MetaCampaigns from "@/pages/pages/communications/meta/MetaCampaigns";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/campaigns")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaCampaigns /></ProtectedRoute>
  ),
});
