import { createFileRoute } from "@tanstack/react-router";
import JourneyCanvas from "@/pages/pages/communications/JourneyCanvas";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/journeys/$id/")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><JourneyCanvas /></ProtectedRoute>
  ),
});
