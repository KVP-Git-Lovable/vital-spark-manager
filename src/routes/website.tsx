import { createFileRoute } from "@tanstack/react-router";
import Website from "@/pages/Website";

export const Route = createFileRoute("/website")({
  component: Website,
});
