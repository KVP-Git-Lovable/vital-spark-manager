import { createFileRoute } from "@tanstack/react-router";
import KnowledgeArticles from "@/pages/pages/KnowledgeArticles";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/knowledge/")({
  component: () => (
    <ProtectedRoute moduleKey="services"><KnowledgeArticles /></ProtectedRoute>
  ),
});
