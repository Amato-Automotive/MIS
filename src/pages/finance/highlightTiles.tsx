// Parts of the KPI cards shared by a company's Highlights and the All Companies Overview,
// so both pages lay their cards out the same way.
import type { ReactNode } from "react";
import { Sparkline } from "./dashboardKit";
import { DANGER_COLOR, SUCCESS_COLOR, formatINR } from "./format";
import { fmtMoney, type ConsolidatedCompany } from "./all-companies/shared";

// ── Accumulated (financial year to date) ─────────────────────────────────────
export interface Accumulated { value: number; from: string; to: string; name: string; running: number[]; lastYear: number | null }

/** The financial year to date starts on 1 April (Indian financial year, April to March). */
export function windowStart(end: string): { from: string; name: string } {
  const y = Number(end.slice(0, 4)), m = Number(end.slice(5, 7));
  const fy = m >= 4 ? y : y - 1;
  return { from: `${fy}-04-01`, name: `FY ${String(fy).slice(2)}-${String(fy + 1).slice(2)}` };
}

/** Sum of the monthly figures from 1 April up to `end` (the picked period's last month): the year so far, whatever View is on. */
export function accumulated(series: ConsolidatedCompany["pl"]["sales"], end: string | null): Accumulated | null {
  if (!end) return null;
  const within = (to: string) => {
    const { from, name } = windowStart(to);
    return { name, pts: series.filter((p) => p.period_type === "monthly" && p.amount != null && p.period_end_date >= from && p.period_end_date <= to)
      .sort((a, b) => a.period_end_date.localeCompare(b.period_end_date)) };
  };
  const { name, pts } = within(end);
  if (pts.length === 0) return null;
  let run = 0;
  const running = pts.map((p) => (run += p.amount as number));
  // The same stretch of the year before, to say whether the year is ahead or behind.
  const prior = within(`${Number(end.slice(0, 4)) - 1}${end.slice(4)}`).pts;
  return {
    value: run, from: pts[0].period_end_date, to: pts[pts.length - 1].period_end_date, name, running,
    lastYear: prior.length === pts.length ? prior.reduce((t, p) => t + (p.amount as number), 0) : null,
  };
}


export const monthYear = (iso: string, withYear: boolean) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });


// ── KPI card parts: one layout for all six cards, so labels, figures, changes and lists line up across the row ──

/** A card: coloured strip, label (with an optional chip at the right), optional sub-line, then its content. */
export function Tile({ accent, label, chip, sub, children }: { accent: string; label: string; chip?: ReactNode; sub?: string; children: ReactNode }) {
  return (
    <div className="relative bg-white border border-[#EAE3D6] rounded-2xl p-4 overflow-hidden flex flex-col">
      <div className="absolute top-0 left-0 w-full h-[3px]" style={{ background: accent }} />
      <Label chip={chip} strong>{label}</Label>
      {sub && <div className="text-[11px] text-gray-500 -mt-0.5 mb-1 leading-snug">{sub}</div>}
      {children}
    </div>
  );
}

export function Label({ children, chip, strong = false }: { children: ReactNode; chip?: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-2 min-h-[20px]">
      <span className={`text-[10px] font-bold uppercase tracking-wider leading-snug ${strong ? "text-gray-500" : "text-gray-400"}`}>{children}</span>
      {chip}
    </div>
  );
}

export function Chip({ children, bg, fg, title }: { children: ReactNode; bg: string; fg: string; title?: string }) {
  return <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-md whitespace-nowrap" style={{ background: bg, color: fg }} title={title}>{children}</span>;
}

/** The card's figure, with its sparkline at the right on the same line. */
export function Figure({ value, text, spark, color, tone }: { value?: number | null; text?: string; spark?: number[]; color?: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-x-2 gap-y-1 flex-wrap">
      <span className="text-[22px] font-bold tracking-tight leading-tight whitespace-nowrap" style={{ color: tone ?? "#1F2937" }}
        title={value != null ? formatINR(value) : undefined}>{text ?? fmtMoney(value ?? null)}</span>
      {spark && spark.length > 1 && <span className="shrink-0"><Sparkline values={spark} width={60} height={24} color={color} /></span>}
    </div>
  );
}

/** The change on the previous period, on one line. */
export function Change({ d, unit, vs }: { d: number | null; unit: "%" | " pts"; vs: string | null }) {
  if (d == null) return <div className="text-[11px] text-gray-400 mt-0.5 whitespace-nowrap">no earlier period</div>;
  return (
    <div className="text-[11px] font-semibold mt-0.5 leading-snug" style={{ color: d >= 0 ? SUCCESS_COLOR : DANGER_COLOR }}>
      <span className="whitespace-nowrap">{d >= 0 ? "▲" : "▼"} {Math.abs(d).toFixed(1)}{unit}</span>
      {vs && <> <span className="text-gray-500 font-medium whitespace-nowrap">vs {vs}</span></>}
    </div>
  );
}

export function Divider() {
  return <div className="my-2.5 border-t border-[#F3EEE4]" />;
}

/** Name on the left, amount on the right — the same list style in every card. */
export function Rows({ rows }: { rows: { label: string; full?: string; value?: number | null; text?: string; chip?: ReactNode }[] }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <div key={r.label} className="flex items-start justify-between gap-2 text-[12px] leading-snug" title={r.full}>
          <dt className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 min-w-0 text-gray-500"><span>{r.label}</span>{r.chip}</dt>
          <dd className="font-semibold tabular-nums text-gray-800 whitespace-nowrap" title={r.value != null ? formatINR(r.value) : undefined}>
            {r.text ?? fmtMoney(r.value ?? null)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** PAT's chips: its margin as a plain % of Sales, then the margin's classification as its own label. */
export function patChip(margin: number | null, band: { label: string; bg: string; fg: string } | null): ReactNode {
  if (margin == null) return null;
  return (
    <span className="flex items-center gap-1 flex-wrap justify-end">
      <Chip bg="#eb683422" fg="#9A3412" title="PAT margin (share of Sales)">{(margin * 100).toFixed(1)}%</Chip>
      {band && <Chip bg={band.bg} fg={band.fg} title="Classification">{band.label}</Chip>}
    </span>
  );
}
