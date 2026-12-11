import { Suspense } from "react";
import { CompanyPage } from "@/components/company/CompanyPage";

export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  return { title: `${decodeURIComponent(symbol).toUpperCase()} · Stock Kini` };
}

export default async function Page({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  const s = decodeURIComponent(symbol).toUpperCase();
  return (
    <Suspense>
      <CompanyPage key={s} symbol={s} />
    </Suspense>
  );
}
