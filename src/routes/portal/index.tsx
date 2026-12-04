import { createFileRoute } from "@tanstack/react-router";
import PortalLanding from "@/pages/portal/PortalLanding";

export const Route = createFileRoute("/portal/")({
  component: PortalLanding,
});
