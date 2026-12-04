import { createFileRoute } from "@tanstack/react-router";
import ShopProduct from "@/pages/shop/ShopProduct";

export const Route = createFileRoute("/shop/product/$id")({
  component: ShopProduct,
});
