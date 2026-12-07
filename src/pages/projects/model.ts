// Projects — the pure part: what a row is and how urgent it is.
//
// One traffic light per project, the same six levels and colours as Export's
// lead health (export/shared HEALTH) so a red here means what a red means there.
// The level is DERIVED from dates; the typed status only overrides where a person
// knows something the dates cannot (On Hold, Completed).
//
//   clock                    watch (yellow)   at risk (amber)    critical (red)
//   Timeline (next step)     due in ≤ 7 days  1–14 days overdue  15+ days overdue
//   Closure deadline         due in ≤ 30 days —                  any day past
//
// A project takes the WORST of its clocks and keeps every reason.
// No date and not yet started is `unknown`, never green.
import type { HealthLevel } from "../export/shared";

/** status is free text — no fixed enum. These are just common suggestions for the datalist. */
export const STATUS_SUGGESTIONS = ["Sample Submitted", "Sample Development", "Feedback Awaited",
  "Under Approval", "Converted", "Closed", "On Hold"];

export const FINAL_STATUSES = ["Open", "Converted", "Closed", "On Hold"];

/** One of AutoForm's group companies (RP, SRN, YS). */
export interface Company { id: string; name: string; sort_order: number; clients: number; projects: number; has_sheet: boolean; source_id: string | null; }

/** What the API tells the page about this user's access level. */
export interface Scope {
  all: boolean;           // true  = sees all data
  viewer: boolean;        // true  = read-only (Reenu Singh, Siddharth Gandhi)
  company_admin: boolean; // true  = admin of specific companies
  companies: string[];    // company IDs they admin (empty when all=true or viewer)
  person: string | null;  // name of the linked responsible person, if any
  clients: string[] | null; // client names for per-person scope
}

export interface ProjectRow {
  client: string; project: string; activity: string | null; type: string | null;
  status: string | null; timeline: string | null; owner: string | null;
  remarks: string | null; closure: string | null; final: string | null;
  // Set on rows from the API; absent on the preview's sample rows.
  id?: string; imported?: boolean; sample?: boolean; updated_at?: string | null; updated_by_name?: string | null;
}
export interface Reason { text: string; level: HealthLevel }
export interface Judged extends ProjectRow { health: HealthLevel; reasons: Reason[]; done: boolean }

export const THRESHOLDS = { dueSoon: 7, overdueRisk: 1, overdueCritical: 15, closureSoon: 30 };
const RANK: Record<string, number> = { critical: 0, at_risk: 1, watch: 2, on_track: 3 };

/** Returns day diff only for YYYY-MM-DD strings; returns null for free-text values. */
const dayDiff = (v: string, today: Date): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return Math.round((Date.parse(v + "T00:00:00") - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function judge(row: ProjectRow, today: Date): Judged {
  const statusLower = (row.status ?? "").toLowerCase();
  const done = statusLower === "completed" || statusLower === "converted" || statusLower === "closed"
    || (row.final ?? "").toLowerCase() === "converted" || (row.final ?? "").toLowerCase() === "closed";
  if (done) return { ...row, health: "on_track", reasons: [{ text: row.final ?? row.status ?? "Done", level: "on_track" }], done: true };
  if (statusLower === "on hold") return { ...row, health: "parked", reasons: [{ text: "On hold — not judged", level: "parked" }], done: false };

  const reasons: Reason[] = [];
  if (row.timeline) {
    const d = dayDiff(row.timeline, today);
    if (d !== null) {
      if (d <= -THRESHOLDS.overdueCritical) reasons.push({ level: "critical", text: `Next step ${plural(-d, "day")} overdue` });
      else if (d <= -THRESHOLDS.overdueRisk) reasons.push({ level: "at_risk", text: `Next step ${plural(-d, "day")} overdue` });
      else if (d <= THRESHOLDS.dueSoon) reasons.push({ level: "watch", text: d === 0 ? "Next step due today" : `Next step due in ${plural(d, "day")}` });
    }
  }
  if (row.closure) {
    const d = dayDiff(row.closure, today);
    if (d !== null) {
      if (d < 0) reasons.push({ level: "critical", text: `Closure deadline ${plural(-d, "day")} past` });
      else if (d <= THRESHOLDS.closureSoon) reasons.push({ level: "watch", text: `Closure deadline in ${plural(d, "day")}` });
    }
  }
  // A typed "Delayed" is the team's own word; honour it even if the dates look fine.
  if (row.status === "Delayed" && !reasons.some((r) => r.level === "critical" || r.level === "at_risk"))
    reasons.push({ level: "at_risk", text: "Marked Delayed by the team" });

  if (reasons.length) {
    const worst = reasons.reduce((a, b) => (RANK[a.level] <= RANK[b.level] ? a : b)).level;
    return { ...row, health: worst, reasons, done: false };
  }
  if (!row.timeline && !row.closure) return { ...row, health: "unknown", reasons: [{ text: "No dates set — cannot judge", level: "unknown" }], done: false };
  if (row.status === "Not Started" && !row.timeline) return { ...row, health: "unknown", reasons: [{ text: "Not started, no next step date", level: "unknown" }], done: false };
  return { ...row, health: "on_track", reasons: [{ text: "Nothing overdue or due soon", level: "on_track" }], done: false };
}

export const judgeAll = (rows: ProjectRow[], today: Date) => rows.map((r) => judge(r, today));

export type Counts = Record<HealthLevel, number>;
export const emptyCounts = (): Counts => ({ critical: 0, at_risk: 0, watch: 0, on_track: 0, parked: 0, unknown: 0 });
export function countBy(rows: Judged[]): Counts {
  const c = emptyCounts();
  rows.forEach((r) => { if (!r.done) c[r.health]++; });
  return c;
}
export function groupBy(rows: Judged[], key: (r: Judged) => string | null) {
  const m = new Map<string, Judged[]>();
  rows.forEach((r) => { const k = key(r) ?? "Not set"; (m.get(k) ?? m.set(k, []).get(k)!).push(r); });
  return [...m.entries()].map(([k, v]) => ({ key: k, rows: v, open: v.filter((x) => !x.done).length,
    done: v.filter((x) => x.done).length, counts: countBy(v) }));
}
export const worstFirst = (a: Judged, b: Judged) =>
  (RANK[a.health] ?? 9) - (RANK[b.health] ?? 9) || (a.timeline ?? "9").localeCompare(b.timeline ?? "9");

// ── Portfolio figures for the overview ────────────────────────────────────────
export interface Portfolio {
  total: number; open: number; done: number; donePct: number;
  needAction: number; dueSoon: number; overdue: number;
}
export function portfolio(rows: Judged[]): Portfolio {
  const open = rows.filter((r) => !r.done);
  const c = countBy(rows);
  // Only a real clock reason counts — the on-track reason is the sentence
  // "Nothing overdue or due soon" and must not match its own keyword.
  const overdue = open.filter((r) => r.reasons.some((x) =>
    (x.level === "critical" || x.level === "at_risk") && /overdue|past/.test(x.text))).length;
  return { total: rows.length, open: open.length, done: rows.length - open.length,
    donePct: rows.length ? Math.round(((rows.length - open.length) / rows.length) * 100) : 0,
    needAction: c.critical + c.at_risk, dueSoon: c.watch, overdue };
}

/** Next-step dates bucketed by week: one "Overdue" bucket, then `weeks` weeks ahead.
 *  Completed and on-hold projects are left out — their dates no longer call for action. */
export function dueByWeek(rows: Judged[], today: Date, weeks = 8) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const buckets = [{ label: "Overdue", count: 0, overdue: true },
    ...Array.from({ length: weeks }, (_, i) => ({ label: i === 0 ? "This week" : `+${i}w`, count: 0, overdue: false }))];
  let later = 0;
  rows.filter((r) => !r.done && r.health !== "parked" && r.timeline).forEach((r) => {
    const d = Math.round((Date.parse(r.timeline + "T00:00:00") - start) / 86400000);
    if (d < 0) buckets[0].count++;
    else if (Math.floor(d / 7) < weeks) buckets[1 + Math.floor(d / 7)].count++;
    else later++;
  });
  return { buckets, later };
}

/** Plain-English findings, worst first, written from the numbers rather than typed. */
export function takeaways(rows: Judged[]): string[] {
  const open = rows.filter((r) => !r.done);
  if (!open.length) return ["Every project in this selection is completed."];
  const out: string[] = [];
  const red = open.filter((r) => r.health === "critical").sort(worstFirst);
  if (red[0]) out.push(`${red[0].client} · ${red[0].project} needs attention first: ${red[0].reasons.filter((x) => x.level === "critical").map((x) => x.text.toLowerCase()).join(", ") || red[0].reasons[0].text.toLowerCase()}.`);
  const byClient = groupBy(open, (r) => r.client).sort((a, b) =>
    (b.counts.critical + b.counts.at_risk) - (a.counts.critical + a.counts.at_risk));
  if (byClient[0] && byClient[0].counts.critical + byClient[0].counts.at_risk > 0)
    out.push(`${byClient[0].key} carries the most risk — ${byClient[0].counts.critical + byClient[0].counts.at_risk} of its ${byClient[0].open} open projects are red or amber.`);
  const byOwner = groupBy(open.filter((r) => r.owner), (r) => r.owner)
    .sort((a, b) => (b.counts.critical + b.counts.at_risk) - (a.counts.critical + a.counts.at_risk));
  if (byOwner[0] && byOwner[0].counts.critical + byOwner[0].counts.at_risk > 1)
    out.push(`${byOwner[0].key} holds ${byOwner[0].counts.critical + byOwner[0].counts.at_risk} of the projects needing action — check their workload.`);
  const soon = open.filter((r) => r.health === "watch").length;
  if (soon) out.push(`${soon} more ${soon === 1 ? "project falls" : "projects fall"} due within the next week — still time to act.`);
  if (!out.length) out.push("No project is overdue or due soon. Everything that can be judged is on track.");
  return out.slice(0, 4);
}

// ── Masters (pick-lists kept by the portal) ───────────────────────────────────
export interface ClientMaster { id: string; name: string; sort_order: number; projects: number; company_id: string | null; company_name: string | null; }
export interface OwnerMaster {
  id: string; name: string; phone: string | null; email: string | null; projects: number;
  user_id: string | null; user_name: string | null; user_email: string | null; client_ids: string[];
}
export interface UserOption { id: string; name: string; email: string; role: string }
