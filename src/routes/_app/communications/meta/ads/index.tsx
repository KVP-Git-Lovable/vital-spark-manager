import { createFileRoute } from "@tanstack/react-router";
import MetaAds from "@/pages/pages/communications/meta/MetaAds";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/ads/")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaAds /></ProtectedRoute>
  ),
});
