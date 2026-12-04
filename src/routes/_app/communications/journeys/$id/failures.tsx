import { createFileRoute } from "@tanstack/react-router";
import JourneyFailures from "@/pages/pages/communications/JourneyFailures";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/journeys/$id/failures")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><JourneyFailures /></ProtectedRoute>
  ),
});
