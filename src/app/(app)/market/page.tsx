import { Suspense } from "react";
import { MarketPage } from "@/components/market/MarketPage";
export const metadata = { title: "Market · Stock Kini" };
export default function Page() {
  return (
    <Suspense>
      <MarketPage />
    </Suspense>
  );
}
