import { createFileRoute } from "@tanstack/react-router";
import OAuthConsent from "@/pages/auth/OAuthConsent";

export const Route = createFileRoute("/.lovable/oauth/consent")({
  component: OAuthConsent,
});
