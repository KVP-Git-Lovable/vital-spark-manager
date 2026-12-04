import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppConfig from "@/pages/pages/communications/WhatsAppConfig";

export const Route = createFileRoute("/_app/communications/whatsapp/config")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><WhatsAppConfig /></ProtectedRoute>
  ),
});
