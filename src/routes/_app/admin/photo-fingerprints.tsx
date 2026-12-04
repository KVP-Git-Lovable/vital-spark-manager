import { createFileRoute } from "@tanstack/react-router";
import PhotoFingerprints from "@/pages/pages/admin/PhotoFingerprints";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/photo-fingerprints")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><PhotoFingerprints /></ProtectedRoute>
  ),
});
