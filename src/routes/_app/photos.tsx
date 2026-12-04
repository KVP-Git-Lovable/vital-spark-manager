import { createFileRoute } from "@tanstack/react-router";
import Photos from "@/pages/pages/Photos";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/photos")({
  component: () => (
    <ProtectedRoute moduleKey="photos"><Photos /></ProtectedRoute>
  ),
});
