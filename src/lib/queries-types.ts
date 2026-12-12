export interface BoardRow {
  symbol: string;
  name: string | null;
  industry: string | null;
  sector: string | null;
  category: string | null;
  type: string | null;
  logo: string | null;
  website: string | null;
  indices: string[];
  ltp: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  ycp: number | null;
  change: number | null;
  changePct: number | null;
  trades: number | null;
  valueMn: number | null;
  volume: number | null;
  mcapMn: number | null;
  pe: number | null;
  board?: string | null;
}
