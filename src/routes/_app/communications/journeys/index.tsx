import { createFileRoute } from "@tanstack/react-router";
import JourneyBuilder from "@/pages/pages/communications/JourneyBuilder";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/journeys/")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><JourneyBuilder /></ProtectedRoute>
  ),
});
