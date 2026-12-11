import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const u = await getUser().catch(() => null);
  redirect(u ? "/market" : "/login");
}
