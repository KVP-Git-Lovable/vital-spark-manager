import { createFileRoute } from "@tanstack/react-router";
import ProblemAreas from "@/pages/pages/ProblemAreas";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/problem-areas")({
  component: () => (
    <ProtectedRoute moduleKey="problem_areas"><ProblemAreas /></ProtectedRoute>
  ),
});
