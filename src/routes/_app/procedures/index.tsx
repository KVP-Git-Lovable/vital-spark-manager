import { createFileRoute } from "@tanstack/react-router";
import Procedures from "@/pages/pages/Procedures";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/procedures/")({
  component: () => (
    <ProtectedRoute moduleKey="procedures"><Procedures /></ProtectedRoute>
  ),
});
