import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppTemplateDetail from "@/pages/communications/WhatsAppTemplateDetail";

export const Route = createFileRoute("/_app/communications/whatsapp/template/$id")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><WhatsAppTemplateDetail /></ProtectedRoute>
  ),
});
