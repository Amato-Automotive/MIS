// Projects — client project tracker, laid out like Export (overview first:
// what needs doing, worst first, and why each project is the colour it is).
// Rows come in as props so the same page can be fed by the preview's sample
// data now and by a synced sheet later.
//
// Every chart and number carries a one-line "how to read this", because a
// dashboard that needs explaining out loud is a dashboard people stop opening.
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertOctagon, AlertTriangle, Eye, CheckCircle2, PauseCircle, HelpCircle, Search,
  FolderKanban, ListChecks, Flame, CalendarClock, ChevronDown, Lightbulb, Info, Pencil, Trash2,
} from "lucide-react";
import {
  ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LabelList,
} from "recharts";
import Select from "@/components/ui/Select";
import { FilterBar, ClearFilters } from "@/components/ui/FilterBar";
import { StatCard, KPI, Panel, HEALTH, HEALTH_ORDER, HealthPill, HealthBar, fmtDay, plural, CHART_LABEL, type HealthLevel } from "../export/shared";
import {
  judgeAll, countBy, groupBy, worstFirst, portfolio, dueByWeek, takeaways, THRESHOLDS,
  type ProjectRow, type Judged,
} from "./model";

type TabId = string;
const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "clients", label: "Clients" }, { id: "projects", label: "All Projects" },
  { id: "sheet", label: "Data Source Sheet" },
];
const SUBTITLES: Record<string, string> = {
  overview: "Portfolio health at a glance — what needs attention, who owns it, and what is coming up",
  clients: "Every client side by side — workload, completion and risk",
  projects: "The full project register — click a row for the reasoning behind its colour, or to edit it",
  sheet: "Connect the client projects workbook and import new rows from it",
};
const TILE: Record<HealthLevel, { icon: React.ReactNode; role: { color: string; bg: string }; sub: string }> = {
  critical: { icon: <AlertOctagon size={18} />, role: KPI.danger, sub: "a date is well past" },
  at_risk: { icon: <AlertTriangle size={18} />, role: KPI.warning, sub: "slipping — fix before it goes red" },
  watch: { icon: <Eye size={18} />, role: KPI.caution, sub: "something falls due soon" },
  on_track: { icon: <CheckCircle2 size={18} />, role: KPI.conversion, sub: "nothing overdue or due soon" },
  parked: { icon: <PauseCircle size={18} />, role: KPI.neutral, sub: "status On Hold — not judged" },
  unknown: { icon: <HelpCircle size={18} />, role: KPI.neutral, sub: "no dates to judge by" },
};
const NOT_SET = "Not set";
interface F { client: string; type: string; status: string; owner: string; health: string; q: string }
const NONE: F = { client: "", type: "", status: "", owner: "", health: "", q: "" };
const GRID = "#f3f4f6";

const opts = (all: string, vals: (string | null)[]) =>
  [{ value: "", label: all }, ...[...new Set(vals.map((v) => v ?? NOT_SET))].sort().map((v) => ({ value: v, label: v }))];

const dayLabel = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** One line under a chart or number saying how to read it. */
function Read({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 mt-3 pt-3 border-t border-gray-100 text-[11px] leading-relaxed text-gray-500">
      <Info size={12} className="mt-0.5 shrink-0 text-gray-400" />
      <span><b className="text-gray-600">How to read this: </b>{children}</span>
    </p>
  );
}

/** Row edit/delete handlers; without them (the preview) the register is read-only. */
export interface RowActions { onEdit: (r: ProjectRow) => void; onDelete: (r: ProjectRow) => void }

/** A screen of its own (no filter bar), placed before the Data Source Sheet tab. */
export interface ExtraTab { id: string; label: string; subtitle: string; node: React.ReactNode }

/** `sheetTab` is the manager-only data-source screen; without it the tab is hidden.
 *  `actions` sits at the right of the filter bar (add / refresh / import).
 *  `viewer` hides Add/Edit/Delete buttons (Reenu Singh / Siddharth Gandhi mode).
 *  `companyFilter` renders company pill buttons above the filter bar. */
export default function ProjectsPage({ rows, today = new Date(), sample = false, sheetTab, actions, notice, rowActions, extraTabs = [], viewer = false, companyFilter }:
  { rows: ProjectRow[]; today?: Date; sample?: boolean; sheetTab?: React.ReactNode;
    actions?: React.ReactNode; notice?: React.ReactNode; rowActions?: RowActions; extraTabs?: ExtraTab[];
    viewer?: boolean; companyFilter?: React.ReactNode }) {
  const tabs = [...TABS.filter((t) => t.id !== "sheet"), ...extraTabs.map(({ id, label }) => ({ id, label })),
    ...TABS.filter((t) => t.id === "sheet" && sheetTab)];
  const [tab, setTab] = useState<TabId>("overview");
  const extra = extraTabs.find((t) => t.id === tab);
  const [f, setF] = useState<F>(NONE);
  const all = useMemo(() => judgeAll(rows, today), [rows, today]);
  const shown = useMemo(() => all.filter((r) =>
    (!f.client || r.client === f.client) && (!f.type || (r.type ?? NOT_SET) === f.type) &&
    (!f.status || r.status === f.status) && (!f.owner || (r.owner ?? NOT_SET) === f.owner) &&
    (!f.health || r.health === f.health) &&
    (!f.q || `${r.project} ${r.activity} ${r.remarks}`.toLowerCase().includes(f.q.toLowerCase()))), [all, f]);
  const drill = (p: Partial<F>) => { setF({ ...f, ...p }); setTab("projects"); };
  const set = (k: keyof F) => (v: string) => setF({ ...f, [k]: v });
  const filtered = Object.values(f).some(Boolean);

  return (
    <div className="p-6 flex flex-col gap-5 max-w-[1500px] mx-auto">
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
        className="flex items-center justify-between flex-wrap gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-x-3">
            <span className="page-title-dark">OEM DASHBOARD</span>
            <span className="page-title-orange">{(tabs.find((t) => t.id === tab) ?? tabs[0]).label.toUpperCase()}</span>
          </h1>
          <div className="flex items-center gap-2 mt-1 min-w-0">
            <div className="w-8 h-0.5 bg-gray-800 rounded shrink-0" />
            <div className="w-4 h-0.5 rounded shrink-0" style={{ background: "#f46617" }} />
            <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500 truncate">{extra?.subtitle ?? SUBTITLES[tab]}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right hidden md:block">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Status as of</p>
            <p className="text-xs font-semibold text-gray-700">{dayLabel(today)}</p>
          </div>
          {sample && <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-amber-50 text-amber-700 border border-amber-100">Sample data</span>}
          <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
            {tabs.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition-all ${tab === t.id ? "bg-white text-brand-orange shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </motion.div>

      {tab === "sheet" ? sheetTab : extra ? extra.node : (<>
      {companyFilter && (
        <div className="flex items-center gap-2 flex-wrap">{companyFilter}</div>
      )}
      <FilterBar>
        <Select value={f.client} onChange={set("client")} options={opts("All clients", all.map((r) => r.client))} placeholder="Client" />
        <Select value={f.type} onChange={set("type")} options={opts("All types", all.map((r) => r.type))} placeholder="Type" />
        <Select value={f.status} onChange={set("status")} options={opts("All statuses", all.map((r) => r.status))} placeholder="Status" />
        <Select value={f.owner} onChange={set("owner")} options={opts("All owners", all.map((r) => r.owner))} placeholder="Responsibility" />
        <Select value={f.health} onChange={set("health")} options={[{ value: "", label: "Any health" }, ...HEALTH_ORDER.map((h) => ({ value: h, label: HEALTH[h].label }))]} placeholder="Health" />
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={f.q} onChange={(e) => set("q")(e.target.value)} placeholder="Search project, activity…"
            className="pl-8 w-48 text-xs rounded-xl border border-orange-100 bg-white py-2 pr-3 outline-none focus:border-brand-orange" />
        </div>
        <ClearFilters show={filtered} onClear={() => setF(NONE)} />
        {filtered && <span className="text-[11px] text-gray-500 ml-1">Showing <b className="text-gray-700">{shown.length}</b> of {all.length}</span>}
        {actions && <div className="flex items-center gap-2 ml-auto">{actions}</div>}
      </FilterBar>

      {notice ? (
        <div className="bg-white border border-orange-100 rounded-2xl p-10 text-center text-sm text-gray-500">{notice}</div>
      ) : !shown.length ? (
        <div className="bg-white border border-orange-100 rounded-2xl p-10 text-center text-sm text-gray-500">
          No projects match this selection — <button onClick={() => setF(NONE)} className="font-semibold text-brand-orange underline underline-offset-2">clear the filters</button>.
        </div>
      ) : tab === "overview" ? <Overview rows={shown} today={today} drill={drill} />
        : tab === "clients" ? <Clients rows={shown} drill={drill} />
        : <Register rows={shown} rowActions={viewer ? undefined : rowActions} />}
      </>)}
    </div>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────

function Overview({ rows, today, drill }: { rows: Judged[]; today: Date; drill: (p: Partial<F>) => void }) {
  const open = rows.filter((r) => !r.done);
  const c = countBy(rows);
  const p = portfolio(rows);
  const notes = takeaways(rows);
  const week = dueByWeek(rows, today);
  const clients = groupBy(open, (r) => r.client);

  const donut = HEALTH_ORDER.filter((lv) => c[lv]).map((lv) => ({ lv, name: HEALTH[lv].label, value: c[lv] }));
  const stacked = clients
    .map((g) => ({ client: g.key, ...g.counts, open: g.open }))
    .sort((a, b) => (b.critical + b.at_risk) - (a.critical + a.at_risk) || b.open - a.open);

  return (
    <div className="flex flex-col gap-4">
      {/* 1 — the answer, in words */}
      <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-2">
          <Lightbulb size={15} className="text-brand-orange" />
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Key takeaways</p>
        </div>
        <ul className="flex flex-col gap-1.5">
          {notes.map((n, i) => (
            <li key={i} className="flex gap-2 text-sm text-gray-700 leading-relaxed">
              <span className="mt-2 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: i === 0 && c.critical ? HEALTH.critical.swatch : "#9ca3af" }} />
              {n}
            </li>))}
        </ul>
      </div>

      {/* 2 — the numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label="Total Projects" value={p.total} sub={`${p.open} open · ${p.done} completed`} icon={<FolderKanban size={18} />} {...KPI.reach} />
        <StatCard label="Completed" value={`${p.donePct}%`} sub={`${p.done} of ${p.total} projects`} icon={<ListChecks size={18} />} {...KPI.conversion} />
        <button onClick={() => drill({ health: "critical" })} disabled={!c.critical} className="text-left disabled:cursor-default">
          <StatCard label="Needs Action Now" value={p.needAction} sub="red + amber, open projects" icon={<Flame size={18} />} {...KPI.danger} />
        </button>
        <StatCard label="Past a Date" value={p.overdue} sub="next step or deadline missed" icon={<AlertTriangle size={18} />} {...KPI.warning} />
        <button onClick={() => drill({ health: "watch" })} disabled={!c.watch} className="text-left disabled:cursor-default">
          <StatCard label="Due This Week" value={p.dueSoon} sub="coming up in 7 days" icon={<CalendarClock size={18} />} {...KPI.caution} />
        </button>
      </div>

      {/* 3 — the shape of the portfolio */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <Panel title="Portfolio Health" sub={`${plural(open.length, "open project")} by traffic light`} className="xl:col-span-2">
          <div className="relative h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={donut} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none"
                  onClick={(d) => drill({ health: (d as unknown as { lv: string }).lv })} className="cursor-pointer">
                  {donut.map((d) => <Cell key={d.lv} fill={HEALTH[d.lv].swatch} />)}
                </Pie>
                <Tooltip formatter={(v: number, n: string) => [`${v} project${v === 1 ? "" : "s"}`, n]} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-3xl font-black text-gray-800 leading-none">{open.length}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mt-1">open</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 justify-center">
            {HEALTH_ORDER.map((lv) => c[lv] ? (
              <button key={lv} onClick={() => drill({ health: lv })} className="flex items-center gap-1.5 text-[11px] text-gray-600 hover:text-gray-900">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: HEALTH[lv].swatch }} />{HEALTH[lv].label} <b className="text-gray-800">{c[lv]}</b>
              </button>) : null)}
          </div>
          <Read>each slice is a traffic light. Red and amber are the ones to chase; grey is paused on purpose. Click a slice to list those projects.</Read>
        </Panel>

        <Panel title="Health by Client" sub="Open projects per client, split by traffic light — riskiest first" className="xl:col-span-3">
          <div style={{ height: Math.max(220, stacked.length * 34 + 30) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stacked} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
                <CartesianGrid horizontal={false} stroke={GRID} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="client" width={110} tick={{ fontSize: 11, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "#fafafa" }} />
                {HEALTH_ORDER.map((lv) => (
                  <Bar key={lv} dataKey={lv} name={HEALTH[lv].label} stackId="h" fill={HEALTH[lv].swatch}
                    onClick={(d) => drill({ client: (d as unknown as { client: string }).client, health: lv })} className="cursor-pointer" />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Read>one bar per client; its length is how many projects are open, its colours how healthy they are. A long bar with a lot of red is a client to look at first.</Read>
        </Panel>
      </div>

      {/* 4 — what is coming */}
      <Panel title="Next Steps by Week" sub="When the next step of each open project falls due — nothing is hidden behind a calendar"
        right={week.later > 0 ? <span className="text-[10px] text-gray-500">+{week.later} later than {week.buckets.length - 1} weeks</span> : undefined}>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={week.buckets} margin={{ top: 18, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v: number) => [`${v} project${v === 1 ? "" : "s"}`, "Next step due"]} cursor={{ fill: "#fafafa" }} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                {week.buckets.map((b, i) => <Cell key={i} fill={b.overdue ? HEALTH.critical.swatch : "#f46617"} />)}
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fontWeight: 700, fill: CHART_LABEL }} formatter={(v: number) => (v ? v : "")} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Read>the red bar is next steps already past their date; each orange bar is a week ahead. A tall red bar means work has slipped; a tall bar this week means a busy few days.</Read>
      </Panel>

      {/* 5 — the work */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <List level="critical" title="Act Now" rows={open} empty="Nothing is red. No project has a date well past." />
        <List level="at_risk" title="At Risk" rows={open} empty="Nothing is amber." />
        <List level="watch" title="Coming Up" rows={open} empty="Nothing falls due in the next week." />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Who Holds the Red" sub="Open projects per owner, coloured by health — click a name to see their list">
          <Split groups={groupBy(open, (r) => r.owner)} onPick={(k) => drill({ owner: k })} />
          <Read>each row is a person. A mostly-red bar means that person is carrying risk — it can mean they are overloaded, not that they are slow.</Read>
        </Panel>
        <Panel title="Open Projects by Type" sub="What kind of work is in flight — click a type to see it">
          <Split groups={groupBy(open, (r) => r.type)} onPick={(k) => drill({ type: k })} />
          <Read>shows where effort is concentrated, and which kinds of work are the ones slipping.</Read>
        </Panel>
      </div>

      <RuleCard />
    </div>
  );
}

function RuleCard() {
  const [shut, setShut] = useState(true);
  return (
    <div className="bg-white border border-orange-100 rounded-2xl shadow-sm">
      <button onClick={() => setShut(!shut)} className="w-full flex items-center justify-between px-5 py-3 text-left">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-500">How a project gets its colour</span>
        <ChevronDown size={16} className={`text-gray-400 transition-transform ${shut ? "" : "rotate-180"}`} />
      </button>
      {!shut && (
        <div className="px-5 pb-5">
          <table className="w-full text-xs mb-3">
            <thead><tr className="text-left text-[10px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
              <th className="py-1.5 font-bold">Date checked</th><th className="font-bold">Watch (yellow)</th><th className="font-bold">At risk (amber)</th><th className="font-bold">Act now (red)</th></tr></thead>
            <tbody className="text-gray-600">
              <tr className="border-b border-gray-50"><td className="py-1.5 font-semibold text-gray-700">Next step (Timeline)</td>
                <td>due within {THRESHOLDS.dueSoon} days</td><td>{THRESHOLDS.overdueRisk}–{THRESHOLDS.overdueCritical - 1} days overdue</td><td>{THRESHOLDS.overdueCritical}+ days overdue</td></tr>
              <tr><td className="py-1.5 font-semibold text-gray-700">Closure deadline</td>
                <td>due within {THRESHOLDS.closureSoon} days</td><td>—</td><td>any day past</td></tr>
            </tbody>
          </table>
          <p className="text-[11px] leading-relaxed text-gray-500">
            A project takes the <b>worst</b> of its dates. Marked <b>Delayed</b> by the team means at least amber. <b>On hold</b> is grey, never red.
            Typed dates count from their last day: “Nov Third Week” is 21 Nov, “Jan End” is 31 Jan.
            A project with no dates, or only “TBC”, is <b>“can’t tell yet”</b> rather than green, so missing information is visible instead of looking like good news.
            <b> Completed</b> projects leave the open counts.
          </p>
        </div>)}
    </div>
  );
}

function List({ level, title, rows, empty }: { level: HealthLevel; title: string; rows: Judged[]; empty: string }) {
  const items = rows.filter((r) => r.health === level).sort(worstFirst);
  return (
    <div className="print-avoid-break bg-white border border-orange-100 rounded-2xl shadow-sm min-w-0 overflow-hidden">
      <div className="h-1" style={{ background: HEALTH[level].swatch }} />
      <div className="p-5">
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">{title}</h3>
          <span className="text-lg font-black text-gray-800">{items.length}</span>
        </div>
        {!items.length ? <p className="text-xs text-gray-500 py-4 text-center">{empty}</p> : (
          <ul className="divide-y divide-gray-50">
            {items.map((r, i) => (
              <li key={i} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-800 truncate" title={r.project}>{r.client} · {r.project}</p>
                    <p className="text-[10px] text-gray-500 truncate" title={r.activity ?? ""}>{r.activity ?? "—"}</p>
                  </div>
                  <span className="text-[10px] font-semibold text-gray-600 shrink-0 bg-gray-50 px-1.5 py-0.5 rounded">{r.owner ?? NOT_SET}</span>
                </div>
                <ul className="mt-1">{r.reasons.filter((x) => x.level !== "on_track").map((x, j) =>
                  <li key={j} className={`text-[11px] ${HEALTH[level].text}`}>● {x.text}</li>)}</ul>
              </li>))}
          </ul>)}
      </div>
    </div>
  );
}

function Split({ groups, onPick }: { groups: ReturnType<typeof groupBy>; onPick: (k: string) => void }) {
  const sorted = [...groups].sort((a, b) => (b.counts.critical - a.counts.critical) || (b.counts.at_risk - a.counts.at_risk) || b.open - a.open);
  return (
    <div className="flex flex-col gap-2 mt-1">
      {sorted.map((g) => (
        <div key={g.key} className="flex items-center gap-3">
          <button onClick={() => onPick(g.key)} disabled={g.key === NOT_SET}
            className="w-28 shrink-0 text-left text-xs text-gray-700 truncate hover:text-brand-orange disabled:hover:text-gray-700" title={g.key}>{g.key}</button>
          <div className="flex-1 min-w-0"><HealthBar counts={g.counts} total={g.open} /></div>
          <span className="w-6 text-right text-xs font-bold text-gray-700">{g.open}</span>
        </div>))}
    </div>
  );
}

// ── Clients ───────────────────────────────────────────────────────────────────

function Clients({ rows, drill }: { rows: Judged[]; drill: (p: Partial<F>) => void }) {
  const groups = groupBy(rows, (r) => r.client).sort((a, b) =>
    (b.counts.critical + b.counts.at_risk) - (a.counts.critical + a.counts.at_risk) || b.open - a.open);
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-2.5 text-[11px] leading-relaxed text-gray-500">
        <b className="text-gray-600">How to read this: </b>one card per client, riskiest first. The bar splits its <b>open</b> projects by traffic light;
        the ring shows how much of the client’s work is already <b>completed</b>. Click a card to list its projects.
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {groups.map((g) => {
          const worst: HealthLevel = HEALTH_ORDER.find((lv) => g.counts[lv] && lv !== "on_track") ?? "on_track";
          const pct = g.rows.length ? Math.round((g.done / g.rows.length) * 100) : 0;
          const action = g.counts.critical + g.counts.at_risk;
          return (
            <button key={g.key} onClick={() => drill({ client: g.key })}
              className="text-left bg-white border border-orange-100 rounded-2xl shadow-sm hover:shadow-md hover:-translate-y-0.5 transition overflow-hidden">
              <div className="h-1" style={{ background: g.open ? HEALTH[worst].swatch : HEALTH.on_track.swatch }} />
              <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-black text-gray-800 truncate">{g.key}</h3>
                    <div className="mt-1">{g.open ? <HealthPill level={worst} /> : <span className="text-[10px] font-semibold text-green-700">All projects completed</span>}</div>
                  </div>
                  <Ring pct={pct} />
                </div>
                <div className="mt-4"><HealthBar counts={g.counts} total={g.open} height="h-3" /></div>
                <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                  <div><p className="text-lg font-black text-gray-800 leading-none">{g.open}</p><p className="text-[10px] uppercase tracking-wider text-gray-400 mt-1">Open</p></div>
                  <div><p className="text-lg font-black text-gray-800 leading-none">{g.done}</p><p className="text-[10px] uppercase tracking-wider text-gray-400 mt-1">Done</p></div>
                  <div><p className={`text-lg font-black leading-none ${action ? "text-red-600" : "text-gray-800"}`}>{action}</p><p className="text-[10px] uppercase tracking-wider text-gray-400 mt-1">Need action</p></div>
                </div>
                <p className="text-[11px] text-gray-500 mt-4 pt-3 border-t border-gray-100 truncate" title={g.rows.map((r) => r.project).join(", ")}>
                  {g.rows.map((r) => r.project).join(" · ")}
                </p>
              </div>
            </button>);
        })}
      </div>
    </div>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 18, c = 2 * Math.PI * r;
  return (
    <div className="relative w-12 h-12 shrink-0" title={`${pct}% of this client's projects are completed`}>
      <svg viewBox="0 0 44 44" className="w-12 h-12 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="#f3f4f6" strokeWidth="5" />
        <circle cx="22" cy="22" r={r} fill="none" stroke={HEALTH.on_track.swatch} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-gray-700">{pct}%</span>
    </div>
  );
}

// ── Register ──────────────────────────────────────────────────────────────────

function Register({ rows, rowActions }: { rows: Judged[]; rowActions?: RowActions }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const sorted = useMemo(() => [...rows].sort(worstFirst), [rows]);
  const th = "py-2.5 pr-3 text-left text-[10px] font-bold uppercase tracking-wider text-gray-500 whitespace-nowrap";
  return (
    <Panel title="Project Register" sub={`${plural(rows.length, "project")}, worst first — click a row for the reasoning`}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="border-b border-gray-200 bg-gray-50/60">
            <th className={th + " pl-3"}>Health</th>
            {["Client", "Project / Model", "On going activity", "Type", "Status", "Timeline", "Responsibility", "Closure deadline"].map((h) => <th key={h} className={th}>{h}</th>)}
            <th className="w-6" />
          </tr></thead>
          <tbody>{sorted.map((r, i) => {
            const k = r.id ?? String(i);
            return <RegRow key={k} r={r} open={openRow === k} toggle={() => setOpenRow(openRow === k ? null : k)} rowActions={rowActions} />;
          })}</tbody>
        </table>
      </div>
    </Panel>
  );
}

function RegRow({ r, open, toggle, rowActions }: { r: Judged; open: boolean; toggle: () => void; rowActions?: RowActions }) {
  const lv: HealthLevel = r.done ? "on_track" : r.health;
  return (
    <>
      <tr onClick={toggle} className="border-b border-gray-50 align-top cursor-pointer hover:bg-orange-50/30">
        <td className="py-2.5 pr-3 pl-3"><HealthPill level={lv} /></td>
        <td className="py-2.5 pr-3 font-semibold text-gray-800 whitespace-nowrap">{r.client}</td>
        <td className="py-2.5 pr-3 text-gray-800">{r.project}</td>
        <td className="py-2.5 pr-3 text-gray-600 min-w-[160px]">{r.activity ?? "—"}</td>
        <td className="py-2.5 pr-3 text-gray-600 whitespace-nowrap">{r.type ?? "—"}</td>
        <td className="py-2.5 pr-3 whitespace-nowrap">{r.status ?? "—"}</td>
        <td className="py-2.5 pr-3 whitespace-nowrap">{fmtDay(r.timeline)}</td>
        <td className="py-2.5 pr-3 whitespace-nowrap">{r.owner ?? "—"}</td>
        <td className="py-2.5 pr-3 whitespace-nowrap">{fmtDay(r.closure)}</td>
        <td className="py-2.5 pr-2"><ChevronDown size={14} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} /></td>
      </tr>
      {open && (
        <tr className="bg-gray-50/60 border-b border-gray-100">
          <td colSpan={10} className="px-4 py-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Why it is {HEALTH[lv].label.toLowerCase()}</p>
                <ul>{r.reasons.map((x, j) => <li key={j} className={`text-xs ${HEALTH[x.level].text}`}>● {x.text}</li>)}</ul>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Remarks</p>
                <p className="text-xs text-gray-600">{r.remarks ?? "No remarks recorded."}</p>
              </div>
            </div>
            {(rowActions || r.updated_at) && (
              <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-gray-100">
                <p className="text-[10px] text-gray-400">
                  {r.sample ? "Sample row — delete or edit it when the real data is in" : r.imported ? "Imported from the sheet" : "Added in the portal"}
                  {r.updated_at && <> · last changed {fmtDay(r.updated_at.slice(0, 10))}{r.updated_by_name ? ` by ${r.updated_by_name}` : ""}</>}
                </p>
                {rowActions && r.id && (
                  <div className="flex items-center gap-1.5">
                    {r.can_edit !== false && <button onClick={(e) => { e.stopPropagation(); rowActions.onEdit(r); }}
                      className="flex items-center gap-1 text-[11px] font-semibold text-gray-700 px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:border-orange-300 hover:text-brand-orange">
                      <Pencil size={11} /> Edit
                    </button>}
                    {r.can_delete !== false && <button onClick={(e) => { e.stopPropagation(); rowActions.onDelete(r); }}
                      className="flex items-center gap-1 text-[11px] font-semibold text-gray-500 px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:border-red-200 hover:text-red-600">
                      <Trash2 size={11} /> Delete
                    </button>}
                  </div>)}
              </div>)}
          </td>
        </tr>)}
    </>
  );
}
