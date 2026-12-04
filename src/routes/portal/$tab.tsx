import { createFileRoute } from "@tanstack/react-router";
import Portal from "@/pages/portal/Portal";

export const Route = createFileRoute("/portal/$tab")({
  component: Portal,
});
