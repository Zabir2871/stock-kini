import { route, body } from "@/lib/api";
import { requireAdmin, requireUser } from "@/lib/auth";
import { q, audit } from "@/lib/db";
import { getRules, forgetRules } from "@/lib/market";
import { mergeRules, DEFAULT_RULES } from "@/lib/shared/rules";

export const GET = route(async () => {
  await requireUser();
  return { rules: await getRules(true), defaults: DEFAULT_RULES };
});

export const PUT = route(async (req) => {
  const me = await requireAdmin();
  const incoming = await body(req);
  const rules = mergeRules(incoming);
  await q(`INSERT INTO settings (key, value, updated_at) VALUES ('rules', $1, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(rules)]);
  forgetRules();
  await audit(me.id, "rules.update", null, rules);
  return { rules };
});
