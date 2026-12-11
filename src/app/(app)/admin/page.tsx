import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { AdminPage } from "@/components/AdminPage";
export const metadata = { title: "Superuser · Stock Kini" };
export default async function Page() {
  const u = await getUser();
  if (u?.role !== "admin") redirect("/market");
  return (
    <Suspense>
      <AdminPage />
    </Suspense>
  );
}
