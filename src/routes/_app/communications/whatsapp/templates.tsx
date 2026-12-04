import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppTemplates from "@/pages/pages/communications/WhatsAppTemplates";

export const Route = createFileRoute("/_app/communications/whatsapp/templates")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><WhatsAppTemplates /></ProtectedRoute>
  ),
});
