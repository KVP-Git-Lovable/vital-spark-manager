import { createFileRoute } from "@tanstack/react-router";
import Landing from "@/pages/pages/clinic/Landing";

export const Route = createFileRoute("/clinic")({
  component: Landing,
});
