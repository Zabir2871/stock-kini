import { route } from "@/lib/api";
import { targetUser } from "@/lib/auth";
import { computePortfolio } from "@/lib/portfolio";

export const maxDuration = 30;
export const GET = route(async (req) => {
  const { userId } = await targetUser(req);
  return computePortfolio(userId);
});
