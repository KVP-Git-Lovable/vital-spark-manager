import { createFileRoute } from "@tanstack/react-router";
import Pharma from "@/pages/pages/Pharma";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/pharma")({
  component: () => (
    <ProtectedRoute moduleKey="pharmacy"><Pharma /></ProtectedRoute>
  ),
});
