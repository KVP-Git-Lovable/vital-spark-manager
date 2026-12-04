import { createFileRoute } from "@tanstack/react-router";
import NotFound from "@/pages/pages/NotFound";

export const Route = createFileRoute("/_app/$")({
  component: NotFound,
});
