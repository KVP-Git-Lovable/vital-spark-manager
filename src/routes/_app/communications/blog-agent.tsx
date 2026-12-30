import { createFileRoute } from "@tanstack/react-router";
import BlogAgent from "@/pages/communications/BlogAgent";
import { ProtectedRoute } from "@/components/auth/RouteGuards";

// Client only: the Blog Agent keeps an offline copy in localStorage.
export const Route = createFileRoute("/_app/communications/blog-agent")({
  ssr: false,
  component: () => (
    <ProtectedRoute moduleKey="communications"><BlogAgent /></ProtectedRoute>
  ),
});
