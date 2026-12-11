// DSE classifies companies by industry ("Bank", "Pharmaceuticals & Chemicals"...). Stock Kini groups those
// industries into broad sectors so both a sector index and an industry index can be drawn.

const GROUPS: [RegExp, string][] = [
  [/bank|financial inst|nbfi|leasing|insurance|mutual|fund/i, "Financial"],
  [/bond|debenture|sukuk|g-?sec|treasury/i, "Fixed income"],
  [/pharma|chemical|textile|engineering|cement|ceramic|food|tannery|leather|jute|paper|printing|steel|miscellan/i, "Manufacturing"],
  [/fuel|power|energy|gas|telecom/i, "Energy & utilities"],
  [/\bit\b|information|software|technology/i, "Technology"],
  [/service|real estate|travel|leisure|hotel|hospital/i, "Services"],
];

export function sectorOf(industry?: string | null): string {
  if (!industry) return "Unclassified";
  for (const [re, name] of GROUPS) if (re.test(industry)) return name;
  return "Other";
}

export function instrumentType(symbol: string, industry?: string | null): "equity" | "mutual_fund" | "bond" {
  const ind = industry || "";
  if (/mutual|fund/i.test(ind) || /MF$|1STMF|GROWTH|UNIT/i.test(symbol)) return "mutual_fund";
  if (/bond|debenture|sukuk|g-?sec|treasury/i.test(ind) || /^TB\d|BOND|SUKUK|^PBLPBOND/i.test(symbol)) return "bond";
  return "equity";
}
