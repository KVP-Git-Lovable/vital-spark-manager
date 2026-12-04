import { createFileRoute } from "@tanstack/react-router";
import MetaHub from "@/pages/pages/communications/meta/MetaHub";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/")({
  component: () => (
    <ProtectedRoute moduleKey="meta"><MetaHub /></ProtectedRoute>
  ),
});
