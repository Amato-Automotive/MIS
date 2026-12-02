// Net working capital as a series. The sheet's own "Net working capital" line is used
// when it has one; a company whose sheet lacks that line gets current assets minus
// current liabilities for each period where it reports both — the same definition.
import type { TimelineInput } from "./dashboardKit";

type Wc = { nwc?: TimelineInput[]; current_assets?: TimelineInput[]; current_liabilities?: TimelineInput[] } | null | undefined;

export function nwcSeries(wc: Wc): TimelineInput[] {
  if (!wc) return [];
  if (wc.nwc && wc.nwc.length > 0) return wc.nwc;
  const key = (p: TimelineInput) => `${p.period_type}|${p.period_end_date}`;
  const cl = new Map((wc.current_liabilities ?? []).map((p) => [key(p), p.amount]));
  return (wc.current_assets ?? []).flatMap((p) => {
    const l = cl.get(key(p));
    return l == null || p.amount == null ? [] : [{ ...p, amount: p.amount - l }];
  });
}
