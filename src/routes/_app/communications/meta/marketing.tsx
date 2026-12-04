import { createFileRoute } from "@tanstack/react-router";
import MetaMarketing from "@/pages/pages/communications/meta/MetaMarketing";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/marketing")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaMarketing /></ProtectedRoute>
  ),
});
