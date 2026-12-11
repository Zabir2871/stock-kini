import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { Shell } from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  let user = null;
  try {
    user = await getUser();
  } catch (e) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <h1 className="text-2xl">The database is not reachable</h1>
        <p className="mt-3 text-muted">{(e as Error).message}</p>
        <p className="mt-3 text-muted">Check DATABASE_URL in your environment variables (see DEPLOY.md), then reload.</p>
      </main>
    );
  }
  if (!user) redirect("/login");
  return <Shell user={user}>{children}</Shell>;
}
