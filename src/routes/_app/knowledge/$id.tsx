import { createFileRoute } from "@tanstack/react-router";
import KnowledgeArticleDetail from "@/pages/KnowledgeArticleDetail";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/knowledge/$id")({
  component: () => (
    <ProtectedRoute moduleKey="services"><KnowledgeArticleDetail /></ProtectedRoute>
  ),
});
