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
// Dates may be typed as text ("Nov Third Week"); readDay turns those into a day.
// No date we can read is `unknown`, never green.
import type { HealthLevel } from "../export/shared";

/** status is free text — no fixed enum. These are just common suggestions for the datalist. */
export const STATUS_SUGGESTIONS = ["Sample Submitted", "Sample Development", "Feedback Awaited",
  "Under Approval", "Converted", "Closed", "On Hold"];

export const FINAL_STATUSES = ["Open", "Converted", "Closed", "On Hold"];

/** One of AutoForm's group companies (RP, SRN, YS). */
export interface Company { id: string; name: string; sort_order: number; clients: number; projects: number; has_sheet: boolean; source_id: string | null;
  /** Logins that run this company. Only managers are told. */
  heads: { id: string; name: string; email: string; role?: string }[]; }

/** What the API tells the page about this user's access level. */
export interface Scope {
  all: boolean;           // sees every company (manager or viewer)
  viewer: boolean;        // read-only
  manager: boolean;       // runs everything and sets each company's management
  can_manage: boolean;    // manager or company head: gets the Clients & People tab
  company_admin: boolean; // on the management of the companies below
  companies: string[];    // ids of the companies they head
  person: string | null;  // the responsible person this login is, if any
  clients: string[] | null; // clients they can open or add projects for; null = all
}

export interface ProjectRow {
  client: string; project: string; activity: string | null; type: string | null;
  status: string | null; timeline: string | null; owner: string | null;
  remarks: string | null; closure: string | null; final: string | null;
  // Set on rows from the API; absent on the preview's sample rows.
  id?: string; can_edit?: boolean; can_delete?: boolean; imported?: boolean; sample?: boolean; updated_at?: string | null; updated_by_name?: string | null;
}
export interface Reason { text: string; level: HealthLevel }
export interface Judged extends ProjectRow { health: HealthLevel; reasons: Reason[]; done: boolean }

export const THRESHOLDS = { dueSoon: 7, overdueRisk: 1, overdueCritical: 15, closureSoon: 30 };
const RANK: Record<string, number> = { critical: 0, at_risk: 1, watch: 2, on_track: 3 };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const YEAR = "(?:[\\s',’-]*(\\d{4}|(?<=['’-])\\d{2}))?";   // two digits need a mark: "Dec 17" may be a day
const PART = "(first|1st|second|2nd|third|3rd|fourth|4th|last|mid|end)(?:\\s+week)?";
const MONTH_FIRST = new RegExp(`^${MONTH}${YEAR}(?:\\s+${PART})?$`);          // Jan'26 · Dec 3rd Week · Nov'26 last week
const PART_FIRST = new RegExp(`^${PART}(?:\\s+of)?\\s+${MONTH}${YEAR}$`);      // Third week of Nov
const DAY_FIRST = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH}${YEAR}$`); // 17th Dec 2026
const PART_DAY: Record<string, number> = { first: 7, "1st": 7, second: 14, "2nd": 14, mid: 15, third: 21, "3rd": 21, fourth: 28, "4th": 28 };

/** The last day a typed date allows, or null when it names no date ("TBC").
 *  "Nov Third Week" is 21 Nov; "Jan'26" and "Nov End" are the month's last day.
 *  With no year typed, it takes the year that lands nearest `near`: the day the
 *  row was last saved, so an old "Dec End" does not roll on to next December. */
export function readDay(v: string | null | undefined, near: Date): Date | null {
  const s = (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const real = (y: number, m: number, d: number) => {
    const out = new Date(y, m, d);
    return out.getMonth() === m && out.getDate() === d ? out : null;   // rejects 31 Feb
  };
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return real(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);                  // day first, as typed in India
  if (m) return real(+m[3], +m[2] - 1, +m[1]);

  let mon: string, year: string | undefined, part: string | undefined, dayNo: number | undefined;
  if ((m = s.match(DAY_FIRST))) { dayNo = +m[1]; mon = m[2]; year = m[3]; }
  else if ((m = s.match(MONTH_FIRST))) { mon = m[1]; year = m[2]; part = m[3]; }
  else if ((m = s.match(PART_FIRST))) { part = m[1]; mon = m[2]; year = m[3]; }
  else return null;
  const month = MONTHS.indexOf(mon.slice(0, 3));
  const inYear = (y: number) =>
    real(y, month, dayNo ?? PART_DAY[part ?? ""] ?? new Date(y, month + 1, 0).getDate());
  if (year) return inYear(year.length === 2 ? 2000 + +year : +year);
  const gap = (d: Date) => Math.abs(d.getTime() - near.getTime());
  return [-1, 0, 1].map((o) => inYear(near.getFullYear() + o)).filter((d): d is Date => d !== null)
    .sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

/** Days from today to one of the row's dates; null when it names no date. */
export const dayDiff = (row: ProjectRow, field: "timeline" | "closure", today: Date): number | null => {
  const d = readDay(row[field], row.updated_at ? new Date(row.updated_at) : today);
  return d && Math.round((d.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function judge(row: ProjectRow, today: Date): Judged {
  const statusLower = (row.status ?? "").toLowerCase();
  const done = statusLower === "completed" || statusLower === "converted" || statusLower === "closed"
    || (row.final ?? "").toLowerCase() === "converted" || (row.final ?? "").toLowerCase() === "closed";
  if (done) return { ...row, health: "on_track", reasons: [{ text: row.final ?? row.status ?? "Done", level: "on_track" }], done: true };
  if (statusLower === "on hold") return { ...row, health: "parked", reasons: [{ text: "On hold — not judged", level: "parked" }], done: false };

  const reasons: Reason[] = [];
  const next = dayDiff(row, "timeline", today), close = dayDiff(row, "closure", today);
  if (next !== null) {
    if (next <= -THRESHOLDS.overdueCritical) reasons.push({ level: "critical", text: `Next step ${plural(-next, "day")} overdue` });
    else if (next <= -THRESHOLDS.overdueRisk) reasons.push({ level: "at_risk", text: `Next step ${plural(-next, "day")} overdue` });
    else if (next <= THRESHOLDS.dueSoon) reasons.push({ level: "watch", text: next === 0 ? "Next step due today" : `Next step due in ${plural(next, "day")}` });
  }
  if (close !== null) {
    if (close < 0) reasons.push({ level: "critical", text: `Closure deadline ${plural(-close, "day")} past` });
    else if (close <= THRESHOLDS.closureSoon) reasons.push({ level: "watch", text: `Closure deadline in ${plural(close, "day")}` });
  }
  // A typed "Delayed" is the team's own word; honour it even if the dates look fine.
  if (row.status === "Delayed" && !reasons.some((r) => r.level === "critical" || r.level === "at_risk"))
    reasons.push({ level: "at_risk", text: "Marked Delayed by the team" });

  if (reasons.length) {
    const worst = reasons.reduce((a, b) => (RANK[a.level] <= RANK[b.level] ? a : b)).level;
    return { ...row, health: worst, reasons, done: false };
  }
  if (next === null && close === null) return { ...row, health: "unknown", done: false, reasons: [{ level: "unknown",
    text: row.timeline || row.closure ? `No clear date yet (${row.timeline ?? row.closure}) — cannot judge` : "No dates set — cannot judge" }] };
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
  const buckets = [{ label: "Overdue", count: 0, overdue: true },
    ...Array.from({ length: weeks }, (_, i) => ({ label: i === 0 ? "This week" : `+${i}w`, count: 0, overdue: false }))];
  let later = 0;
  rows.filter((r) => !r.done && r.health !== "parked" && r.timeline).forEach((r) => {
    const d = dayDiff(r, "timeline", today);
    if (d === null) return;   // free text such as "TBC" has no week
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
  company_id: string | null;
  user_id: string | null; user_name: string | null; user_email: string | null; client_ids: string[];
}
/** The people named in a Responsibility cell ("Lave/Kartik/Naresh"), as typed. */
export const namesIn = (owner: string | null) =>
  (owner ?? "").split(/[/,&]/).map((n) => n.trim().replace(/\s+/g, " ")).filter(Boolean);
const nameKey = (n: string) => n.toLowerCase().replace(/^(mr|mrs|ms|dr)\.?\s+/, "");
/** Names used on these projects that nobody on the list has, most used first. */
export function namesNotListed(rows: ProjectRow[], listed: string[]): { name: string; projects: number }[] {
  const known = new Set(listed.map(nameKey));
  const out = new Map<string, { name: string; projects: number }>();
  rows.forEach((r) => new Map(namesIn(r.owner).map((n) => [nameKey(n), n])).forEach((name, key) => {
    if (known.has(key)) return;
    const seen = out.get(key) ?? out.set(key, { name, projects: 0 }).get(key)!;
    seen.projects++;
  }));
  return [...out.values()].sort((a, b) => b.projects - a.projects || a.name.localeCompare(b.name));
}

export interface UserOption { id: string; name: string; email: string; role: string }

/** "318 days overdue", "due today", "in 6 days" — or null when the cell names no date. */
export function dueLabel(days: number | null): { text: string; late: boolean } | null {
  if (days === null) return null;
  if (days < 0) return { text: `${-days} day${days === -1 ? "" : "s"} overdue`, late: true };
  if (days === 0) return { text: "due today", late: false };
  return { text: `in ${days} day${days === 1 ? "" : "s"}`, late: false };
}
