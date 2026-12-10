// The Overview at the top of All Companies: the headline figures of the group for the
// picked period, and two pictures of who is carrying it.
//
// Everything here is built from the same rules as the tables below — roll-up
// companies are left out, a total is over the companies that reported, the margin is
// total PAT over total Sales — so a tile always agrees with the Total row it
// summarises. The change under a tile compares the SAME companies in both periods
// (those with a figure in each), so a company that simply had not reported last
// period cannot make the group look as if it grew.
import { useMemo, useState } from "react";
import { BarChart, Bar, Cell, LabelList, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie } from "recharts";
import { Card, EmptyState, bucketEndDate, bucketValue, fmtAsAt } from "../dashboardKit";
import { Change, Chip, Divider, Figure, Label, Rows, Tile, accumulated, monthYear, patChip } from "../highlightTiles";
import { INCOME_TAX_COLUMNS, isTaxColumn } from "./IncomeTaxSection";
import type { TrendView } from "../aggregate";
import { AXIS_TEXT_COLOR, GRID_LINE_COLOR, formatCompact, formatINR } from "../format";
import { MARGIN_BANDS, classifyMargin, netPatMargin } from "../margin";
import { fmtMoney, totalled, type ConsolidatedCompany } from "./shared";
import { sumColumn, sumTogether, totalMargin } from "./totals";
import { SERIES_COLORS } from "./TrendChart";
import { slugOf } from "../budgetMath";
import Sparkline from "../shared/Sparkline";
import { nwcSeries } from "../nwc";
import { labelsFor, labelsUpTo, sumByLabel, toMap } from "./trends";
import { SUCCESS_COLOR, DANGER_COLOR, NEUTRAL_COLOR } from "../format";

interface Props { companies: ConsolidatedCompany[]; view: TrendView; bucket: string; prevBucket: string | null; groupName?: string }

const TOP_N = 10;
const shortName = (c: ConsolidatedCompany) => c.short_label || c.label;

/** % change of a total between two periods, over the companies that have both. */
function pairedChange(pairs: { cur: number | null; prev: number | null }[]): number | null {
  const both = pairs.filter((p): p is { cur: number; prev: number } => p.cur != null && p.prev != null);
  if (both.length === 0) return null;
  const cur = both.reduce((s, p) => s + p.cur, 0);
  const prev = both.reduce((s, p) => s + p.prev, 0);
  return prev === 0 ? null : ((cur - prev) / Math.abs(prev)) * 100;
}


const BUDGET_LINES = [
  { key: "revenue", label: "Revenue", slugs: ["revanue_income", "revenue_income"] },
  { key: "pbitda", label: "PBITDA", slugs: ["pbitda"] },
  { key: "pat", label: "PAT", slugs: ["pat"] },
] as const;

const SPARK_POINTS = 7;
const MONTHS_SHOWN = 12;
const PERIOD_SHADES = ["#9DC1EE", "#7FAEE6", "#5F99DE", "#3F86D6", "#2a78d6", "#1F63B5", "#1A5399", "#2E6FB8", "#6BA2E0", "#4A8FDA", "#8DB8EA", "#2468C0"];

/** A headline tile: the figure, its change on the previous period, and a sparkline of the recent periods. */
export function StatTile({ label, value, exact, delta, deltaUnit = "%", vs, accent, spark, badge, foot, compact = false, extras }: {
  label: string; value: string; exact?: string; delta: number | null; deltaUnit?: "%" | "pts"; vs: string | null;
  accent: string; spark: number[]; badge?: { text: string; bg: string; fg: string } | null;
  /** A line under the figure, e.g. what period an accumulated figure covers. */
  foot?: string;
  /** A narrower tile, for seven in a row. */
  compact?: boolean;
  /** Extra figures listed under the main one, e.g. the balances a working-capital figure is made of. */
  extras?: { label: string; value: string; exact?: string }[];
}) {
  const up = delta != null && delta >= 0;
  return (
    <div className={`relative bg-white border border-[#EAE3D6] rounded-2xl overflow-hidden ${compact ? "p-3" : "p-4"}`}>
      <div className="absolute top-0 left-0 w-full h-[3px]" style={{ background: accent }} />
      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{label}</div>
      <div className="flex items-end justify-between gap-2 mt-1">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className={`${compact ? "text-xl" : "text-2xl"} font-bold text-gray-800 tracking-tight`} title={exact}>{value}</span>
            {badge && <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md" style={{ background: badge.bg, color: badge.fg }}>{badge.text}</span>}
          </div>
          {delta != null ? (
            <div className="text-[11px] font-semibold mt-0.5" style={{ color: up ? SUCCESS_COLOR : DANGER_COLOR }}>
              {up ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}{deltaUnit === "pts" ? " pts" : "%"}
              {vs && <span className="text-gray-500 font-medium"> · {vs}</span>}
            </div>
          ) : foot ? null : <div className="text-[11px] text-gray-400 mt-0.5">no earlier period to compare</div>}
          {foot && <div className="text-[11px] text-gray-500 mt-0.5">{foot}</div>}
        </div>
        <div className="shrink-0 pb-1"><Sparkline values={spark} width={compact ? 44 : 64} height={compact ? 22 : 26} color={accent} /></div>
      </div>
      {extras && extras.length > 0 && (
        <dl className="mt-2.5 pt-2 border-t border-[#F3EEE4] flex flex-col gap-1">
          {extras.map((x) => (
            <div key={x.label} className="flex items-baseline justify-between gap-2 text-[11px]">
              <dt className="text-gray-500">{x.label}</dt>
              <dd className="font-semibold tabular-nums text-gray-800" title={x.exact}>{x.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export const pctOf = (v: number | null, base: number | null) => (v != null && base != null && base > 0 ? (v / base) * 100 : null);

export default function OverviewSection({ companies, view, bucket, prevBucket, groupName = "The group" }: Props) {
  const eligible = useMemo(() => totalled(companies), [companies]);
  // The Sales-to-PAT and Budget panels can be narrowed to one company; "" = all of them.
  const [companyId, setCompanyId] = useState("");
  // Each of these panels can be read as bars or as a pie / donut.
  const [funnelView, setFunnelView] = useState<ChartKind>("bars");
  const [shareView, setShareView] = useState<ChartKind>("bars");
  const [nwcView, setNwcView] = useState<ChartKind>("bars");
  // With a company picked, Share of Sales is that company period by period, and has its own month / quarter / year switch.
  const [shareGrain, setShareGrain] = useState<TrendView>("monthly");

  const rows = useMemo(() => eligible.map((c) => {
    const at = (s: ConsolidatedCompany["pl"]["sales"], b: string | null, kind: "flow" | "stock" = "flow") =>
      b ? bucketValue(s, kind, view, b) : null;
    return {
      c,
      sales: at(c.pl.sales, bucket), gross: at(c.pl.gross, bucket), pbitda: at(c.pl.pbitda, bucket), pbt: at(c.pl.pbt ?? [], bucket), pat: at(c.pl.pat, bucket),
      pSales: at(c.pl.sales, prevBucket), pGross: at(c.pl.gross, prevBucket), pPbitda: at(c.pl.pbitda, prevBucket), pPbt: at(c.pl.pbt ?? [], prevBucket), pPat: at(c.pl.pat, prevBucket),
      cash: at(c.wc.cash, bucket, "stock"), inventory: at(c.wc.inventory, bucket, "stock"), debtors: at(c.wc.debtors, bucket, "stock"),
      cashCredit: at(c.wc.cash_credit_used, bucket, "stock"),
      ca: at(c.wc.current_assets, bucket, "stock"), creditors: at(c.wc.creditors, bucket, "stock"), cl: at(c.wc.current_liabilities, bucket, "stock"),
      nwc: at(nwcSeries(c.wc), bucket, "stock"), pNwc: at(nwcSeries(c.wc), prevBucket, "stock"),
    };
  }), [eligible, view, bucket, prevBucket]);

  // One company picker drives the tiles, the Sales-to-PAT panel and the budget panel.
  const picked = companyId ? rows.find((r) => r.c.id === companyId) ?? null : null;
  const scopeRows = picked ? [picked] : rows;
  const scopeName = picked ? picked.c.label : groupName;
  // "All companies' Sales", "AMATO RPS's Sales".
  const scopeOf = scopeName.endsWith("s") ? `${scopeName}'` : `${scopeName}'s`;
  const scoped = useMemo(() => (picked ? [picked.c] : eligible), [picked, eligible]);

  const sales = sumColumn(scopeRows.map((r) => r.sales));
  const gross = sumColumn(scopeRows.map((r) => r.gross));
  const pbitda = sumColumn(scopeRows.map((r) => r.pbitda));
  const pat = sumColumn(scopeRows.map((r) => r.pat));
  const pbt = sumColumn(scopeRows.map((r) => r.pbt));
  const nwc = sumColumn(scopeRows.map((r) => r.nwc));
  const margin = totalMargin(scopeRows.map((r) => ({ sales: r.sales, pat: r.pat })));
  const band = classifyMargin(margin);

  // Margin change in percentage points, over the companies that report both figures in both periods.
  const prevMargin = (() => {
    const t = sumTogether(scopeRows.map((r) => [r.pSales, r.pPat]));
    return netPatMargin(t.values[0], t.values[1]);
  })();
  const marginPp = margin != null && prevMargin != null ? (margin - prevMargin) * 100 : null;
  const pbitdaPct = pctOf(pbitda.value, sales.value);
  const pbtPct = pctOf(pbt.value, sales.value);
  const grossPct = pctOf(gross.value, sales.value);

  const change = (cur: "sales" | "gross" | "pbitda" | "pbt" | "pat" | "nwc", prev: "pSales" | "pGross" | "pPbitda" | "pPbt" | "pPat" | "pNwc") =>
    pairedChange(scopeRows.map((r) => ({ cur: r[cur], prev: r[prev] })));

  // The last few periods of each group total, for the sparklines — up to the picked period only.
  const sparks = useMemo(() => {
    const labels = labelsUpTo(labelsFor(scoped.map((c) => c.pl.sales), "flow", view), bucket);
    const line = (pick: (c: ConsolidatedCompany) => ConsolidatedCompany["pl"]["sales"]) => {
      const pts = sumByLabel(labels, scoped.map((c) => toMap(pick(c), "flow", view)));
      return labels.map((l) => pts.get(l)?.value).filter((v): v is number => v != null).slice(-SPARK_POINTS);
    };
    const salesMaps = scoped.map((c) => toMap(c.pl.sales, "flow", view));
    const patMaps = scoped.map((c) => toMap(c.pl.pat, "flow", view));
    const marginLine = labels.map((l) => {
      const t = sumTogether(scoped.map((_, i) => [salesMaps[i].get(l), patMaps[i].get(l)]));
      const m = netPatMargin(t.values[0], t.values[1]);
      return m == null ? null : m * 100;
    }).filter((v): v is number => v != null).slice(-SPARK_POINTS);
    const nwcLabels = labelsUpTo(labelsFor(scoped.map((c) => nwcSeries(c.wc)), "stock", view), bucket);
    const nwcPts = sumByLabel(nwcLabels, scoped.map((c) => toMap(nwcSeries(c.wc), "stock", view)));
    return {
      sales: line((c) => c.pl.sales), gross: line((c) => c.pl.gross), pbitda: line((c) => c.pl.pbitda), pbt: line((c) => c.pl.pbt ?? []), pat: line((c) => c.pl.pat),
      margin: marginLine,
      nwc: nwcLabels.map((l) => nwcPts.get(l)?.value).filter((v): v is number => v != null).slice(-SPARK_POINTS),
    };
  }, [scoped, view, bucket]);

  // ── The figures the cards add, for the same scope: the year so far, the balances, the tax budget ──
  const kpi = useMemo(() => {
    // Accumulated: each company's 1 April to period-end total, summed.
    const end = bucketEndDate(scoped.flatMap((c) => c.pl.sales), view, bucket);
    const acc = (pick: (c: ConsolidatedCompany) => ConsolidatedCompany["pl"]["sales"]) => {
      const parts = scoped.map((c) => accumulated(pick(c), end)).filter((a): a is NonNullable<typeof a> => a != null);
      if (parts.length === 0) return null;
      return {
        value: parts.reduce((t, a) => t + a.value, 0), name: parts[0].name,
        from: parts.map((a) => a.from).sort()[0], to: parts.map((a) => a.to).sort().slice(-1)[0],
      };
    };
    const accSales = acc((c) => c.pl.sales), accPbitda = acc((c) => c.pl.pbitda), accPbt = acc((c) => c.pl.pbt ?? []), accPat = acc((c) => c.pl.pat);
    const accMargin = accSales && accPat ? netPatMargin(accSales.value, accPat.value) : null;
    // Income tax: each line summed over the companies whose sheet has it.
    const tax = INCOME_TAX_COLUMNS.map((col) => ({
      slug: col.slug,
      value: sumColumn(scoped.map((c) => {
        const it = c.budget?.tax.find((li) => isTaxColumn(col, li.line_key));
        return it ? bucketValue(it.series, "stock", view, bucket) : null;
      })).value,
    }));
    const taxSeries = scoped.flatMap((c) => (c.budget?.tax ?? []).flatMap((li) => li.series));
    return {
      accSales, accPbitda, accPbt, accPat, accMargin, accBand: classifyMargin(accMargin),
      taxOf: (slug: string) => tax.find((t) => t.slug === slug)?.value ?? null,
      hasTax: tax.some((t) => t.value != null),
      taxAsAt: taxSeries.length ? bucketEndDate(taxSeries, view, bucket) : null,
    };
  }, [scoped, view, bucket]);

  // Who is carrying the group: the biggest companies by Sales this period.
  const ranked = useMemo(() => rows
    .filter((r) => r.sales != null && r.sales > 0)
    .sort((a, b) => (b.sales as number) - (a.sales as number)), [rows]);
  const salesTotal = sales.value ?? 0;
  const top = ranked.slice(0, TOP_N).map((r) => ({ name: shortName(r.c), full: r.c.label, sales: r.sales as number, pat: r.pat }));

  // Share of group Sales: the six biggest and the rest together.
  const share = useMemo(() => {
    const head = ranked.slice(0, 6).map((r, i) => ({ name: shortName(r.c), full: r.c.label, value: r.sales as number, fill: SERIES_COLORS[i] }));
    const rest = ranked.slice(6).reduce((s, r) => s + (r.sales as number), 0);
    return rest > 0 ? [...head, { name: `Other ${ranked.length - 6}`, full: `${ranked.length - 6} other companies`, value: rest, fill: "#B8B2A6" }] : head;
  }, [ranked]);

  // How profit builds down from Sales: each step's size and its share of Sales.
  const fSales = sumColumn(scopeRows.map((r) => r.sales)).value;
  const funnel = [
    { label: "Net Sales", value: fSales, fill: SERIES_COLORS[0] },
    { label: "Gross Margin", value: sumColumn(scopeRows.map((r) => r.gross)).value, fill: SERIES_COLORS[2] },
    { label: "PBITDA", value: sumColumn(scopeRows.map((r) => r.pbitda)).value, fill: SERIES_COLORS[3] },
    { label: "PAT", value: sumColumn(scopeRows.map((r) => r.pat)).value, fill: SERIES_COLORS[1] },
  ];

  // The same Sales, cut into where each rupee goes: what it costs to make, to run, to finance and tax, and what is kept.
  const funnelMax = Math.max(1, ...funnel.map((f) => Math.abs(f.value ?? 0)));
  const flowPie = (() => {
    const [S, G, P, T] = funnel.map((f) => f.value);
    if (S == null || G == null || P == null || T == null || S <= 0) return [];
    return [
      { name: "Cost of sales", full: "Cost of sales (Sales − Gross Margin)", value: S - G, fill: "#B8B2A6" },
      { name: "Operating costs", full: "Operating costs (Gross Margin − PBITDA)", value: G - P, fill: SERIES_COLORS[3] },
      { name: "Interest, dep. & tax", full: "Below PBITDA (PBITDA − PAT)", value: P - T, fill: SERIES_COLORS[6] },
      { name: "PAT kept", full: "PAT — kept as profit", value: T, fill: SERIES_COLORS[1] },
    ].filter((d) => d.value > 0);
  })();

  // Working capital of the picked scope: what is owned, what is owed, and the difference.
  const wcSum = (pick: (r: (typeof rows)[number]) => number | null) => sumColumn(scopeRows.map(pick)).value;
  const wcCash = wcSum((r) => r.cash), wcInv = wcSum((r) => r.inventory), wcDeb = wcSum((r) => r.debtors);
  const wcCa = wcSum((r) => r.ca), wcCred = wcSum((r) => r.creditors), wcCl = wcSum((r) => r.cl);
  const wcCashCredit = wcSum((r) => r.cashCredit);
  // The figures the card shows: what is owned, what is owed, the difference, and the bank limit drawn.
  // Net working capital is Current assets − Current liabilities.
  const wcNet = wcCa != null && wcCl != null ? wcCa - wcCl : null;
  const wcBars = [
    { name: "Current assets", value: wcCa, fill: "#1F4E8C" },
    { name: "Current liabilities", value: wcCl, fill: "#8C2A2A" },
    { name: "Net working capital", value: wcNet, fill: SERIES_COLORS[6] },
    { name: "Cash credit used", value: wcCashCredit, fill: "#8B8F97" },
  ].filter((d): d is { name: string; value: number; fill: string } => d.value != null);
  // The pie is those two; the centre is net working capital (CA − CL). Cash credit is listed under it, not a slice.
  const wcPie = wcCa != null && wcCl != null ? [
    { name: "Current assets", full: "Current assets — what is owned", value: Math.max(0, wcCa), fill: "#1F4E8C" },
    { name: "Current liabilities", full: "Current liabilities — what is owed", value: Math.max(0, wcCl), fill: "#8C2A2A" },
  ].filter((d) => d.value > 0) : [];
  const shareBars = share.map((d) => ({ name: d.name, value: d.value, fill: d.fill }));

  // With one company picked there is nothing to split it between, so the panel shows that company's Sales period by period.
  const periodSales = (() => {
    if (!picked) return [];
    const m = toMap(picked.c.pl.sales, "flow", shareGrain);
    const labels = labelsUpTo(labelsFor([picked.c.pl.sales], "flow", shareGrain), bucket).slice(-MONTHS_SHOWN);
    const last = labels[labels.length - 1];
    // The last period shown is the one the page is on (or the latest before it), so that is the one highlighted.
    return labels.flatMap((l) => {
      const v = m.get(l);
      return v == null ? [] : [{ key: l, name: l, full: l, value: v, fill: l === last ? SERIES_COLORS[1] : SERIES_COLORS[0] }];
    });
  })();
  const periodTotal = periodSales.reduce((t, d) => t + Math.max(0, d.value), 0);
  const periodWord = shareGrain === "monthly" ? "month" : shareGrain === "quarterly" ? "quarter" : "year";
  const lastPeriod = periodSales.length ? periodSales[periodSales.length - 1].name : "";


  // Budget achievement for the period — over the companies that have BOTH a plan and an actual.
  const budget = useMemo(() => BUDGET_LINES.map((m) => {
    const pairs = (picked ? [picked.c] : eligible).map((c) => {
      const li = c.budget?.lines.find((l) => (m.slugs as readonly string[]).includes(slugOf(l.line_key)));
      return [li ? bucketValue(li.series, "flow", view, bucket) : null,
        li ? bucketValue(c.budget!.actuals[li.line_key]?.series ?? [], "flow", view, bucket) : null];
    });
    const t = sumTogether(pairs);
    return { ...m, plan: t.values[0] ?? null, actual: t.values[1] ?? null, n: t.n };
  }), [eligible, view, bucket, picked]);

  // Every company's own line of the story, biggest first: how much of the group's Sales it is, what it keeps
  // at each step, whether it is on budget — the four panels above, one row per company.
  const breakdown = useMemo(() => [...rows]
    .sort((a, b) => (b.sales ?? -Infinity) - (a.sales ?? -Infinity))
    .map((r) => {
      const m = netPatMargin(r.sales, r.pat);
      const li = r.c.budget?.lines.find((l) => (BUDGET_LINES[0].slugs as readonly string[]).includes(slugOf(l.line_key)));
      const plan = li ? bucketValue(li.series, "flow", view, bucket) : null;
      const act = li ? bucketValue(r.c.budget!.actuals[li.line_key]?.series ?? [], "flow", view, bucket) : null;
      return {
        id: r.c.id, name: shortName(r.c), full: r.c.label, sales: r.sales, pat: r.pat,
        share: r.sales != null && r.sales > 0 && salesTotal > 0 ? (r.sales / salesTotal) * 100 : null,
        grossPct: pctOf(r.gross, r.sales), pbitdaPct: pctOf(r.pbitda, r.sales),
        margin: m, band: classifyMargin(m),
        budgetPct: plan != null && act != null && plan > 0 ? (act / plan) * 100 : null,
      };
    }), [rows, view, bucket, salesTotal]);

  // How the companies sit against the PAT-margin bands the page classifies by.
  const bandMix = useMemo(() => {
    const names = new Map<string, { name: string; full: string }[]>(MARGIN_BANDS.map((b) => [b.key, []]));
    let classified = 0;
    for (const r of rows) {
      const b = classifyMargin(netPatMargin(r.sales, r.pat));
      if (b) { names.get(b.key)!.push({ name: shortName(r.c), full: r.c.label }); classified++; }
    }
    return { classified, bands: MARGIN_BANDS.map((b) => ({ ...b, count: names.get(b.key)!.length, members: names.get(b.key)! })) };
  }, [rows]);

  // Things worth a look this period, worst first.
  const attention = useMemo(() => {
    const out: { sev: number; who: string; text: string }[] = [];
    for (const r of rows) {
      const m = netPatMargin(r.sales, r.pat);
      const b = classifyMargin(m);
      if (m != null && b && m < 0.04) out.push({ sev: m < 0 ? 3 : 2, who: shortName(r.c), text: `PAT margin ${(m * 100).toFixed(1)}% — ${b.label} band` });
      if (r.sales != null && r.pSales != null && r.pSales > 0) {
        const d = ((r.sales - r.pSales) / r.pSales) * 100;
        if (d <= -15) out.push({ sev: 2, who: shortName(r.c), text: `Sales down ${Math.abs(d).toFixed(0)}%${prevBucket ? ` vs ${prevBucket}` : ""}` });
      }
      const li = r.c.budget?.lines.find((l) => (BUDGET_LINES[0].slugs as readonly string[]).includes(slugOf(l.line_key)));
      if (li) {
        const plan = bucketValue(li.series, "flow", view, bucket);
        const act = bucketValue(r.c.budget!.actuals[li.line_key]?.series ?? [], "flow", view, bucket);
        if (plan != null && act != null && plan > 0 && act / plan < 0.9) {
          out.push({ sev: 1, who: shortName(r.c), text: `Revenue ${((act / plan) * 100).toFixed(0)}% of budget` });
        }
      }
    }
    return out.sort((a, b) => b.sev - a.sev).slice(0, 8);
  }, [rows, view, bucket, prevBucket]);

  if (rows.length === 0) return <EmptyState>No companies to summarise here.</EmptyState>;

  const barTip = (p: { active?: boolean; payload?: { payload: (typeof top)[number] }[] }) => {
    const d = p.active ? p.payload?.[0]?.payload : null;
    if (!d) return null;
    return (
      <div className="bg-white border border-[#EAE3D6] rounded-xl shadow-lg px-3 py-2 text-[12px] max-w-[300px]">
        <div className="font-bold text-gray-800 mb-1">{d.full}</div>
        <div className="flex justify-between gap-4"><span className="text-gray-600">Sales</span>
          <span className="font-semibold tabular-nums">{formatINR(d.sales)}</span></div>
        {salesTotal > 0 && <div className="flex justify-between gap-4"><span className="text-gray-600">Share of group</span>
          <span className="font-semibold tabular-nums">{((d.sales / salesTotal) * 100).toFixed(1)}%</span></div>}
        {d.pat != null && <div className="flex justify-between gap-4"><span className="text-gray-600">PAT</span>
          <span className="font-semibold tabular-nums">{formatINR(d.pat)}</span></div>}
      </div>
    );
  };
  const picker = (
    <select value={picked ? companyId : ""} onChange={(e) => setCompanyId(e.target.value)} aria-label="Company"
      className="no-print text-[11px] font-semibold text-gray-700 bg-white border border-[#EAE3D6] rounded-lg px-2 py-1.5 max-w-[16rem]">
      <option value="">All companies</option>
      {rows.map((r) => <option key={r.c.id} value={r.c.id}>{r.c.label}</option>)}
    </select>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Figures for</span>
        {picker}
        {picked && <span className="text-[11px] text-gray-500">The tiles, Sales to PAT and Budget show this company; Share of Sales and the breakdown stay group-wide.</span>}
      </div>
      {/* Headline cards — laid out as a company's Highlights cards, with the scope's totals */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        <Tile accent={SERIES_COLORS[0]} label="Net Sales">
          <Figure value={sales.value} spark={sparks.sales} color={SERIES_COLORS[0]} />
          <Change d={change("sales", "pSales")} unit="%" vs={prevBucket} />
          <Divider />
          <Label chip={pbitdaPct != null ? <Chip bg={`${SERIES_COLORS[3]}22`} fg="#8A5A00" title="Share of Sales">{pbitdaPct.toFixed(1)}%</Chip> : null}>PBITDA</Label>
          <Figure value={pbitda.value} spark={sparks.pbitda} color={SERIES_COLORS[3]} />
          <Change d={change("pbitda", "pPbitda")} unit="%" vs={prevBucket} />
        </Tile>
        <Tile accent={SERIES_COLORS[1]} label="PAT" chip={patChip(margin, band)}>
          <Figure value={pat.value} spark={sparks.pat} color={SERIES_COLORS[1]} />
          <Change d={change("pat", "pPat")} unit="%" vs={prevBucket} />
          <Divider />
          <Label chip={pbtPct != null ? <Chip bg={`${SERIES_COLORS[2]}22`} fg="#0F6B4A" title="Share of Sales">{pbtPct.toFixed(1)}%</Chip> : null}>PBT</Label>
          <Figure value={pbt.value} spark={sparks.pbt} color={SERIES_COLORS[2]} />
          <Change d={change("pbt", "pPbt")} unit="%" vs={prevBucket} />
        </Tile>
        <Tile accent={SERIES_COLORS[2]} label={`Accumulated${kpi.accSales ? ` · ${kpi.accSales.name}` : ""}`}
          sub={kpi.accSales ? `${monthYear(kpi.accSales.from, false)} – ${monthYear(kpi.accSales.to, true)} · as on ${fmtAsAt(kpi.accSales.to)}` : "No monthly figures this year"}>
          <Label>Net Sales</Label>
          <Figure value={kpi.accSales?.value ?? null} />
          <Divider />
          <Rows rows={[
            { label: "PBITDA", value: kpi.accPbitda?.value ?? null, chip: kpi.accPbitda && kpi.accSales && kpi.accSales.value > 0
              ? <Chip bg={`${SERIES_COLORS[3]}22`} fg="#8A5A00" title="Share of Sales">{((kpi.accPbitda.value / kpi.accSales.value) * 100).toFixed(1)}%</Chip> : null },
            { label: "PBT", value: kpi.accPbt?.value ?? null, chip: kpi.accPbt && kpi.accSales && kpi.accSales.value > 0
              ? <Chip bg={`${SERIES_COLORS[2]}22`} fg="#0F6B4A" title="Share of Sales">{((kpi.accPbt.value / kpi.accSales.value) * 100).toFixed(1)}%</Chip> : null },
            { label: "PAT", value: kpi.accPat?.value ?? null, chip: kpi.accMargin != null ? (<>
              <Chip bg={`${SERIES_COLORS[1]}22`} fg="#9A3412" title="PAT margin (share of Sales)">{(kpi.accMargin * 100).toFixed(1)}%</Chip>
              {kpi.accBand && <Chip bg={kpi.accBand.bg} fg={kpi.accBand.fg} title="Classification">{kpi.accBand.label}</Chip>}
            </>) : null },
          ]} />
        </Tile>
        <Tile accent={SERIES_COLORS[6]} label="Net Working Capital">
          <Figure value={nwc.value} spark={sparks.nwc} color={SERIES_COLORS[6]} />
          <Change d={change("nwc", "pNwc")} unit="%" vs={prevBucket} />
          <Divider />
          <Rows rows={[
            { label: "Current ratio", text: wcCa != null && wcCl != null && wcCl > 0 ? `${(wcCa / wcCl).toFixed(2)}×` : "—" },
            { label: "Inventory", value: wcInv },
            { label: "Debtors", value: wcDeb },
            { label: "Creditors", value: wcCred },
          ]} />
        </Tile>
        <Tile accent={SERIES_COLORS[4]} label="Income Tax Budget"
          sub={kpi.hasTax && kpi.taxAsAt ? `as on ${fmtAsAt(kpi.taxAsAt)}` : "Not in the sheets for the period"}>
          {kpi.hasTax && (
            <div className="mt-1">
              <Rows rows={[
                { label: "Projected Turnover", value: kpi.taxOf("projected_turnover_budget") },
                { label: "Projected PBT", value: kpi.taxOf("projected_pbt_budget") },
                { label: "Projected Tax", value: kpi.taxOf("projected_income_tax_budget") },
                { label: "Advance Tax Payable", value: kpi.taxOf("advance_tax_payable_budget") },
                { label: "TDS/TCS, Advance Tax Deposited", value: kpi.taxOf("tds_tcs_advance_tax_deposited") },
                { label: "Pending Tax Liability", value: kpi.taxOf("pending_tax_liability") },
              ]} />
            </div>
          )}
        </Tile>
      </div>
      <p className="text-[11px] text-gray-500 -mt-1">
        {scopeName}{picked ? "" : " totals"} for <b>{bucket || "the period"}</b>{picked ? "." : <> over the {sales.n} of {rows.length} companies that reported Sales; roll-ups are left out.</>}
        The chip on PBITDA is its share of Sales{grossPct != null ? `; gross margin is ${grossPct.toFixed(1)}% of Sales` : ""}. Each change compares the same companies in both periods; the line shows the last {SPARK_POINTS} periods.
        Net Working Capital is the position at the period's close.
      </p>

      {/* Each KPI above, split by company */}
      <CompanyKpiCharts rows={rows} pickedId={picked?.c.id ?? null} bucket={bucket} />

      {/* Profit build-down | share of sales | net working capital */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="From Sales to PAT" right={<ChartToggle value={funnelView} onChange={setFunnelView} />}
          note={funnelView === "bars" ? `Each step of ${scopeOf} profit, and what share of Sales it keeps.` : `Where each rupee of ${scopeOf} Sales goes.`}>
          {funnelView === "pie" ? (
            flowPie.length === 0 ? <EmptyState>Not enough figures to split Sales.</EmptyState>
              : <MiniDonut data={flowPie} centerLabel="Sales" centerValue={fmtMoney(fSales)} total={fSales ?? 0} />
          ) : (
            <div className="flex flex-col gap-3 mt-2">
              {funnel.map((f) => {
                const pct = pctOf(f.value, fSales);
                return (
                  <div key={f.label}>
                    <div className="flex items-baseline justify-between text-[12px] mb-1">
                      <span className="font-semibold text-gray-700">{f.label}</span>
                      <span className="tabular-nums text-gray-800">
                        <b>{fmtMoney(f.value)}</b>{pct != null && f.label !== "Net Sales" && <span className="text-gray-500"> · {pct.toFixed(1)}%</span>}
                      </span>
                    </div>
                    <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full"
                        style={{ width: `${Math.min(100, (Math.abs(f.value ?? 0) / funnelMax) * 100)}%`, background: (f.value ?? 0) < 0 ? DANGER_COLOR : f.fill }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card title={picked ? `Share of Sales ${periodWord}wise` : "Share of Sales"} right={<div className="flex items-center gap-1.5 flex-wrap justify-end">{picked && <GrainToggle value={shareGrain} onChange={setShareGrain} />}<ChartToggle value={shareView} onChange={setShareView} /></div>}
          note={picked ? `${picked.c.label}'s Sales for the last ${periodSales.length} ${periodWord}s up to ${bucket || "the period"}; ${lastPeriod} is highlighted.`
            : `How ${bucket || "the period"}'s Sales splits across ${groupName === "All companies" ? "all companies" : `the ${groupName} companies`}.`}>
          {picked ? (
            periodSales.length === 0 ? <EmptyState>No Sales reported for this company.</EmptyState> : shareView === "bars" ? (
              <MiniBars data={periodSales} />
            ) : (
              <MiniDonut data={periodSales.map((d, i) => ({ ...d, fill: d.name === lastPeriod ? SERIES_COLORS[1] : PERIOD_SHADES[i % PERIOD_SHADES.length] }))}
                centerLabel={`${periodSales.length} ${periodWord}s`} centerValue={fmtMoney(periodTotal)} total={periodTotal}
                legend={[...periodSales].reverse().map((d, ri) => ({ ...d, fill: d.name === lastPeriod ? SERIES_COLORS[1] : PERIOD_SHADES[(periodSales.length - 1 - ri) % PERIOD_SHADES.length] }))} />
            )
          ) : share.length === 0 ? <EmptyState>No Sales reported for this period.</EmptyState> : shareView === "bars" ? (
            <MiniBars data={shareBars} />
          ) : (
            <MiniDonut data={share} centerLabel="Sales" centerValue={fmtMoney(sales.value)} total={salesTotal} />
          )}
        </Card>

        <Card title="Net working capital" right={<ChartToggle value={nwcView} onChange={setNwcView} />}
          note={nwcView === "bars" ? `${scopeOf} current assets against its current liabilities at the close of ${bucket || "the period"}, the difference (net working capital), and the bank limit drawn (cash credit).` : `Net working capital = Current assets − Current liabilities, for ${scopeName} at the close of ${bucket || "the period"}.`}>
          {nwcView === "bars" ? (
            wcBars.length === 0 ? <EmptyState>No working-capital figures for this period.</EmptyState> : <MiniBars data={wcBars} />
          ) : (
            wcPie.length === 0 ? <EmptyState>No current-asset or current-liability figures for this period.</EmptyState>
              : <MiniDonut data={wcPie} centerLabel="NWC" centerValue={fmtMoney(wcNet)} total={wcPie.reduce((t, d) => t + d.value, 0)}
                  extra={[{ name: "NWC (CA − CL)", value: wcNet }, { name: "Cash credit used", value: wcCashCredit }]} />
          )}
        </Card>
      </div>

      {/* Budget */}
      <div className="grid grid-cols-1 gap-4">
        <Card title="Budget achievement"
          note={picked ? `${picked.c.label}'s actual against plan for ${bucket || "the period"}.` : `Actual against plan for ${bucket || "the period"}, over the companies that have both.`}>
          <div className="flex flex-col gap-3 mt-2">
            {budget.map((b) => {
              const pct = b.plan != null && b.actual != null && b.plan > 0 ? (b.actual / b.plan) * 100 : null;
              const color = pct == null ? NEUTRAL_COLOR : pct >= 100 ? SUCCESS_COLOR : pct >= 90 ? "#EDA100" : DANGER_COLOR;
              return (
                <div key={b.key}>
                  <div className="flex items-baseline justify-between text-[12px] mb-1">
                    <span className="font-semibold text-gray-700">{b.label}</span>
                    <span className="tabular-nums text-gray-800">
                      {pct == null ? <span className="text-gray-400">no budget this period</span>
                        : <><b style={{ color }}>{pct.toFixed(0)}%</b><span className="text-gray-500"> · {fmtMoney(b.actual)} of {fmtMoney(b.plan)}</span></>}
                    </span>
                  </div>
                  <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%`, background: color }} />
                  </div>
                </div>
              );
            })}
            <p className="text-[11px] text-gray-500">{budget[0].n > 0 ? (picked ? "Revenue budget and actual are both in this company's sheet." : `${budget[0].n} companies have a Revenue budget and actual.`) : (picked ? "This company has no budget for this period." : "No company has a budget for this period.")}</p>
          </div>
        </Card>

      </div>

      {/* One row per company: the four panels above, company by company */}
      <Card title="Breakdown by company" note={`Each company's ${bucket || "period"} on one line — its share of Sales, what it keeps at each step, its margin band and whether Revenue is on budget.`}>
        <div className="overflow-x-auto -mx-1">
          <table className="w-full min-w-[820px]">
            <thead>
              <tr className="border-b border-[#EAE3D6] bg-[#FAF7F1] text-[10px] font-bold uppercase tracking-wider text-gray-500">
                <th className="px-3 py-2 text-left">Company</th>
                <th className="px-3 py-2 text-right">Sales</th>
                <th className="px-3 py-2 text-left w-[160px]">Share of Sales</th>
                <th className="px-3 py-2 text-right">Gross %</th>
                <th className="px-3 py-2 text-right">PBITDA %</th>
                <th className="px-3 py-2 text-right">PAT</th>
                <th className="px-3 py-2 text-center">PAT margin</th>
                <th className="px-3 py-2 text-left w-[150px]">Revenue vs budget</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.map((r, i) => {
                const bc = r.budgetPct == null ? "#9CA3AF" : r.budgetPct >= 100 ? SUCCESS_COLOR : r.budgetPct >= 90 ? "#B08400" : DANGER_COLOR;
                return (
                  <tr key={r.id} className={`border-b border-[#F3EEE4] ${i % 2 ? "bg-[#FCFBF8]" : ""}`}>
                    <td className="px-3 py-2 text-[12px] font-semibold text-gray-800" title={r.full}>{r.name}</td>
                    <td className="px-3 py-2 text-right text-[12px] font-semibold tabular-nums text-gray-800" title={r.sales != null ? formatINR(r.sales) : undefined}>{fmtMoney(r.sales)}</td>
                    <td className="px-3 py-2">
                      {r.share == null ? <span className="text-gray-400 text-[11px]">—</span> : (
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.share)}%`, background: SERIES_COLORS[0] }} /></div>
                          <span className="w-10 text-right text-[11px] tabular-nums text-gray-700">{r.share.toFixed(1)}%</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-[12px] tabular-nums text-gray-700">{r.grossPct == null ? "—" : `${r.grossPct.toFixed(1)}%`}</td>
                    <td className="px-3 py-2 text-right text-[12px] tabular-nums text-gray-700">{r.pbitdaPct == null ? "—" : `${r.pbitdaPct.toFixed(1)}%`}</td>
                    <td className="px-3 py-2 text-right text-[12px] font-semibold tabular-nums" style={{ color: r.pat == null ? "#9CA3AF" : r.pat >= 0 ? "#1F2937" : DANGER_COLOR }}>{fmtMoney(r.pat)}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      {r.band && r.margin != null ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="text-[12px] font-bold tabular-nums text-gray-800">{(r.margin * 100).toFixed(1)}%</span>
                          <span className="text-[10px] font-bold rounded px-1.5 py-0.5" style={{ background: r.band.bg, color: r.band.fg }}>{r.band.label}</span>
                        </span>
                      ) : <span className="text-gray-400 text-[11px]">—</span>}
                    </td>
                    <td className="px-3 py-2">
                      {r.budgetPct == null ? <span className="text-gray-400 text-[11px]">no budget</span> : (
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.budgetPct)}%`, background: bc }} /></div>
                          <span className="w-9 text-right text-[11px] font-bold tabular-nums" style={{ color: bc }}>{r.budgetPct.toFixed(0)}%</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Leaders | needs attention + margin bands */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Card title={`Top ${Math.min(TOP_N, top.length) || TOP_N} companies by Sales`}>
            {top.length === 0 ? <EmptyState>No Sales reported for this period.</EmptyState> : (
              <ResponsiveContainer width="100%" height={Math.max(180, top.length * 30 + 20)}>
                <BarChart data={top} layout="vertical" margin={{ top: 4, right: 56, left: 8, bottom: 0 }} barSize={16}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_LINE_COLOR} horizontal={false} />
                  <XAxis type="number" tickFormatter={(v: number) => formatCompact(v)} tick={{ fontSize: 11, fill: AXIS_TEXT_COLOR }}
                    tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 11, fill: AXIS_TEXT_COLOR }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "rgba(20,22,26,0.05)" }} content={barTip as never} />
                  <Bar dataKey="sales" radius={[0, 4, 4, 0]} isAnimationActive={false}
                    label={{ position: "right", fontSize: 11, fill: AXIS_TEXT_COLOR, formatter: (v: number) => formatCompact(v) }}>
                    {top.map((_, i) => <Cell key={i} fill={SERIES_COLORS[0]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card title="Needs attention" note="Margins under 4%, Sales down 15% or more, Revenue under 90% of budget.">
            {attention.length === 0 ? (
              <p className="text-[12px] font-semibold" style={{ color: SUCCESS_COLOR }}>Nothing flagged for {bucket || "this period"}.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {attention.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-[12px]">
                    <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: a.sev >= 3 ? DANGER_COLOR : a.sev === 2 ? "#EB6834" : "#EDA100" }} />
                    <span className="text-gray-700"><b className="text-gray-800">{a.who}</b> · {a.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Companies by PAT-margin band"
            note={`${bandMix.classified} of ${rows.length} companies have Sales and PAT for ${bucket || "the period"}.`}>
            {bandMix.classified === 0 ? <EmptyState>Nothing to classify yet.</EmptyState> : (
              <div className="flex flex-col gap-2 mt-1">
                {bandMix.bands.map((b) => (
                  <div key={b.key} className="flex items-start gap-2">
                    <span className="w-[72px] shrink-0 text-[11px] font-bold rounded-md px-1.5 py-0.5 text-center"
                      style={{ background: b.bg, color: b.fg }} title={b.range}>{b.label}</span>
                    <div className="flex-1 min-w-0">
                      <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${(b.count / bandMix.classified) * 100}%`, background: b.bg }} />
                      </div>
                      {b.members.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-gray-600 leading-tight">
                          {b.members.map((m) => <span key={m.full} title={m.full}>{m.name}</span>)}
                        </div>
                      )}
                    </div>
                    <span className="w-6 text-right text-[12px] font-semibold tabular-nums text-gray-700">{b.count}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

type ChartKind = "bars" | "pie";

function ChartToggle({ value, onChange }: { value: ChartKind; onChange: (v: ChartKind) => void }) {
  return (
    <div className="no-print inline-flex bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Chart type">
      {(["bars", "pie"] as ChartKind[]).map((k) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={`text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all ${value === k ? "bg-white text-gray-800 shadow-sm" : "text-gray-500"}`}>
          {k === "bars" ? "Bars" : "Pie"}
        </button>
      ))}
    </div>
  );
}

/** Horizontal bars, one per row, each labelled with its amount. */
function MiniBars({ data, rowH = 30, fmt = fmtMoney }: { data: { name: string; value: number; fill: string; text?: string }[]; rowH?: number; fmt?: (v: number) => string }) {
  // A row may carry its own label (e.g. "12.4% · ₹6.17Cr"); it then needs more room at the right.
  const hasText = data.some((d) => d.text);
  const label = (p: Parameters<typeof barLabel>[0]) => barLabel({ ...p, fmt });
  return (
    <div style={{ height: Math.max(170, data.length * rowH + 10) }} className="mt-1">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 2, right: hasText ? 118 : 60, left: 0, bottom: 2 }}>
          <CartesianGrid stroke={GRID_LINE_COLOR} horizontal={false} />
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: AXIS_TEXT_COLOR }} tickLine={false} axisLine={false} interval={0} />
          <Tooltip formatter={(v: unknown) => [typeof v === "number" ? (fmt === fmtMoney ? formatINR(v) : fmt(v)) : "—", fmt === fmtMoney ? "Amount" : "Value"]} cursor={{ fill: "#00000008" }}
            wrapperStyle={{ zIndex: 50, outline: "none" }} contentStyle={{ fontSize: 12, borderRadius: 10, border: "1px solid #EAE3D6" }} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={rowH >= 30 ? 16 : Math.max(8, rowH - 8)} isAnimationActive={false}>
            {data.map((d) => <Cell key={d.name} fill={d.value < 0 ? DANGER_COLOR : d.fill} />)}
            <LabelList dataKey={hasText ? "text" : "value"} content={label as never} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A bar's amount, always to the right of the bar's far end — so a negative bar (which grows left from zero) never writes over the row names. */
function barLabel(p: { x?: number; y?: number; width?: number; height?: number; value?: number | string; fmt?: (v: number) => string }) {
  if (p.value == null || p.x == null || p.y == null || p.width == null || p.height == null) return null;
  const end = Math.max(p.x, p.x + p.width);
  return (
    <text x={end + 5} y={p.y + p.height / 2} dominantBaseline="middle" fontSize={11} fontWeight={700} fill="#374151">{typeof p.value === "string" ? p.value : (p.fmt ?? fmtMoney)(p.value)}</text>
  );
}

/** A compact donut with its legend beside it, sized so the three cards stay short enough to screenshot with the KPI tiles.
 *  Names wrap rather than being cut off. `extra` lists related figures that are not slices (e.g. the centre's difference). */
function MiniDonut({ data, centerLabel, centerValue, total, legend, extra }: {
  data: { name: string; full: string; value: number; fill: string }[];
  centerLabel: string; centerValue: string; total: number;
  legend?: { key: string; name: string; full: string; value: number; fill: string }[];
  extra?: { name: string; value: number | null }[];
}) {
  const rowsList = legend ?? data.map((d) => ({ key: d.name, ...d }));
  const dense = rowsList.length > 7;
  const tip = (p: { active?: boolean; payload?: { payload: (typeof data)[number] }[] }) => {
    const d = p.active ? p.payload?.[0]?.payload : null;
    if (!d) return null;
    return (
      <div className="bg-white border border-[#EAE3D6] rounded-xl shadow-lg px-3 py-2 text-[12px] w-max max-w-[240px] relative z-50">
        <div className="font-bold text-gray-800">{d.full}</div>
        <div className="tabular-nums text-gray-600">{formatINR(d.value)} · {total > 0 ? ((d.value / total) * 100).toFixed(1) : "—"}%</div>
      </div>
    );
  };
  return (
    // Legend beside the donut when the card is wide enough; below it (donut centred) in a narrow card.
    <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
      <div className="relative shrink-0" style={{ width: 124, height: 124 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={40} outerRadius={60} paddingAngle={2} stroke="none" isAnimationActive={false}>
              {data.map((d, i) => <Cell key={i} fill={d.fill} />)}
            </Pie>
            <Tooltip content={tip as never} wrapperStyle={{ zIndex: 50, outline: "none" }} allowEscapeViewBox={{ x: true, y: true }} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 z-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold leading-tight">{centerLabel}</span>
          <span className="text-[12px] font-bold text-gray-800 leading-tight">{centerValue}</span>
        </div>
      </div>
      <ul className={`flex-1 basis-[210px] min-w-[210px] flex flex-col ${dense ? "gap-0.5 text-[11px]" : "gap-1 text-[12px]"}`}>
        {rowsList.map((r) => (
          <li key={r.key} className="flex items-start gap-1.5 leading-tight" title={`${r.full} · ${formatINR(r.value)}`}>
            <span className="w-2 h-2 rounded-sm shrink-0 mt-[3px]" style={{ background: r.fill }} />
            <span className="flex-1 min-w-0 text-gray-700 break-words">{r.name}</span>
            <span className="tabular-nums text-gray-500 whitespace-nowrap">{fmtMoney(r.value)}</span>
            <span className="w-11 text-right tabular-nums font-semibold text-gray-800 whitespace-nowrap">{total > 0 ? ((r.value / total) * 100).toFixed(1) : "—"}%</span>
          </li>
        ))}
        {extra && extra.map((x, i) => (
          <li key={x.name} className={`flex items-start gap-1.5 leading-tight ${i === 0 ? "pt-1 mt-0.5 border-t border-[#F3EEE4]" : ""}`}>
            <span className="w-2 shrink-0" />
            <span className="flex-1 font-semibold text-gray-700 whitespace-nowrap">{x.name}</span>
            <span className="tabular-nums font-bold whitespace-nowrap" style={{ color: x.value != null && x.value < 0 ? DANGER_COLOR : "#1F2937" }}
              title={x.value != null ? formatINR(x.value) : undefined}>{x.value != null ? fmtMoney(x.value) : "—"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Month / Quarter / Year for one card, independent of the page's own View. */
function GrainToggle({ value, onChange }: { value: TrendView; onChange: (v: TrendView) => void }) {
  return (
    <div className="no-print inline-flex bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Period type">
      {([["monthly", "Month"], ["quarterly", "Qtr"], ["yearly", "Year"]] as [TrendView, string][]).map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={`text-[11px] font-semibold px-2 py-1 rounded-md transition-all ${value === k ? "bg-white text-gray-800 shadow-sm" : "text-gray-500"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

type KpiRow = { c: ConsolidatedCompany; sales: number | null; gross: number | null; pbitda: number | null; pat: number | null; nwc: number | null; inventory: number | null; debtors: number | null; creditors: number | null; ca: number | null; cl: number | null };

/** The Overview's KPI cards split by company: Net Sales, PBITDA and Net Working Capital, each with its own Bars / Pie switch.
 *  Roll-ups are left out (as in every total). A picked company is highlighted and the rest dimmed. */
function CompanyKpiCharts({ rows, pickedId, bucket }: {
  rows: KpiRow[];
  pickedId: string | null; bucket: string;
}) {
  const companies = rows.filter((r) => !r.c.is_rollup);
  const kpis: { key: string; title: string; color: string; pie: boolean; fmt?: (v: number) => string; value: (r: (typeof companies)[number]) => number | null; text?: (r: (typeof companies)[number]) => string }[] = [
    { key: "sales", title: "Net Sales", color: SERIES_COLORS[0], pie: true, value: (r) => r.sales },
    // PBITDA as a share of each company's own Sales, so companies of different size compare fairly.
    { key: "pbitda", title: "PBITDA % of Sales", color: SERIES_COLORS[3], pie: false, fmt: (v) => `${v.toFixed(1)}%`,
      value: (r) => pctOf(r.pbitda, r.sales),
      text: (r) => `${(pctOf(r.pbitda, r.sales) as number).toFixed(1)}% · ${fmtMoney(r.pbitda)}` },
    { key: "nwc", title: "Net Working Capital", color: SERIES_COLORS[5], pie: true, value: (r) => r.nwc },
  ];
  // The Net Working Capital card's lines, by company.
  const wcKpis: typeof kpis = [
    { key: "current_ratio", title: "Current ratio", color: SERIES_COLORS[6], pie: false, fmt: (v) => `${v.toFixed(2)}×`,
      value: (r) => (r.ca != null && r.cl != null && r.cl > 0 ? r.ca / r.cl : null) },
    { key: "inventory", title: "Inventory", color: SERIES_COLORS[2], pie: true, value: (r) => r.inventory },
    { key: "debtors", title: "Debtors", color: SERIES_COLORS[4], pie: true, value: (r) => r.debtors },
    { key: "creditors", title: "Creditors", color: SERIES_COLORS[7], pie: true, value: (r) => r.creditors },
  ];
  return (
    <div>
      <div className="text-[12px] font-bold text-gray-700 mb-2">By company · {bucket || "the period"}</div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {kpis.map((k) => <CompanyKpiChart key={k.key} k={k} companies={companies} pickedId={pickedId} />)}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mt-4">
        {wcKpis.map((k) => <CompanyKpiChart key={k.key} k={k} companies={companies} pickedId={pickedId} />)}
      </div>
    </div>
  );
}

function CompanyKpiChart({ k, companies, pickedId }: {
  k: { title: string; color: string; pie: boolean; fmt?: (v: number) => string; value: (r: KpiRow) => number | null; text?: (r: KpiRow) => string };
  companies: KpiRow[];
  pickedId: string | null;
}) {
  const [kind, setKind] = useState<ChartKind>("bars");
  const shown = k.pie ? kind : "bars";
  const vals = companies
    .map((r) => { const value = k.value(r); return { id: r.c.id, name: shortName(r.c), full: r.c.label, value, text: value != null && k.text ? k.text(r) : undefined }; })
    .filter((d): d is { id: string; name: string; full: string; value: number; text: string | undefined } => d.value != null)
    .sort((a, b) => b.value - a.value);
  const bars = vals.map((d) => ({ name: d.name, value: d.value, text: d.text, fill: pickedId && d.id !== pickedId ? `${k.color}55` : k.color }));
  // A pie only holds positive amounts: the six biggest, then the rest together.
  const pos = vals.filter((d) => d.value > 0);
  const losses = vals.filter((d) => d.value <= 0);
  const head = pos.slice(0, 6).map((d, i) => ({ name: d.name, full: d.full, value: d.value, fill: SERIES_COLORS[i] }));
  const rest = pos.slice(6);
  const pie = rest.length > 0
    ? [...head, { name: `Other ${rest.length}`, full: rest.map((d) => d.name).join(", "), value: rest.reduce((t, d) => t + d.value, 0), fill: "#B8B2A6" }]
    : head;
  const pieTotal = pie.reduce((t, d) => t + d.value, 0);
  return (
    <Card title={k.title} right={k.pie ? <ChartToggle value={kind} onChange={setKind} /> : undefined}
      note={shown === "pie"
        ? `Each company's share of the positive total${losses.length ? ` — left out: ${losses.map((d) => d.name).join(", ")} (zero or negative)` : ""}.`
        : `${vals.length} ${vals.length === 1 ? "company" : "companies"}, largest first.${k.pie ? "" : " A ratio or % is not shown as a pie."}`}>
      {vals.length === 0 ? <EmptyState>No figures for this period.</EmptyState>
        : shown === "bars" ? <MiniBars data={bars} rowH={20} fmt={k.fmt} />
        : pie.length === 0 ? <EmptyState>No company has a positive figure to share out.</EmptyState>
        : <MiniDonut data={pie} centerLabel="Total" centerValue={fmtMoney(pieTotal)} total={pieTotal} />}
    </Card>
  );
}
