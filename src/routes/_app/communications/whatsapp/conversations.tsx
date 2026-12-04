import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppConversations from "@/pages/pages/communications/WhatsAppConversations";

export const Route = createFileRoute("/_app/communications/whatsapp/conversations")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><WhatsAppConversations /></ProtectedRoute>
  ),
});
