import { createFileRoute } from "@tanstack/react-router";
import KnowledgeCategories from "@/pages/pages/admin/KnowledgeCategories";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/admin/knowledge-categories")({
  component: () => (
    <ProtectedRoute moduleKey="settings"><KnowledgeCategories /></ProtectedRoute>
  ),
});
