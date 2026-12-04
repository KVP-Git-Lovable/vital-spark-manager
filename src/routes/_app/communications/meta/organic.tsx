import { createFileRoute } from "@tanstack/react-router";
import MetaOrganicPosts from "@/pages/pages/communications/meta/MetaOrganicPosts";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/organic")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaOrganicPosts /></ProtectedRoute>
  ),
});
