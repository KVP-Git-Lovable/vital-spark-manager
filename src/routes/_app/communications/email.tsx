import { createFileRoute } from "@tanstack/react-router";
import EmailCenter from "@/pages/pages/communications/EmailCenter";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/email")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><EmailCenter /></ProtectedRoute>
  ),
});
