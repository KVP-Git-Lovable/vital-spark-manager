import { createFileRoute } from "@tanstack/react-router";
import CommunicationsCalendar from "@/pages/pages/communications/CommunicationsCalendar";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/communications/calendar")({
  component: () => (
    <ProtectedRoute moduleKey="communications"><CommunicationsCalendar /></ProtectedRoute>
  ),
});
