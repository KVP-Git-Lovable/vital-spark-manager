import { createFileRoute } from "@tanstack/react-router";
import ShopCheckout from "@/pages/pages/shop/ShopCheckout";

export const Route = createFileRoute("/shop/checkout")({
  component: ShopCheckout,
});
