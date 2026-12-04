import { createFileRoute } from "@tanstack/react-router";
import Portal from "@/pages/pages/portal/Portal";

export const Route = createFileRoute("/portal/dashboard/$tab")({
  component: Portal,
});
