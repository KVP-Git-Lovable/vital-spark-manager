import { createFileRoute } from "@tanstack/react-router";
import ShopCart from "@/pages/shop/ShopCart";

export const Route = createFileRoute("/shop/cart")({
  component: ShopCart,
});
