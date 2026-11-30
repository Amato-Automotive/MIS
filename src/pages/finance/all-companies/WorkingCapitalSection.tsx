// §5 Working Capital across companies — what each company has tied up at the
// close of the period, and how long its cash takes to come back.
//
// The table is the balance (₹, a stock: the period's closing month). The chart
// is the cash conversion cycle (days), which compares companies of very
// different size on equal terms — the reason it is the one chart here.
import { Fragment, useMemo, type ReactNode } from "react";
import { Card, RAG, bucketEndDate, bucketLabelsOf, bucketValue, cashCycle, cccStatus } from "../dashboardKit";
import type { TrendView } from "../aggregate";
import {
  BarRow, CompanyTd, MoneyTd, PeriodEmpty, TOTAL_ROW, TableCard, Th, TipBox, TotalLabelTd, TotalMoneyTd, asAtText, commonDate, rowBg,
  type ConsolidatedCompany, type WcKey,
} from "./shared";
import { sumColumn } from "./totals";

const ASSET_COLS: [WcKey, string][] = [
  ["cash", "Cash & Bank"], ["inventory", "Inventory"], ["debtors", "Debtors"],
  ["advance_from_debtors", "Advance from Debtors"], ["other_current_assets", "Other Current Assets"], ["current_assets", "Total"],
];
const LIAB_COLS: [WcKey, string][] = [
  ["creditors", "Creditors"], ["advance_to_vendors", "Advance to Vendors"], ["gst_payables", "GST Payables"],
  ["salary_wages_payables", "Salary & Wages Payables"], ["other_current_liabilities", "Other Current Liabilities"], ["current_liabilities", "Total"],
];
const POSITION_COLS: [WcKey, string][] = [["nwc", "Net Working Capital"], ["cash_credit_used", "Cash Credit Used"]];
const AGING_PAIRS: [string, WcKey, WcKey][] = [
  ["Inventory", "inventory_lt90", "inventory_gt90"],
  ["Debtors", "debtors_lt90", "debtors_gt90"],
  ["Creditors", "creditors_lt90", "creditors_gt90"],
];
const WC_KEYS: WcKey[] = [...ASSET_COLS, ...LIAB_COLS, ...POSITION_COLS, ...AGING_PAIRS.flatMap(([, a, b]) => [a, b])].map((c) => (Array.isArray(c) ? c[0] : c));

const days = (v: number) => `${Math.round(v).toLocaleString("en-IN")} days`;

// A near-dormant company's cycle can run to thousands of days (AMATO DL, Q2
// FY27: almost no sales against a standing balance) and would flatten every
// other bar. The scale stops at the longest cycle within a year; a longer one
// runs to the edge, and its exact figure stays beside it.
const SCALE_CAP_DAYS = 365;
const roundUp = (v: number) => Math.ceil(v / 10) * 10;

export default function WorkingCapitalSection({ companies, view, bucket, onJump }:
  { companies: ConsolidatedCompany[]; view: TrendView; bucket: string; onJump: (label: string) => void }) {
  const rows = useMemo(() => companies.map((c) => {
    const values = Object.fromEntries(
      WC_KEYS.map((k) => [k, bucketValue(c.wc[k] ?? [], "stock", view, bucket)])
    ) as Record<WcKey, number | null>;
    const asAt = bucketEndDate(c.wc.nwc?.length ? c.wc.nwc : c.wc.current_assets ?? [], view, bucket);
    return { id: c.id, label: c.label, rollup: c.is_rollup, values, asAt };
  }), [companies, view, bucket]);
  const sharedAsAt = commonDate(rows.map((r) => r.asAt));

  // Total: a company is added only if it reports Current Assets, Current
  // Liabilities and Net Working Capital together, so the total satisfies
  // NWC = Current Assets - Current Liabilities. The components (cash, stock,
  // debtors, creditors) are then added over that same set.
  const totalled = rows.filter((r) => !r.rollup && r.values.current_assets != null
    && r.values.current_liabilities != null && r.values.nwc != null);
  const skipped = rows.filter((r) => !r.rollup).length - totalled.length;
  const colTotal = (k: WcKey) => sumColumn(totalled.map((r) => r.values[k]));

  const latest = useMemo(() => {
    const labels = bucketLabelsOf(companies.flatMap((c) => [...(c.wc.nwc ?? []), ...(c.wc.current_assets ?? [])]), "stock", view);
    return labels[labels.length - 1] ?? null;
  }, [companies, view]);

  // Longest cycle first — the companies with the most cash locked up lead.
  const cycles = useMemo(() => companies
    .map((c) => ({ id: c.id, label: c.label, cycle: cashCycle(c.ratios ?? [], view, bucket) }))
    .filter((r): r is { id: string; label: string; cycle: NonNullable<typeof r.cycle> } => r.cycle != null)
    .sort((a, b) => b.cycle.ccc - a.cycle.ccc), [companies, view, bucket]);
  const noCycle = companies.filter((c) => !cycles.some((r) => r.id === c.id)).map((c) => c.label);

  const values = cycles.map((r) => r.cycle.ccc);
  const within = values.filter((v) => v <= SCALE_CAP_DAYS);
  const hi = Math.max(10, roundUp(within.length ? Math.max(...within) : SCALE_CAP_DAYS));
  const lo = Math.min(0, -roundUp(-Math.min(0, ...values)));
  const span = hi - lo;
  const zeroAt = (-lo / span) * 100;
  const clipped = cycles.filter((r) => r.cycle.ccc > hi).map((r) => r.label);

  if (rows.every((r) => Object.values(r.values).every((v) => v == null))) {
    return <PeriodEmpty what="working-capital figures" bucket={bucket} latest={latest} onJump={onJump} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Every line of the sheet's §5, in the sheet's own order, so each group adds up to its Total. */}
      <WcTable title="Current assets" groups={[{ title: "Current Assets", cols: ASSET_COLS }]} rows={rows} totalled={totalled}
        sharedAsAt={sharedAsAt} colTotal={colTotal}
        footer="Cash & Bank, Inventory, Debtors, Advance from Debtors and Other Current Assets add up to the Total. A negative figure is how the sheet records an overdraft or an advance taken." />
      <WcTable title="Current liabilities and net working capital"
        groups={[{ title: "Current Liabilities", cols: LIAB_COLS }, { title: "Position", cols: POSITION_COLS }]}
        rows={rows} totalled={totalled} sharedAsAt={sharedAsAt} colTotal={colTotal}
        footer={<>Creditors, Advance to Vendors (negative — paid ahead of the bill), GST and Salary payables and Other Current Liabilities add up to the
          Total. Net Working Capital = Current Assets − Current Liabilities. Cash Credit Used is the bank limit drawn, shown alongside — it is not added in.</>} />
      {totalled.length > 0 && skipped > 0 && (
        <p className="text-[11px] text-gray-500 -mt-2 px-1">
          The Totals leave out {skipped} {skipped === 1 ? "company" : "companies"} that did not report Current Assets, Current
          Liabilities and Net Working Capital for {bucket}, so they satisfy Net Working Capital = Current Assets − Current Liabilities.
        </p>
      )}

      {rows.some((r) => AGING_PAIRS.some(([, lt, gt]) => r.values[lt] != null || r.values[gt] != null)) && (
        <TableCard footer="From the sheet's Working Capital Aging block: how much of each balance is younger or older than 90 days. The % is the share over 90 days — stock or receivables that old, or bills that long unpaid, deserve a look.">
          <thead>
            <tr className="bg-[#FAF7F1]">
              <th />
              {AGING_PAIRS.map(([title]) => (
                <th key={title} colSpan={2} className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-600 text-center border-b border-[#EAE3D6]">{title}</th>
              ))}
            </tr>
            <tr className="border-b border-[#EAE3D6] bg-[#FAF7F1]">
              <Th align="left">Company</Th>
              {AGING_PAIRS.map(([title]) => (<Fragment key={title}><Th>&lt; 90 days</Th><Th>&gt; 90 days</Th></Fragment>))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={rowBg(i)}>
                <CompanyTd label={r.label} rollup={r.rollup} />
                {AGING_PAIRS.map(([title, lt, gt]) => (
                  <Fragment key={title}>
                    <MoneyTd value={r.values[lt]} />
                    <MoneyTd value={r.values[gt]} sub={overShare(r.values[lt], r.values[gt])} />
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
          {totalled.length > 0 && (
            <tfoot>
              <tr className={TOTAL_ROW}>
                <TotalLabelTd count={totalled.length} excluded={rows.filter((r) => r.rollup).length} />
                {AGING_PAIRS.map(([title, lt, gt]) => {
                  const a = colTotal(lt), b = colTotal(gt);
                  return (
                    <Fragment key={title}>
                      <TotalMoneyTd {...a} of={totalled.length} />
                      <TotalMoneyTd {...b} of={totalled.length} sub={overShare(a.value, b.value)} />
                    </Fragment>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </TableCard>
      )}

      <Card title="Cash conversion cycle by company"
        note={`Days cash is tied up in ${bucket}: inventory days + receivable days − payable days. Shorter is better.`}>
        {cycles.length === 0 ? (
          <div className="text-[12px] text-gray-500 py-4">No company has inventory, receivable and payable days for {bucket}.</div>
        ) : (
          <div className="relative flex flex-col gap-3 mt-1">
            {cycles.map((r) => {
              const { dio, dso, dpo, ccc } = r.cycle;
              const status = cccStatus(ccc);
              const shown = Math.min(ccc, hi);
              const left = ccc >= 0 ? zeroAt : ((ccc - lo) / span) * 100;
              const width = (Math.abs(shown) / span) * 100;
              return (
                <BarRow key={r.id} name={r.label} value={`${ccc > hi ? "› " : ""}${days(ccc)}`}
                  hover={
                    <TipBox title={`${r.label} · ${days(ccc)}`}>
                      <div className="text-gray-600 tabular-nums">Inventory {days(dio)}</div>
                      <div className="text-gray-600 tabular-nums">+ Receivables {days(dso)}</div>
                      <div className="text-gray-600 tabular-nums">− Payables {days(dpo)}</div>
                      <div className="mt-1 font-semibold" style={{ color: RAG[status].c }}>{RAG[status].t}</div>
                    </TipBox>
                  }>
                  <div className="relative h-3 rounded-full bg-[#F3EEE4]">
                    {lo < 0 && <div className="absolute top-[-3px] bottom-[-3px] w-px bg-gray-400" style={{ left: `${zeroAt}%` }} />}
                    <div className={`absolute top-0 h-3 ${ccc > hi ? "rounded-l-full" : "rounded-full"}`}
                      style={{ left: `${left}%`, width: `${Math.max(width, 0.6)}%`, background: RAG[status].c }} />
                  </div>
                </BarRow>
              );
            })}
          </div>
        )}
        <p className="text-[11px] leading-relaxed text-gray-500 mt-4">
          How long cash sits in stock and with customers before it comes back, net of the credit suppliers give — from each
          company's turnover-day ratios{view !== "monthly" ? ", worked out for the whole period" : ""}. Below zero, suppliers
          fund the whole cycle.{" "}
          <span style={{ color: RAG.good.c }} className="font-semibold">≤ 60 days Healthy</span> ·{" "}
          <span style={{ color: RAG.warn.c }} className="font-semibold">61–90 Watch</span> ·{" "}
          <span style={{ color: RAG.bad.c }} className="font-semibold">over 90 Concern</span>.
          {clipped.length > 0 && ` ${clipped.join(", ")} ${clipped.length > 1 ? "run" : "runs"} off the scale (›).`}
          {noCycle.length > 0 && ` No turnover days for ${bucket}: ${noCycle.join(", ")}.`}
        </p>
      </Card>
    </div>
  );
}

type WcRow = { id: string; label: string; rollup: boolean; values: Record<WcKey, number | null>; asAt: string | null };

/** The share of a balance that is over 90 days old, as "12.3% over 90". */
function overShare(lt: number | null, gt: number | null): string | null {
  if (lt == null || gt == null || lt + gt <= 0) return null;
  const p = (gt / (lt + gt)) * 100;
  return `${Math.abs(p) < 0.05 ? "0.0" : p.toFixed(1)}% over 90`;
}

/** One block of §5 as a table: company rows, then a Total over the companies that reported all of CA, CL and NWC. */
function WcTable({ title, groups, rows, totalled, sharedAsAt, colTotal, footer }: {
  title: string;
  groups: { title: string; cols: [WcKey, string][] }[];
  rows: WcRow[]; totalled: WcRow[]; sharedAsAt: string | null;
  colTotal: (k: WcKey) => { value: number | null; n: number };
  footer: ReactNode;
}) {
  const all = groups.flatMap((g) => g.cols);
  return (
    <TableCard footer={<>{sharedAsAt ? `As at ${asAtText(sharedAsAt)}. ` : "At each company's last reported month in the period. "}{footer}</>}>
      <thead>
        <tr className="bg-[#FAF7F1]">
          <th className="px-4 pt-3 text-left text-[11px] font-bold text-gray-700 whitespace-nowrap">{title}</th>
          {groups.map((g) => (
            <th key={g.title} colSpan={g.cols.length} className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-600 text-center border-b border-[#EAE3D6]">{g.title}</th>
          ))}
          {!sharedAsAt && <th />}
        </tr>
        <tr className="border-b border-[#EAE3D6] bg-[#FAF7F1]">
          <Th align="left">Company</Th>
          {all.map(([k, l]) => <Th key={k}>{l}</Th>)}
          {!sharedAsAt && <Th align="left">As at</Th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id} className={rowBg(i)}>
            <CompanyTd label={r.label} rollup={r.rollup} />
            {all.map(([k]) => <MoneyTd key={k} value={r.values[k]} />)}
            {!sharedAsAt && <td className="px-4 py-3 text-left text-[12px] font-medium text-gray-500 whitespace-nowrap">{asAtText(r.asAt)}</td>}
          </tr>
        ))}
      </tbody>
      {totalled.length > 0 && (
        <tfoot>
          <tr className={TOTAL_ROW}>
            <TotalLabelTd count={totalled.length} excluded={rows.filter((r) => r.rollup).length} />
            {all.map(([k]) => <TotalMoneyTd key={k} {...colTotal(k)} of={totalled.length} />)}
            {!sharedAsAt && <td />}
          </tr>
        </tfoot>
      )}
    </TableCard>
  );
}
