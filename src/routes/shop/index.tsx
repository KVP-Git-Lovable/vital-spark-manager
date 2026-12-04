import { createFileRoute } from "@tanstack/react-router";
import ShopHome from "@/pages/pages/shop/ShopHome";

export const Route = createFileRoute("/shop/")({
  component: ShopHome,
});
