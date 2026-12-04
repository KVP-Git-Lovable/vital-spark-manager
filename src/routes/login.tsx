import { createFileRoute } from "@tanstack/react-router";
import Login from "@/pages/pages/auth/Login";

export const Route = createFileRoute("/login")({
  component: Login,
});
