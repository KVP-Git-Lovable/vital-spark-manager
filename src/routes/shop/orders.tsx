import { createFileRoute } from "@tanstack/react-router";
import ShopOrders from "@/pages/shop/ShopOrders";

export const Route = createFileRoute("/shop/orders")({
  component: ShopOrders,
});
