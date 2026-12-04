import { createFileRoute } from "@tanstack/react-router";
import { ProtectedRoute } from "@/components/auth/RouteGuards";
import UnitMaster from "@/pages/pages/UnitMaster";

export const Route = createFileRoute("/_app/unit-master")({
  component: () => (
    <ProtectedRoute moduleKey="unit_master"><UnitMaster /></ProtectedRoute>
  ),
});
