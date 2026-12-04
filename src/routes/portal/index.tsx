import { createFileRoute } from "@tanstack/react-router";
import PortalLanding from "@/pages/pages/portal/PortalLanding";

export const Route = createFileRoute("/portal/")({
  component: PortalLanding,
});
