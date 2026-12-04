import { createFileRoute } from "@tanstack/react-router";
import Expenses from "@/pages/pages/Expenses";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/expenses")({
  component: () => (
    <ProtectedRoute moduleKey="expenses"><Expenses /></ProtectedRoute>
  ),
});
