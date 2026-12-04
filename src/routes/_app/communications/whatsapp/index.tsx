import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppCenter from "@/pages/pages/communications/WhatsAppCenter";

export const Route = createFileRoute("/_app/communications/whatsapp/")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><WhatsAppCenter /></ProtectedRoute>
  ),
});
