import { createFileRoute } from "@tanstack/react-router";
import ProcedureNew from "@/pages/pages/ProcedureNew";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/procedures/new")({
  component: () => (
    <ProtectedRoute moduleKey="procedures"><ProcedureNew /></ProtectedRoute>
  ),
});
