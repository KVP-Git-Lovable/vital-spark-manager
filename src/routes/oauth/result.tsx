import { createFileRoute } from "@tanstack/react-router";
import OAuthResult from "@/pages/auth/OAuthResult";

export const Route = createFileRoute("/oauth/result")({
  component: OAuthResult,
});
