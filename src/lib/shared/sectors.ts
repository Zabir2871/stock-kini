// DSE classifies securities into these sectors (the names used on dse.com.bd/companies). Stock Kini also groups
// them into broad sectors so both an industry index and a sector index can be drawn.

export const DSE_INDUSTRIES = [
  "Bank",
  "Cement",
  "Ceramics Sector",
  "Corporate Bond",
  "Debenture",
  "Engineering",
  "Financial Institutions",
  "Food & Allied",
  "Fuel & Power",
  "Insurance",
  "IT Sector",
  "Jute",
  "Miscellaneous",
  "Mutual Funds",
  "Paper & Printing",
  "Pharmaceuticals & Chemicals",
  "Services & Real Estate",
  "Tannery Industries",
  "Telecommunication",
  "Textile",
  "Travel & Leisure",
  "Treasury Bond",
] as const;

const ALIASES: [RegExp, string][] = [
  [/^bank/i, "Bank"],
  [/cement/i, "Cement"],
  [/ceramic/i, "Ceramics Sector"],
  [/corporate\s*bond/i, "Corporate Bond"],
  [/debenture/i, "Debenture"],
  [/engineer/i, "Engineering"],
  [/financ|nbfi|leasing/i, "Financial Institutions"],
  [/food/i, "Food & Allied"],
  [/fuel|power|energy/i, "Fuel & Power"],
  [/insur/i, "Insurance"],
  [/^it\b|it sector|information tech|software/i, "IT Sector"],
  [/jute/i, "Jute"],
  [/misc/i, "Miscellaneous"],
  [/mutual|fund/i, "Mutual Funds"],
  [/paper|print/i, "Paper & Printing"],
  [/pharma|chemical/i, "Pharmaceuticals & Chemicals"],
  [/service|real\s*estate/i, "Services & Real Estate"],
  [/tanner|leather/i, "Tannery Industries"],
  [/telecom/i, "Telecommunication"],
  [/textile/i, "Textile"],
  [/travel|leisure|tourism|hotel/i, "Travel & Leisure"],
  [/treasury|g-?sec|govt\.?\s*bond/i, "Treasury Bond"],
];

/** Map any spelling DSE uses ("Telecom", "Pharma", "IT") to the official sector name. */
export function normalizeIndustry(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).replace(/\s+/g, " ").trim();
  if (!s || /^(dse|public|n\/?a|-)$/i.test(s)) return null;
  const exact = DSE_INDUSTRIES.find((x) => x.toLowerCase() === s.toLowerCase());
  if (exact) return exact;
  for (const [re, name] of ALIASES) if (re.test(s)) return name;
  return s;
}

const GROUPS: [RegExp, string][] = [
  [/^(bank|financial institutions|insurance|mutual funds)$/i, "Financial"],
  [/^(corporate bond|debenture|treasury bond)$/i, "Fixed income"],
  [/^(pharmaceuticals & chemicals|textile|engineering|cement|ceramics sector|food & allied|tannery industries|jute|paper & printing|miscellaneous)$/i, "Manufacturing"],
  [/^(fuel & power|telecommunication)$/i, "Energy & utilities"],
  [/^it sector$/i, "Technology"],
  [/^(services & real estate|travel & leisure)$/i, "Services"],
];

export function sectorOf(industry?: string | null): string {
  const ind = normalizeIndustry(industry);
  if (!ind) return "Unclassified";
  for (const [re, name] of GROUPS) if (re.test(ind)) return name;
  return "Other";
}

export function instrumentType(symbol: string, industry?: string | null): "equity" | "mutual_fund" | "bond" {
  const ind = normalizeIndustry(industry) || "";
  if (ind === "Mutual Funds" || (!ind && /MF$|1STMF/i.test(symbol))) return "mutual_fund";
  if (["Corporate Bond", "Debenture", "Treasury Bond"].includes(ind) || (!ind && /^TB\d|BOND$|SUKUK/i.test(symbol))) return "bond";
  return "equity";
}
