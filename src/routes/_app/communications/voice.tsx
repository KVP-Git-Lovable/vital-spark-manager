import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import VoiceCenter from "@/pages/pages/communications/VoiceCenter";

export const Route = createFileRoute("/_app/communications/voice")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><VoiceCenter /></ProtectedRoute>
  ),
});
