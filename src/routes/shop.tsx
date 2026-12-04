import { createFileRoute } from "@tanstack/react-router";
import { ShopLayout } from "@/components/shop/ShopLayout";

// Public Shop — own layout; ShopLayout renders the child page in its <Outlet />.
export const Route = createFileRoute("/shop")({
  component: ShopLayout,
});
