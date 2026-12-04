import { createFileRoute } from "@tanstack/react-router";
import Landing from "@/pages/clinic/Landing";

export const Route = createFileRoute("/clinic")({
  component: Landing,
});
