import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import Vendors from "@/pages/Vendors";

export const Route = createFileRoute("/_app/vendors")({
  component: () => (
    <ProtectedRoute moduleKey="vendors"><Vendors /></ProtectedRoute>
  ),
});
