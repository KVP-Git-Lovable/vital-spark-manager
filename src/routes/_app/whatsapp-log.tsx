import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import WhatsAppLog from "@/pages/pages/WhatsAppLog";

export const Route = createFileRoute("/_app/whatsapp-log")({
  component: () => (
    <ProtectedRoute moduleKey="campaigns"><WhatsAppLog /></ProtectedRoute>
  ),
});
