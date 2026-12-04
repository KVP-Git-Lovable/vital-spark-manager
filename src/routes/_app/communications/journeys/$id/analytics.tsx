import { createFileRoute } from "@tanstack/react-router";
import JourneyAnalytics from "@/pages/pages/communications/JourneyAnalytics";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/journeys/$id/analytics")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><JourneyAnalytics /></ProtectedRoute>
  ),
});
