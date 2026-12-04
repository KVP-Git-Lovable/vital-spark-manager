import { createFileRoute } from "@tanstack/react-router";
import MetaAdSets from "@/pages/pages/communications/meta/MetaAdSets";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/ad-sets")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaAdSets /></ProtectedRoute>
  ),
});
