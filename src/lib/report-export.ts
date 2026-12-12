"use client";
// Builds the end-of-semester report in PDF, Excel, Word, CSV and JSON, entirely in the browser.
import { downloadBlob } from "./client";
import { n2, n0, pct, date as fdate } from "./shared/format";

export interface ReportData {
  generatedAt: string;
  user: { username: string; display_name: string; student_id: string | null; course: string | null };
  portfolio: any;
  ledger: any[];
  orders: any[];
  notes: any[];
  forecasts: any[];
  rules: { commissionPct: number; settlementDays: Record<string, number>; circuitTiers: { upTo: number | null; pct: number }[]; riskFreePct: number };
}

export interface ReportChart {
  title: string;
  png: string;
  /** natural pixel size of the image, used to keep the chart's shape in the files */
  w: number;
  h: number;
  note?: string;
}

export interface ReportImages {
  equity?: string | null;
  vsDsex?: string | null;
  allocation?: string | null;
  /** Charts chosen on the Reports page, in the chosen order. When given, they replace the three fixed images. */
  charts?: ReportChart[];
  /** Which text sections to include (missing key = included). */
  sections?: Record<string, boolean>;
  /** Report title chosen by the student. */
  title?: string;
}

/** Charts to place: the chosen list, or the three classic ones. */
function chartsOf(img: ReportImages): ReportChart[] {
  if (img.charts) return img.charts;
  const out: ReportChart[] = [];
  if (img.equity) out.push({ title: "Value of the account over time", png: img.equity, w: 1000, h: 420 });
  if (img.vsDsex) out.push({ title: "Return compared with DSEX", png: img.vsDsex, w: 1000, h: 380 });
  if (img.allocation) out.push({ title: "Allocation at the end", png: img.allocation, w: 1000, h: 380 });
  return out;
}
const want = (img: ReportImages, k: string) => img.sections?.[k] !== false;
const titleOf = (img: ReportImages) => (img.title || "").trim() || "Stock Kini - Portfolio report";

// PDF fonts do not contain the Taka sign; "Tk" is used in files, "৳" on screen.
const tkf = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? "-" : `${v < 0 ? "-" : ""}Tk ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(v))}`);
const KIND: Record<string, string> = { buy: "Buy", sell: "Sell", deposit: "Money added", withdraw: "Money removed", dividend: "Cash dividend", bonus: "Bonus shares", fee: "Fee" };

export function period(d: ReportData) {
  const first = d.ledger[0]?.trade_date;
  return `${fdate(first)} to ${fdate(d.generatedAt.slice(0, 10))}`;
}

export function summaryRows(d: ReportData): [string, string][] {
  const p = d.portfolio,
    m = p.metrics;
  const start = d.ledger.find((e) => e.kind === "deposit");
  return [
    ["Starting balance", tkf(start?.cash)],
    ["Net money added or removed later", tkf(p.contributions - (start?.cash || 0))],
    ["Value at end (cash + shares)", tkf(p.equity)],
    ["Cash at end", tkf(p.cash)],
    ["Shares at market value", tkf(p.invested)],
    ["Total profit / loss", `${tkf(p.profit)} (${pct(p.returnPct)})`],
    ["Realised profit (sold shares)", tkf(p.realized)],
    ["Unrealised profit (shares held)", tkf(p.unrealized)],
    ["Dividends received", tkf(p.dividends)],
    ["Brokerage commission paid", tkf(p.feesPaid)],
    ["Time-weighted return", pct(m.twrPct)],
    ["DSEX over the same period", pct(m.dsexPct)],
    ["Return above DSEX", pct(m.alphaPct)],
    ["Annual volatility", pct(m.volatilityPct, 1, false)],
    ["Sharpe ratio", m.sharpe == null ? "-" : n2(m.sharpe)],
    ["Beta vs DSEX", m.beta == null ? "-" : n2(m.beta)],
    ["Largest drawdown", pct(m.maxDrawdownPct, 1)],
    ["Trades made", String(d.ledger.filter((e) => e.kind === "buy" || e.kind === "sell").length)],
    ["Winning closed trades", p.closed.length ? `${p.closed.filter((c: any) => c.pnl > 0).length} of ${p.closed.length}` : "-"],
  ];
}

function contextText(c: any) {
  if (!c) return "";
  const parts: string[] = [];
  if (c.sma20) parts.push(`SMA20 ${n2(c.sma20)}`);
  if (c.sma50) parts.push(`SMA50 ${n2(c.sma50)}`);
  if (c.rsi14) parts.push(`RSI ${n2(c.rsi14)}`);
  if (c.pe) parts.push(`P/E ${n2(c.pe)}`);
  if (c.high52w && c.low52w) parts.push(`52w ${n2(c.low52w)}-${n2(c.high52w)}`);
  if (c.forecastModel) parts.push(`Forecast ${c.forecastModel}: ${n2(c.forecastEnd)} in ${c.forecastHorizon} sessions`);
  return parts.join("; ");
}

export function txRows(d: ReportData) {
  return d.ledger.map((e) => ({
    date: e.trade_date,
    type: KIND[e.kind] || e.kind,
    how: e.order_type === "historical" ? "Past close" : e.order_type === "limit" ? "Limit" : e.order_type === "market" ? "Market" : "",
    symbol: e.symbol || "",
    qty: e.quantity ?? null,
    price: e.price ?? null,
    fees: e.fees || 0,
    cash: e.cash,
    reasoning: (e.rationale || e.note || "") + (e.context?.editedAt ? " (edited later)" : ""),
    tags: (e.tags || []).join(", "),
    context: contextText(e.context),
  }));
}

const fileBase = (d: ReportData) => `Stock-Kini-report-${(d.user.username || "user").replace(/[^a-z0-9_-]/gi, "")}-${d.generatedAt.slice(0, 10)}`;

/* ---------------- PDF ---------------- */
export async function exportPdf(d: ReportData, img: ReportImages) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const rail: [number, number, number] = [23, 50, 77];
  const accent: [number, number, number] = [233, 162, 59];

  doc.setFillColor(...rail);
  doc.rect(0, 0, W, 110, "F");
  doc.setFillColor(...accent);
  doc.rect(0, 110, W, 4, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text(titleOf(img).replace(/\u2212/g, "-").replace(/৳/g, "Tk ").slice(0, 60), 40, 52);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`${d.user.display_name}${d.user.student_id ? ` (${d.user.student_id})` : ""}${d.user.course ? ` - ${d.user.course}` : ""}`, 40, 74);
  doc.text(`Period: ${period(d)}  |  Dhaka Stock Exchange, real prices, practice money`, 40, 92);

  doc.setTextColor(24, 33, 43);
  let y = 140;
  const h2 = (t: string) => {
    if (y > 740) {
      doc.addPage();
      y = 50;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(t, 40, y);
    y += 8;
  };
  // The built-in PDF font has no "−" (U+2212) or "৳", so swap them for plain characters.
  const clean = (v: string | number) => String(v).replace(/\u2212/g, "-").replace(/৳/g, "Tk ");
  const table = (head: string[], body: (string | number)[][], opts: any = {}) => {
    autoTable(doc, {
      startY: y + 4,
      head: [head],
      body: body.map((r) => r.map(clean)),
      theme: "grid",
      styles: { fontSize: 8.5, cellPadding: 4, lineColor: [216, 223, 220], textColor: [24, 33, 43] },
      headStyles: { fillColor: rail, textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [246, 248, 247] },
      margin: { left: 40, right: 40 },
      ...opts,
    });
    y = (doc as any).lastAutoTable.finalY + 24;
  };
  const image = (data: string | null | undefined, h = 200) => {
    if (!data) return;
    if (y + h > 800) {
      doc.addPage();
      y = 50;
    }
    doc.addImage(data, "PNG", 40, y, W - 80, h, undefined, "FAST");
    y += h + 20;
  };

  if (want(img, "summary")) {
    h2("Summary");
    table(["Measure", "Value"], summaryRows(d), { columnStyles: { 1: { halign: "right" } } });
  }
  for (const c of chartsOf(img)) {
    const h = Math.min(330, ((W - 80) * c.h) / c.w);
    if (y + h + 20 > 800) {
      doc.addPage();
      y = 50;
    }
    h2(clean(c.title));
    image(c.png, h);
  }
  if (want(img, "holdings")) {
    h2("Holdings at the end");
    table(
      ["Company", "Shares", "Avg cost", "Price", "Value", "Profit/loss", "Weight"],
      d.portfolio.holdings.filter((h: any) => h.qty > 0).map((h: any) => [`${h.symbol}${h.name ? `\n${h.name}` : ""}`, n0(h.qty), n2(h.avgCost), n2(h.price), tkf(h.value, 0), `${tkf(h.unrealized, 0)} (${pct(h.unrealizedPct)})`, `${h.weight.toFixed(1)}%`]),
      { columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } } }
    );
  }

  if (want(img, "transactions")) {
  doc.addPage();
  y = 50;
  h2("Every transaction and the reasoning behind it");
  table(
    ["Date", "Type", "Company", "Shares", "Price", "Cash effect", "Reasoning and market context"],
    txRows(d).map((r) => [fdate(r.date), `${r.type}${r.how ? `\n${r.how}` : ""}`, r.symbol, r.qty == null ? "" : n0(r.qty), r.price == null ? "" : n2(r.price), tkf(r.cash), [r.reasoning, r.tags && `Tags: ${r.tags}`, r.context && `At the time: ${r.context}`].filter(Boolean).join("\n")]),
    { columnStyles: { 0: { cellWidth: 50 }, 1: { cellWidth: 50 }, 2: { cellWidth: 64 }, 3: { halign: "right", cellWidth: 40 }, 4: { halign: "right", cellWidth: 42 }, 5: { halign: "right", cellWidth: 66 }, 6: { cellWidth: "auto" } } }
  );
  }
  if (want(img, "closed") && d.portfolio.closed.length) {
    h2("Closed trades (average cost method)");
    table(["Date", "Company", "Shares", "Avg cost", "Sold at", "Profit/loss"], d.portfolio.closed.map((c: any) => [fdate(c.date), c.symbol, n0(c.qty), n2(c.avgCost), n2(c.price), `${tkf(c.pnl, 0)} (${pct(c.pnlPct)})`]));
  }
  if (want(img, "notes") && d.notes.length) {
    h2("Research notes");
    table(["Date", "Company", "Note"], d.notes.map((n) => [fdate(n.updated_at), n.symbol || "", `${n.title}\n${n.body || ""}`]), { columnStyles: { 2: { cellWidth: 330 } } });
  }
  if (want(img, "forecasts") && d.forecasts.length) {
    h2("Saved forecasts");
    table(["Made on", "Company", "Model", "Horizon", "Backtest error"], d.forecasts.map((f) => [fdate(f.base_date), f.symbol, f.model, `${f.horizon} sessions`, f.backtest?.mape ? `${f.backtest.mape.toFixed(2)}%` : "-"]));
  }
  if (want(img, "rules")) {
  h2("Trading rules applied");
  table(
    ["Rule", "Setting"],
    [
      ["Brokerage commission", `${d.rules.commissionPct}% per side`],
      ["Settlement (sellable after)", Object.entries(d.rules.settlementDays).filter(([k]) => k !== "default").map(([k, v]) => `${k}: T+${v}`).join(", ")],
      ["Circuit breaker", d.rules.circuitTiers.map((t) => `${t.upTo == null ? "above" : `up to Tk ${t.upTo}`}: ${t.pct}%`).join("; ")],
      ["Risk-free rate for Sharpe", `${d.rules.riskFreePct}% a year`],
    ]
  );
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 136);
    doc.text(`${img.title ? `${clean(img.title).slice(0, 50)} - ` : ""}Stock Kini - generated ${new Date(d.generatedAt).toLocaleString("en-GB")} - page ${i} of ${pages}`, 40, doc.internal.pageSize.getHeight() - 20);
  }
  doc.save(`${fileBase(d)}.pdf`);
}

/* ---------------- Excel ---------------- */
export async function exportXlsx(d: ReportData, img: ReportImages) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Stock Kini";
  const head = (ws: any) => {
    const r = ws.getRow(1);
    r.font = { bold: true, color: { argb: "FFFFFFFF" } };
    r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17324D" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };
  const money = '#,##0.00;[Red]-#,##0.00';

  const s = wb.addWorksheet("Summary");
  s.columns = [{ header: "Measure", key: "k", width: 38 }, { header: "Value", key: "v", width: 32 }];
  head(s);
  if (img.title) s.addRow({ k: "Report", v: img.title });
  s.addRow({ k: "Student", v: `${d.user.display_name}${d.user.student_id ? ` (${d.user.student_id})` : ""}` });
  s.addRow({ k: "Course", v: d.user.course || "" });
  s.addRow({ k: "Period", v: period(d) });
  summaryRows(d).forEach(([k, v]) => s.addRow({ k, v }));
  let row = s.rowCount + 2;
  const charts = chartsOf(img);
  const cs = charts.length > 3 ? wb.addWorksheet("Charts") : s;
  if (cs !== s) row = 1;
  for (const c of charts) {
    const id = wb.addImage({ base64: c.png, extension: "png" });
    cs.getCell(`A${row}`).value = c.title;
    cs.getCell(`A${row}`).font = { bold: true, size: 12 };
    const hpx = Math.round((720 * c.h) / c.w);
    cs.addImage(id, { tl: { col: 0, row }, ext: { width: 720, height: hpx } });
    row += Math.ceil(hpx / 20) + 3;
  }

  const h = wb.addWorksheet("Holdings");
  h.columns = [
    { header: "Code", key: "symbol", width: 12 }, { header: "Company", key: "name", width: 34 }, { header: "Industry", key: "industry", width: 24 }, { header: "Category", key: "category", width: 9 },
    { header: "Shares", key: "qty", width: 10 }, { header: "Sellable", key: "sellable", width: 10 }, { header: "Avg cost", key: "avgCost", width: 12, style: { numFmt: money } },
    { header: "Price", key: "price", width: 12, style: { numFmt: money } }, { header: "Cost", key: "cost", width: 14, style: { numFmt: money } }, { header: "Value", key: "value", width: 14, style: { numFmt: money } },
    { header: "Unrealised", key: "unrealized", width: 14, style: { numFmt: money } }, { header: "Unrealised %", key: "unrealizedPct", width: 12, style: { numFmt: "0.00" } },
    { header: "Realised", key: "realized", width: 14, style: { numFmt: money } }, { header: "Weight %", key: "weight", width: 10, style: { numFmt: "0.00" } },
  ];
  head(h);
  d.portfolio.holdings.forEach((x: any) => h.addRow(x));

  const t = wb.addWorksheet("Transactions");
  t.columns = [
    { header: "Date", key: "date", width: 12 }, { header: "Type", key: "type", width: 15 }, { header: "Order", key: "how", width: 11 }, { header: "Code", key: "symbol", width: 12 },
    { header: "Shares", key: "qty", width: 10 }, { header: "Price", key: "price", width: 11, style: { numFmt: money } }, { header: "Commission", key: "fees", width: 12, style: { numFmt: money } },
    { header: "Cash effect", key: "cash", width: 15, style: { numFmt: money } }, { header: "Reasoning", key: "reasoning", width: 70 }, { header: "Tags", key: "tags", width: 22 }, { header: "Market at the time", key: "context", width: 60 },
  ];
  head(t);
  txRows(d).forEach((r) => t.addRow(r));
  t.getColumn("reasoning").alignment = { wrapText: true, vertical: "top" };
  t.getColumn("context").alignment = { wrapText: true, vertical: "top" };
  t.addRow({});
  const last = t.rowCount;
  t.addRow({ type: "Cash balance", cash: { formula: `SUM(H2:H${last - 1})` } as any }).font = { bold: true };

  const c = wb.addWorksheet("Closed trades");
  c.columns = [{ header: "Date", key: "date", width: 12 }, { header: "Code", key: "symbol", width: 12 }, { header: "Shares", key: "qty", width: 10 }, { header: "Avg cost", key: "avgCost", width: 12, style: { numFmt: money } }, { header: "Sold at", key: "price", width: 12, style: { numFmt: money } }, { header: "Proceeds", key: "proceeds", width: 14, style: { numFmt: money } }, { header: "Profit", key: "pnl", width: 14, style: { numFmt: money } }, { header: "Profit %", key: "pnlPct", width: 10, style: { numFmt: "0.00" } }];
  head(c);
  d.portfolio.closed.forEach((x: any) => c.addRow(x));

  const e = wb.addWorksheet("Daily value");
  e.columns = [{ header: "Date", key: "date", width: 12 }, { header: "Total value", key: "equity", width: 16, style: { numFmt: money } }, { header: "Cash", key: "cash", width: 16, style: { numFmt: money } }, { header: "Shares", key: "invested", width: 16, style: { numFmt: money } }, { header: "Money put in", key: "contributions", width: 16, style: { numFmt: money } }, { header: "DSEX", key: "dsex", width: 12, style: { numFmt: "#,##0.00" } }];
  head(e);
  d.portfolio.curve.forEach((x: any) => e.addRow(x));

  if (d.notes.length) {
    const n = wb.addWorksheet("Notes");
    n.columns = [{ header: "Updated", key: "updated_at", width: 20 }, { header: "Code", key: "symbol", width: 10 }, { header: "Title", key: "title", width: 34 }, { header: "Note", key: "body", width: 90 }];
    head(n);
    d.notes.forEach((x) => n.addRow(x));
    n.getColumn("body").alignment = { wrapText: true, vertical: "top" };
  }
  if (d.forecasts.length) {
    const f = wb.addWorksheet("Forecasts");
    f.columns = [{ header: "Made on", key: "base_date", width: 12 }, { header: "Code", key: "symbol", width: 10 }, { header: "Model", key: "model", width: 14 }, { header: "Horizon", key: "horizon", width: 9 }, { header: "Backtest MAPE %", key: "mape", width: 16 }];
    head(f);
    d.forecasts.forEach((x) => f.addRow({ ...x, mape: x.backtest?.mape ?? null }));
  }
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase(d)}.xlsx`);
}

/* ---------------- Word ---------------- */
export async function exportDocx(d: ReportData, img: ReportImages) {
  const docx = await import("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ImageRun, AlignmentType, ShadingType } = docx;
  const toBytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
  const cell = (text: string, headCell = false, right = false) =>
    new TableCell({
      children: String(text ?? "").split("\n").map((line) => new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: line, bold: headCell, color: headCell ? "FFFFFF" : "18212B", size: 18 })] })),
      shading: headCell ? { type: ShadingType.CLEAR, fill: "17324D", color: "auto" } : undefined,
    });
  const tbl = (head: string[], rows: string[][], rightCols: number[] = []) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ tableHeader: true, children: head.map((h) => cell(h, true)) }), ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, false, rightCols.includes(i))) }))],
    });
  const pic = (data?: string | null, w = 1000, h = 420) => (data ? [new Paragraph({ children: [new ImageRun({ type: "png", data: toBytes(data), transformation: { width: 600, height: Math.round((600 * h) / w) } })] })] : []);
  const H = (t: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 300, after: 120 }, children: [new TextRun({ text: t, color: "17324D" })] });

  const doc = new Document({
    creator: "Stock Kini",
    title: titleOf(img),
    styles: { default: { document: { run: { font: "Calibri", size: 21 } } } },
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: titleOf(img), color: "17324D", bold: true })] }),
          new Paragraph({ children: [new TextRun({ text: `${d.user.display_name}${d.user.student_id ? ` (${d.user.student_id})` : ""}${d.user.course ? `, ${d.user.course}` : ""}`, bold: true })] }),
          new Paragraph({ children: [new TextRun(`Period: ${period(d)}. Dhaka Stock Exchange, real prices, practice money.`)] }),
          ...(want(img, "summary") ? [H("Summary"), tbl(["Measure", "Value"], summaryRows(d), [1])] : []),
          ...chartsOf(img).flatMap((c) => [H(c.title), ...pic(c.png, c.w, c.h)]),
          ...(want(img, "holdings")
            ? [H("Holdings at the end"), tbl(["Company", "Shares", "Avg cost", "Price", "Value", "Profit/loss"], d.portfolio.holdings.filter((h: any) => h.qty > 0).map((h: any) => [h.symbol, n0(h.qty), n2(h.avgCost), n2(h.price), tkf(h.value, 0), `${tkf(h.unrealized, 0)} (${pct(h.unrealizedPct)})`]), [1, 2, 3, 4, 5])]
            : []),
          ...(want(img, "transactions")
            ? [H("Every transaction and the reasoning behind it"), tbl(["Date", "Type", "Company", "Shares", "Price", "Cash effect", "Reasoning"], txRows(d).map((r) => [fdate(r.date), r.type + (r.how ? ` (${r.how})` : ""), r.symbol, r.qty == null ? "" : n0(r.qty), r.price == null ? "" : n2(r.price), tkf(r.cash), [r.reasoning, r.context && `At the time: ${r.context}`].filter(Boolean).join("\n")]), [3, 4, 5])]
            : []),
          ...(want(img, "closed") && d.portfolio.closed.length ? [H("Closed trades"), tbl(["Date", "Company", "Shares", "Avg cost", "Sold at", "Profit/loss"], d.portfolio.closed.map((c: any) => [fdate(c.date), c.symbol, n0(c.qty), n2(c.avgCost), n2(c.price), `${tkf(c.pnl, 0)} (${pct(c.pnlPct)})`]), [2, 3, 4, 5])] : []),
          ...(want(img, "notes") && d.notes.length ? [H("Research notes"), ...d.notes.flatMap((n) => [new Paragraph({ children: [new TextRun({ text: `${n.title}${n.symbol ? ` (${n.symbol})` : ""}`, bold: true })] }), new Paragraph({ children: [new TextRun(n.body || "")] })])] : []),
          ...(want(img, "forecasts") && d.forecasts.length ? [H("Saved forecasts"), tbl(["Made on", "Company", "Model", "Horizon", "Backtest error"], d.forecasts.map((f) => [fdate(f.base_date), f.symbol, f.model, `${f.horizon} sessions`, f.backtest?.mape ? `${f.backtest.mape.toFixed(2)}%` : "-"]))] : []),
          ...(!want(img, "rules") ? [] : [H("Trading rules applied"),
          new Paragraph({ children: [new TextRun(`Commission ${d.rules.commissionPct}% per side. Settlement: ${Object.entries(d.rules.settlementDays).filter(([k]) => k !== "default").map(([k, v]) => `${k} T+${v}`).join(", ")}. Circuit breaker: ${d.rules.circuitTiers.map((t) => `${t.upTo == null ? "above" : `up to Tk ${t.upTo}`} ${t.pct}%`).join("; ")}.`)] })]),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, `${fileBase(d)}.docx`);
}

/* ---------------- CSV & JSON ---------------- */
export function exportCsv(d: ReportData) {
  const rows = txRows(d);
  const cols = ["date", "type", "how", "symbol", "qty", "price", "fees", "cash", "reasoning", "tags", "context"] as const;
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  downloadBlob(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }), `${fileBase(d)}-transactions.csv`);
}

export function exportJson(d: ReportData) {
  downloadBlob(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }), `${fileBase(d)}.json`);
}
