import { createFileRoute } from "@tanstack/react-router";
import CategoryMaster from "@/pages/pages/CategoryMaster";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

export const Route = createFileRoute("/_app/category-master")({
  component: () => (
    <ProtectedRoute moduleKey="category_master"><CategoryMaster /></ProtectedRoute>
  ),
});
