import { createFileRoute } from "@tanstack/react-router";
import MetaConnection from "@/pages/pages/communications/meta/MetaConnection";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/meta/connection")({
  component: () => (
    <ProtectedRoute moduleKey="meta_connection"><MetaConnection /></ProtectedRoute>
  ),
});
