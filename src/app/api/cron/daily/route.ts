import { NextResponse } from "next/server";
import { dailyJob } from "@/lib/market";
import { processOpenOrders } from "@/lib/trading";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Called by Vercel Cron (see vercel.json) after the DSE session closes. Locally you can open it in a browser
// with ?secret=<CRON_SECRET>.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  const qs = new URL(req.url).searchParams.get("secret");
  if (secret && auth !== `Bearer ${secret}` && qs !== secret) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const out = await dailyJob();
    const orders = await processOpenOrders();
    return NextResponse.json({ ok: true, ...out, orders });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
