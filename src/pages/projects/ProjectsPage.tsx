// OEM Dashboard — the client project tracker.
//
// Built to be read without anyone explaining it:
//  • every screen opens with the answer in words, then the numbers, then detail;
//  • every colour is named where it is used, with what it means;
//  • every date says how far away it is ("318 days overdue"), not only what was typed.
//
// Rows come in as props so the same page can be fed by the preview's sample
// data and by the API.
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertOctagon, AlertTriangle, Eye, CheckCircle2, PauseCircle, HelpCircle, Search,
  FolderKanban, ListChecks, CalendarClock, ChevronDown, ChevronRight, Lightbulb, Info, Pencil, Trash2,
  LayoutDashboard, Building2, Table2, FileSpreadsheet, Users, Link2, CalendarDays, CalendarX2, ArrowRight,
} from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LabelList, Cell,
} from "recharts";
import Select from "@/components/ui/Select";
import { FilterBar, ClearFilters } from "@/components/ui/FilterBar";
import { StatCard, KPI, Panel, HEALTH, HEALTH_ORDER, HealthPill, HealthBar, fmtDay, plural, CHART_LABEL, type HealthLevel } from "../export/shared";
import {
  judgeAll, countBy, groupBy, worstFirst, portfolio, dueByWeek, takeaways, THRESHOLDS, dayDiff, dueLabel, namesIn,
  type ProjectRow, type Judged,
} from "./model";

type TabId = string;
const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "clients", label: "Clients" }, { id: "projects", label: "All Projects" },
  { id: "sheet", label: "Data Source Sheet" },
];
const ICONS: Record<string, React.ReactNode> = {
  overview: <LayoutDashboard size={15} />, clients: <Building2 size={15} />, projects: <Table2 size={15} />,
  "client-sheets": <FileSpreadsheet size={15} />, masters: <Users size={15} />, sheet: <Link2 size={15} />,
};
const SUBTITLES: Record<string, string> = {
  overview: "What needs attention, who owns it, and what is coming up — start here.",
  clients: "A card per client: its state in words, how its open projects split by colour, what is most urgent, and how much is done. Click a card to see its projects.",
  projects: "Every project, worst first. Click a row to see why it has its colour, its dates and remarks.",
  sheet: "Connect the client projects workbook and import new rows from it.",
};
/** What each colour means, in the words used on every screen. */
const MEANS: Record<HealthLevel, { icon: React.ReactNode; means: string }> = {
  critical: { icon: <AlertOctagon size={14} />, means: `A date is ${THRESHOLDS.overdueCritical}+ days past, or the closure deadline has passed` },
  at_risk: { icon: <AlertTriangle size={14} />, means: "Slipping — a little overdue, or marked Delayed" },
  watch: { icon: <Eye size={14} />, means: `Something falls due within ${THRESHOLDS.dueSoon} days` },
  on_track: { icon: <CheckCircle2 size={14} />, means: "Nothing overdue or due soon" },
  parked: { icon: <PauseCircle size={14} />, means: "On Hold on purpose — not judged" },
  unknown: { icon: <HelpCircle size={14} />, means: "No date to judge by — add a Timeline" },
};
const NOT_SET = "Not set";
interface F { client: string; type: string; status: string; owner: string; health: string; q: string }
const NONE: F = { client: "", type: "", status: "", owner: "", health: "", q: "" };
const GRID = "#f3f4f6";
const ORANGE = "#f46617";
const card = "bg-white border border-orange-100 rounded-2xl shadow-sm";

const opts = (all: string, vals: (string | null)[]) =>
  [{ value: "", label: all }, ...[...new Set(vals.map((v) => v ?? NOT_SET))].sort().map((v) => ({ value: v, label: v }))];

const dayLabel = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const shortDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** One line under a chart or number saying how to read it. */
function Read({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 mt-3 pt-3 border-t border-gray-100 text-[11px] leading-relaxed text-gray-500">
      <Info size={12} className="mt-0.5 shrink-0 text-gray-400" />
      <span><b className="text-gray-600">How to read this: </b>{children}</span>
    </p>
  );
}

/** A titled block of the overview: a numbered step, a name, and one line on what it answers. */
function Section({ n, title, sub, children }: { n: number; title: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="w-6 h-6 rounded-lg bg-gray-900 text-white text-[11px] font-black flex items-center justify-center shrink-0">{n}</span>
        <div className="min-w-0">
          <h2 className="text-sm font-black text-gray-900 leading-tight">{title}</h2>
          <p className="text-xs text-gray-500">{sub}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** The typed date and, under it, how far away that is in days. */
function Due({ r, field, today }: { r: Judged; field: "timeline" | "closure"; today: Date }) {
  const typed = r[field];
  if (!typed) return <span className="text-gray-400">—</span>;
  const l = r.done ? null : dueLabel(dayDiff(r, field, today));
  const days = r.done ? null : dayDiff(r, field, today);
  const tone = !l ? "text-gray-500" : l.late ? "text-red-600" : days !== null && days <= THRESHOLDS.dueSoon ? "text-yellow-700" : "text-gray-500";
  return (
    <div className="leading-tight">
      <p className="text-gray-700 whitespace-nowrap">{fmtDay(typed)}</p>
      {!r.done && <p className={`text-[10px] font-semibold mt-0.5 whitespace-nowrap ${tone}`}>{l ? l.text : "no fixed date"}</p>}
    </div>
  );
}

/** The people in a Responsibility cell, as small name chips. */
function People({ owner }: { owner: string | null }) {
  const names = namesIn(owner);
  if (!names.length) return <span className="text-gray-400">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {names.map((n) => (
        <span key={n} className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-700 bg-gray-50 border border-gray-100 rounded-full pl-0.5 pr-2 py-0.5 whitespace-nowrap">
          <span className="w-4 h-4 rounded-full bg-orange-100 text-[9px] font-black flex items-center justify-center" style={{ color: ORANGE }}>{n[0].toUpperCase()}</span>
          {n}
        </span>))}
    </div>
  );
}

function StatusPill({ r }: { r: Judged }) {
  if (r.done) return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap bg-green-50 text-green-700 border-green-100">
      <CheckCircle2 size={10} /> {r.final ?? "Completed"}
    </span>);
  return <HealthPill level={r.health} />;
}

/** Row edit/delete handlers; without them (the preview) the register is read-only. */
export interface RowActions { onEdit: (r: ProjectRow) => void; onDelete: (r: ProjectRow) => void }

/** A screen of its own (no filter bar), placed before the Data Source Sheet tab. */
export interface ExtraTab { id: string; label: string; subtitle: string; node: React.ReactNode }

/** `sheetTab` is the manager-only data-source screen; without it the tab is hidden.
 *  `actions` sits at the right of the filter bar (add / refresh / import).
 *  `viewer` hides Add/Edit/Delete buttons (Reenu Singh / Siddharth Gandhi mode).
 *  `companyFilter` is the company switch, shown first in the filter bar. */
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
    (!f.status || r.status === f.status) && (!f.owner || namesIn(r.owner).includes(f.owner) || (r.owner ?? NOT_SET) === f.owner) &&
    (!f.health || r.health === f.health) &&
    (!f.q || `${r.client} ${r.project} ${r.activity} ${r.status} ${r.owner} ${r.remarks}`.toLowerCase().includes(f.q.toLowerCase()))), [all, f]);
  const drill = (p: Partial<F>) => { setF({ ...NONE, ...p }); setTab("projects"); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const set = (k: keyof F) => (v: string) => setF({ ...f, [k]: v });
  const filtered = Object.values(f).some(Boolean);
  const people = [...new Set(all.flatMap((r) => namesIn(r.owner)))].sort();

  return (
    <div className="p-6 flex flex-col gap-5 max-w-[1500px] mx-auto">
      <motion.header initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="flex flex-wrap items-center gap-x-3">
              <span className="page-title-dark">OEM DASHBOARD</span>
              <span className="page-title-orange">{(tabs.find((t) => t.id === tab) ?? tabs[0]).label.toUpperCase()}</span>
            </h1>
            <p className="text-sm text-gray-500 mt-1.5 max-w-3xl">{extra?.subtitle ?? SUBTITLES[tab]}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {sample && <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md bg-amber-50 text-amber-700 border border-amber-100">Sample data</span>}
            <div className={`${card} flex items-center gap-2.5 px-3 py-2`}>
              <CalendarDays size={16} style={{ color: ORANGE }} />
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400 leading-none">Status as of</p>
                <p className="text-xs font-bold text-gray-800 mt-0.5">{dayLabel(today)}</p>
              </div>
            </div>
          </div>
        </div>
        <nav className="flex items-center gap-1 overflow-x-auto border-b border-gray-200 -mb-1">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 text-[13px] font-semibold px-3.5 py-2.5 -mb-px border-b-2 whitespace-nowrap transition-colors ${
                tab === t.id ? "border-brand-orange text-brand-orange" : "border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300"}`}>
              {ICONS[t.id]}{t.label}
            </button>
          ))}
        </nav>
      </motion.header>

      {tab === "sheet" ? sheetTab : extra ? extra.node : (<>
      <FilterBar>
        {companyFilter && <>{companyFilter}<span className="w-px h-6 bg-gray-200 mx-1" /></>}
        <Select value={f.client} onChange={set("client")} options={opts("All clients", all.map((r) => r.client))} placeholder="Client" />
        <Select value={f.owner} onChange={set("owner")} options={[{ value: "", label: "Everyone" }, ...people.map((v) => ({ value: v, label: v }))]} placeholder="Person" />
        <Select value={f.health} onChange={set("health")} options={[{ value: "", label: "Any health" }, ...HEALTH_ORDER.map((h) => ({ value: h, label: HEALTH[h].label }))]} placeholder="Health" />
        <Select value={f.type} onChange={set("type")} options={opts("All types", all.map((r) => r.type))} placeholder="Type" />
        <Select value={f.status} onChange={set("status")} options={opts("All statuses", all.map((r) => r.status))} placeholder="Status" />
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={f.q} onChange={(e) => set("q")(e.target.value)} placeholder="Search anything…"
            className="pl-8 w-44 text-xs rounded-xl border border-orange-100 bg-white py-2 pr-3 outline-none focus:border-brand-orange" />
        </div>
        <ClearFilters show={filtered} onClear={() => setF(NONE)} />
        {filtered && <span className="text-[11px] text-gray-500 ml-1">Showing <b className="text-gray-700">{shown.length}</b> of {all.length}</span>}
        {actions && <div className="flex items-center gap-2 ml-auto">{actions}</div>}
      </FilterBar>

      {notice ? (
        <div className={`${card} p-10 text-center text-sm text-gray-500`}>{notice}</div>
      ) : !shown.length ? (
        <div className={`${card} p-10 text-center text-sm text-gray-500`}>
          No projects match this selection — <button onClick={() => setF(NONE)} className="font-semibold text-brand-orange underline underline-offset-2">clear the filters</button>.
        </div>
      ) : tab === "overview" ? <Overview rows={shown} today={today} drill={drill} />
        : tab === "clients" ? <Clients rows={shown} today={today} drill={drill} />
        : <Register rows={shown} today={today} rowActions={viewer ? undefined : rowActions} />}
      </>)}
    </div>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────

function Overview({ rows, today, drill }: { rows: Judged[]; today: Date; drill: (p: Partial<F>) => void }) {
  const open = rows.filter((r) => !r.done);
  const c = countBy(open);
  const p = portfolio(rows);
  const notes = takeaways(rows);
  const week = dueByWeek(rows, today);
  const weekStart = (i: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7 * i);
  const weeks = week.buckets.map((b, i) => ({ ...b,
    label: i === 0 ? "Overdue" : i === 1 ? "This week" : shortDay(weekStart(i - 1)) }));
  const stacked = groupBy(open, (r) => r.client)
    .map((g) => ({ client: g.key, ...g.counts, open: g.open }))
    .sort((a, b) => (b.critical + b.at_risk) - (a.critical + a.at_risk) || b.open - a.open);

  return (
    <div className="flex flex-col gap-7">
      {/* 1 — the answer, in words, with the colour key beside it */}
      <Section n={1} title="Where we stand" sub="The whole picture in one line, and what each colour means">
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
          <div className={`${card} p-6 xl:col-span-3`}>
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Open projects</p>
            <div className="flex items-end gap-3 flex-wrap mt-1">
              <p className="text-4xl font-black text-gray-900 leading-none">{p.needAction}</p>
              <p className="text-sm text-gray-600 pb-0.5">
                of <b className="text-gray-900">{p.open}</b> open {p.open === 1 ? "project needs" : "projects need"} action now
                {c.unknown > 0 && <> · <b className="text-gray-900">{c.unknown}</b> can’t be judged yet</>}
              </p>
            </div>
            <div className="mt-4"><HealthBar counts={c} total={open.length} height="h-4" /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-4">
              {HEALTH_ORDER.map((lv) => (
                <button key={lv} onClick={() => drill({ health: lv })} disabled={!c[lv]}
                  className="group text-left rounded-xl border border-gray-100 hover:border-orange-200 hover:bg-orange-50/30 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:border-gray-100 p-2.5 transition">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`flex items-center gap-1.5 text-xs font-bold ${HEALTH[lv].text}`}>
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: HEALTH[lv].swatch }} />{HEALTH[lv].label}
                    </span>
                    <span className="flex items-center gap-1 text-sm font-black text-gray-800">{c[lv]}
                      <ChevronRight size={12} className="text-gray-400 group-hover:text-brand-orange group-disabled:hidden" /></span>
                  </div>
                  <p className="text-[10px] text-gray-500 mt-1 leading-snug">{MEANS[lv].means}</p>
                </button>))}
            </div>
          </div>

          <div className={`${card} p-6 xl:col-span-2 flex flex-col`}>
            <div className="flex items-center gap-2 mb-3">
              <span className="w-7 h-7 rounded-lg bg-orange-50 flex items-center justify-center"><Lightbulb size={15} style={{ color: ORANGE }} /></span>
              <p className="text-sm font-black text-gray-900">Key takeaways</p>
            </div>
            <ol className="flex flex-col gap-3">
              {notes.map((n, i) => (
                <li key={i} className="flex gap-3 text-sm text-gray-700 leading-relaxed">
                  <span className="w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5"
                    style={{ background: i === 0 && c.critical ? "#fef2f2" : "#f3f4f6", color: i === 0 && c.critical ? HEALTH.critical.swatch : "#6b7280" }}>{i + 1}</span>
                  {n}
                </li>))}
            </ol>
            {c.unknown > 0 && (
              <button onClick={() => drill({ health: "unknown" })}
                className="mt-auto pt-4 text-left">
                <span className="flex items-start gap-2 rounded-xl bg-gray-50 border border-dashed border-gray-300 p-3 text-xs text-gray-600 hover:border-gray-400">
                  <CalendarX2 size={15} className="text-gray-400 shrink-0 mt-0.5" />
                  <span><b className="text-gray-800">{plural(c.unknown, "open project")}</b> {c.unknown === 1 ? "has" : "have"} no readable Timeline or deadline, so the dashboard can’t tell if {c.unknown === 1 ? "it is" : "they are"} on time.
                    <span className="font-semibold text-brand-orange"> See them <ArrowRight size={11} className="inline" /></span></span>
                </span>
              </button>)}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <StatCard label="Total Projects" value={p.total} sub={`${p.open} open · ${p.done} completed`} icon={<FolderKanban size={18} />} {...KPI.reach} />
          <StatCard label="Completed" value={`${p.donePct}%`} sub={`${p.done} of ${p.total} projects`} icon={<ListChecks size={18} />} {...KPI.conversion} />
          <button onClick={() => drill({ health: "critical" })} disabled={!c.critical} className="text-left disabled:cursor-default">
            <StatCard label="Past a Date" value={p.overdue} sub="next step or deadline missed" icon={<AlertTriangle size={18} />} {...KPI.danger} />
          </button>
          <button onClick={() => drill({ health: "watch" })} disabled={!c.watch} className="text-left disabled:cursor-default">
            <StatCard label="Due This Week" value={p.dueSoon} sub={`due in the next ${THRESHOLDS.dueSoon} days`} icon={<CalendarClock size={18} />} {...KPI.caution} />
          </button>
          <button onClick={() => drill({ health: "unknown" })} disabled={!c.unknown} className="text-left disabled:cursor-default">
            <StatCard label="No Date Yet" value={c.unknown} sub="add a Timeline to judge" icon={<HelpCircle size={18} />} {...KPI.neutral} />
          </button>
        </div>
      </Section>

      {/* 2 — the work */}
      <Section n={2} title="What to do next" sub="The projects to chase, worst first — with the reason and who owns each one">
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <List level="critical" title="Act now" rows={open} drill={drill} empty="Nothing is red. No project has a date well past." />
          <List level="at_risk" title="At risk" rows={open} drill={drill} empty="Nothing is amber." />
          <List level="watch" title="Coming up" rows={open} drill={drill} empty="Nothing falls due in the next week." />
        </div>
      </Section>

      {/* 3 — where the risk sits */}
      <Section n={3} title="Where the risk sits" sub="Which clients and which weeks carry the most work">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel title="Health by Client" sub="Open projects per client, split by colour — riskiest first">
            <div style={{ height: Math.max(220, stacked.length * 30 + 30) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stacked} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
                  <CartesianGrid horizontal={false} stroke={GRID} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="client" width={110} tick={{ fontSize: 11, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "#fafafa" }} />
                  {HEALTH_ORDER.map((lv) => (
                    <Bar key={lv} dataKey={lv} name={HEALTH[lv].label} stackId="h" fill={HEALTH[lv].swatch} maxBarSize={18}
                      onClick={(d) => drill({ client: (d as unknown as { client: string }).client, health: lv })} className="cursor-pointer" />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <Read>one bar per client. Its length is how many projects are open; its colours are how healthy they are. A long bar with a lot of red is the client to look at first. Click a colour to list those projects.</Read>
          </Panel>

          <Panel title="Next Steps by Week" sub="When the next step of each open project falls due"
            right={week.later > 0 ? <span className="text-[10px] text-gray-500">+{week.later} later</span> : undefined}>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeks} margin={{ top: 18, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: CHART_LABEL }} axisLine={false} tickLine={false} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: CHART_LABEL }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v: number) => [`${v} project${v === 1 ? "" : "s"}`, "Next step due"]} cursor={{ fill: "#fafafa" }} />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {weeks.map((b, i) => <Cell key={i} fill={b.overdue ? HEALTH.critical.swatch : ORANGE} />)}
                    <LabelList dataKey="count" position="top" style={{ fontSize: 11, fontWeight: 700, fill: CHART_LABEL }} formatter={(v: number) => (v ? v : "")} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <Read>the red bar is next steps already past their date; each orange bar is a week ahead, named by the day it starts. A tall red bar means work has slipped; a tall bar this week means a busy few days. Projects with no date are not counted here.</Read>
          </Panel>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel title="Who Holds the Red" sub="Open projects per person, most red and amber first — click a name to see their list">
            <Split groups={byPerson(open)} onPick={(k) => drill({ owner: k })} />
            <Read>each row is a person; a project shared by two people counts for both. A mostly-red bar means that person is carrying risk — it can mean they are overloaded, not that they are slow.</Read>
          </Panel>
          <Panel title="Open Projects by Type" sub="What kind of work is in flight — click a type to see it">
            <Split groups={groupBy(open, (r) => r.type)} onPick={(k) => drill({ type: k })} />
            <Read>shows where effort is concentrated, and which kinds of work are the ones slipping.</Read>
          </Panel>
        </div>
      </Section>

      <RuleCard />
    </div>
  );
}

/** Open projects per person named in Responsibility ("Lave/Kartik" counts for both). */
function byPerson(rows: Judged[]) {
  const split = rows.flatMap((r) => { const n = namesIn(r.owner); return (n.length ? n : [null]).map((o) => ({ ...r, owner: o })); });
  return groupBy(split, (r) => r.owner);
}

function RuleCard() {
  const [shut, setShut] = useState(true);
  return (
    <div className={card}>
      <button onClick={() => setShut(!shut)} className="w-full flex items-center justify-between px-5 py-3.5 text-left">
        <span className="flex items-center gap-2 text-sm font-black text-gray-900">
          <Info size={15} className="text-gray-400" /> How a project gets its colour
        </span>
        <span className="flex items-center gap-2 text-xs text-gray-500">{shut ? "Show the rules" : "Hide"}
          <ChevronDown size={16} className={`text-gray-400 transition-transform ${shut ? "" : "rotate-180"}`} /></span>
      </button>
      {!shut && (
        <div className="px-5 pb-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="flex flex-col gap-2">
            {HEALTH_ORDER.map((lv) => (
              <div key={lv} className="flex items-start gap-2.5">
                <span className="mt-0.5"><HealthPill level={lv} /></span>
                <p className="text-xs text-gray-600 leading-relaxed">{MEANS[lv].means}.</p>
              </div>))}
          </div>
          <div className="text-xs leading-relaxed text-gray-600 flex flex-col gap-2">
            <p>The dashboard checks two dates on every open project: the <b>Timeline</b> (when the next step is due) and the <b>Closure deadline</b>. A project takes the <b>worst</b> of the two.</p>
            <p>Next step: yellow when due within {THRESHOLDS.dueSoon} days, amber when {THRESHOLDS.overdueRisk}–{THRESHOLDS.overdueCritical - 1} days overdue, red at {THRESHOLDS.overdueCritical}+ days. Closure: yellow within {THRESHOLDS.closureSoon} days, red once passed.</p>
            <p>Typed dates are fine: “Nov Third Week” counts as 21 Nov, “Jan End” as 31 Jan. Only “TBC” or blank leaves a project <b>can’t tell yet</b> — shown in grey so missing information is visible instead of looking like good news.</p>
            <p>Marked <b>Delayed</b> means at least amber. <b>On Hold</b> is never red. <b>Completed</b> projects leave the open counts.</p>
          </div>
        </div>)}
    </div>
  );
}

function List({ level, title, rows, drill, empty }: {
  level: HealthLevel; title: string; rows: Judged[]; drill: (p: Partial<F>) => void; empty: string }) {
  const items = rows.filter((r) => r.health === level).sort(worstFirst);
  const SHOW = 5;
  return (
    <div className={`print-avoid-break ${card} min-w-0 overflow-hidden flex flex-col`}>
      <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-2 border-b border-gray-50" style={{ background: `${HEALTH[level].swatch}0d` }}>
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg flex items-center justify-center text-white" style={{ background: HEALTH[level].swatch }}>{MEANS[level].icon}</span>
          <div>
            <h3 className="text-sm font-black text-gray-900 leading-tight">{title}</h3>
            <p className="text-[10px] text-gray-500">{MEANS[level].means}</p>
          </div>
        </div>
        <span className="text-2xl font-black text-gray-900">{items.length}</span>
      </div>
      {!items.length ? <p className="text-xs text-gray-500 py-8 text-center px-5">{empty}</p> : (
        <ul className="divide-y divide-gray-50 px-5">
          {items.slice(0, SHOW).map((r, i) => {
            const why = r.reasons.find((x) => x.level !== "on_track");
            return (
              <li key={r.id ?? i} className="py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{r.client}</p>
                    <p className="text-xs font-bold text-gray-800 truncate" title={`${r.project} — ${r.activity ?? ""}`}>
                      {r.project}{r.activity && <span className="font-medium text-gray-500"> · {r.activity}</span>}</p>
                  </div>
                  <span className="text-[10px] font-semibold text-gray-600 shrink-0 bg-gray-50 border border-gray-100 px-1.5 py-0.5 rounded-md max-w-[110px] truncate" title={r.owner ?? ""}>{r.owner ?? NOT_SET}</span>
                </div>
                {why && <p className={`text-[11px] font-semibold mt-1 ${HEALTH[level].text}`}>● {why.text}</p>}
                {r.status && <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1" title={r.status}>Status: {r.status}</p>}
              </li>);
          })}
        </ul>)}
      {items.length > SHOW && (
        <button onClick={() => drill({ health: level })}
          className="mt-auto border-t border-gray-50 px-5 py-2.5 text-xs font-semibold text-brand-orange hover:bg-orange-50/40 flex items-center justify-center gap-1">
          See all {items.length} <ArrowRight size={12} />
        </button>)}
    </div>
  );
}

function Split({ groups, onPick }: { groups: ReturnType<typeof groupBy>; onPick: (k: string) => void }) {
  const [more, setMore] = useState(false);
  const TOP = 10;
  const sorted = [...groups].sort((a, b) => (b.counts.critical + b.counts.at_risk - a.counts.critical - a.counts.at_risk) || b.open - a.open);
  return (
    <div className="flex flex-col gap-2 mt-1">
      {(more ? sorted : sorted.slice(0, TOP)).map((g) => (
        <div key={g.key} className="flex items-center gap-3">
          <button onClick={() => onPick(g.key)} disabled={g.key === NOT_SET}
            className="w-28 shrink-0 text-left text-xs text-gray-700 truncate hover:text-brand-orange disabled:hover:text-gray-700" title={g.key}>{g.key}</button>
          <div className="flex-1 min-w-0"><HealthBar counts={g.counts} total={g.open} /></div>
          <span className="w-6 text-right text-xs font-bold text-gray-700">{g.open}</span>
        </div>))}
      {sorted.length > TOP && (
        <button onClick={() => setMore(!more)} className="self-start text-[11px] font-semibold text-brand-orange hover:underline mt-1">
          {more ? "Show fewer" : `Show all ${sorted.length}`}
        </button>)}
    </div>
  );
}

// ── Clients ───────────────────────────────────────────────────────────────────

/** A cell holding only "-", "—" or spaces says nothing. */
const blankish = (v: string | null) => !v || /^[\s\-–—.]*$/.test(v);

/** "Sierra ×4 · Safari EV ×3" instead of the same name four times. */
function modelCounts(rows: Judged[]) {
  const m = new Map<string, number>();
  rows.forEach((r) => { const k = blankish(r.project) ? "No model" : r.project; m.set(k, (m.get(k) ?? 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

type ClientSort = "risk" | "open" | "name";
type Group = ReturnType<typeof groupBy>[number];

/** The client's state in a few words, with the colour that goes with it. */
function verdict(g: Group): { text: string; lv: HealthLevel | "done" } {
  if (!g.open) return { text: "All projects completed", lv: "done" };
  if (g.counts.critical) return { text: "Needs action now", lv: "critical" };
  if (g.counts.at_risk) return { text: "Slipping", lv: "at_risk" };
  if (g.counts.watch) return { text: "Something due this week", lv: "watch" };
  if (g.counts.on_track) return { text: "On track", lv: "on_track" };
  if (g.counts.unknown === g.open) return { text: "No dates yet — can’t judge", lv: "unknown" };
  return { text: "On hold", lv: "parked" };
}

/** One sentence that says what the numbers on the card mean. */
function story(g: Group): string {
  const action = g.counts.critical + g.counts.at_risk;
  const parts: string[] = [];
  if (!g.open) return `All ${plural(g.rows.length, "project")} are completed.`;
  if (action) parts.push(`${action} of ${g.open} open ${g.open === 1 ? "project needs" : "projects need"} action`);
  else if (g.counts.watch) parts.push(`${g.counts.watch} of ${g.open} open ${g.counts.watch === 1 ? "project falls" : "projects fall"} due this week`);
  else if (g.counts.on_track) parts.push(`${g.counts.on_track} of ${g.open} open ${g.counts.on_track === 1 ? "project is" : "projects are"} on track`);
  if (g.counts.unknown) parts.push(`${g.counts.unknown} ${g.counts.unknown === 1 ? "has" : "have"} no date to judge by`);
  return parts.join("; ") + ".";
}

/** Open projects split by colour, as a ring with the open count in the middle. */
function HealthRing({ counts, open }: { counts: Group["counts"]; open: number }) {
  const r = 26, c = 2 * Math.PI * r;
  let at = 0;
  return (
    <div className="relative w-[72px] h-[72px] shrink-0">
      <svg viewBox="0 0 64 64" className="w-full h-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="#f3f4f6" strokeWidth="7" />
        {open > 0 && HEALTH_ORDER.map((lv) => {
          if (!counts[lv]) return null;
          const len = (counts[lv] / open) * c;
          const seg = <circle key={lv} cx="32" cy="32" r={r} fill="none" stroke={HEALTH[lv].swatch} strokeWidth="7"
            strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${c}`} strokeDashoffset={-at}><title>{`${HEALTH[lv].label}: ${counts[lv]}`}</title></circle>;
          at += len;
          return seg;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-lg font-black text-gray-900">{open}</span>
        <span className="text-[8px] font-bold uppercase tracking-wider text-gray-500 mt-0.5">open</span>
      </div>
    </div>
  );
}

function Clients({ rows, today, drill }: { rows: Judged[]; today: Date; drill: (p: Partial<F>) => void }) {
  const [sort, setSort] = useState<ClientSort>("risk");
  const risk = (g: Group) => g.counts.critical * 100 + g.counts.at_risk * 10 + g.counts.watch;
  const groups = groupBy(rows, (r) => r.client).sort((a, b) =>
    sort === "name" ? a.key.localeCompare(b.key)
      : sort === "open" ? b.open - a.open || risk(b) - risk(a)
      : risk(b) - risk(a) || b.open - a.open);
  const open = rows.filter((r) => !r.done);
  const c = countBy(open);
  const needing = groups.filter((g) => g.counts.critical + g.counts.at_risk > 0).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm text-gray-600">
          <b className="text-gray-900">{plural(groups.length, "client")}</b> with <b className="text-gray-900">{open.length}</b> open projects.
          {needing > 0
            ? <> <b className="text-red-600">{plural(needing, "client")}</b> {needing === 1 ? "has" : "have"} projects that need action ({c.critical + c.at_risk} in all).</>
            : <> None has a project that needs action.</>}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-500">Sort by</span>
          <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
            {([["risk", "Most at risk"], ["open", "Most open"], ["name", "A–Z"]] as [ClientSort, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setSort(k)}
                className={`text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all ${sort === k ? "bg-white text-brand-orange shadow-sm" : "text-gray-500 hover:text-gray-800"}`}>{l}</button>))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500">
        <span className="font-semibold text-gray-600">Colours:</span>
        {HEALTH_ORDER.map((lv) => (
          <span key={lv} className="inline-flex items-center gap-1.5" title={MEANS[lv].means}>
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: HEALTH[lv].swatch }} />{HEALTH[lv].label}
          </span>))}
        <span className="text-gray-400">· hover a colour for what it means</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
        {groups.map((g) => <ClientCard key={g.key} g={g} today={today} onOpen={() => drill({ client: g.key })} />)}
      </div>
    </div>
  );
}

function ClientCard({ g, today, onOpen }: { g: Group; today: Date; onOpen: () => void }) {
  const v = verdict(g);
  const tone = v.lv === "done" ? { swatch: HEALTH.on_track.swatch, text: "text-green-700", bg: "#f0fdf4" }
    : { swatch: HEALTH[v.lv].swatch, text: HEALTH[v.lv].text, bg: `${HEALTH[v.lv].swatch}14` };
  const pct = g.rows.length ? Math.round((g.done / g.rows.length) * 100) : 0;
  const models = modelCounts(g.rows);
  const next = g.rows.filter((r) => !r.done && r.health !== "parked")
    .map((r) => ({ r, d: dayDiff(r, "timeline", today) ?? dayDiff(r, "closure", today) }))
    .filter((x) => x.d !== null).sort((a, b) => a.d! - b.d!)[0];
  const due = next ? dueLabel(next.d) : null;
  const people = [...new Set(g.rows.filter((r) => !r.done).flatMap((r) => namesIn(r.owner)))];

  return (
    <button onClick={onOpen}
      className={`group text-left ${card} overflow-hidden flex flex-col hover:shadow-lg hover:-translate-y-0.5 hover:border-orange-200 transition`}>
      <div className="px-5 py-2.5 flex items-center justify-between gap-2" style={{ background: tone.bg }}>
        <span className={`inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider ${tone.text}`}>
          <span className="w-2 h-2 rounded-full" style={{ background: tone.swatch }} />{v.text}
        </span>
        <span className="text-[10px] font-semibold text-gray-500">{plural(g.rows.length, "project")}</span>
      </div>

      <div className="p-5 flex flex-col gap-4 flex-1">
        <div className="flex items-start gap-4">
          <HealthRing counts={g.counts} open={g.open} />
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-black text-gray-900 truncate">{g.key}</h3>
            <p className="text-xs text-gray-600 leading-relaxed mt-0.5">{story(g)}</p>
            {g.open > 0 && (
              <p className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5">
                {HEALTH_ORDER.filter((lv) => g.counts[lv]).map((lv) => (
                  <span key={lv} className={`inline-flex items-center gap-1 text-[10px] font-bold ${HEALTH[lv].text}`}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: HEALTH[lv].swatch }} />{g.counts[lv]} {HEALTH[lv].label}
                  </span>))}
              </p>)}
          </div>
        </div>

        {g.open > 0 && (
          <div className={`rounded-xl border px-3 py-2.5 ${due?.late ? "border-red-100 bg-red-50/50" : "border-gray-100 bg-gray-50/60"}`}>
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
              <CalendarClock size={12} /> Most urgent
            </p>
            {next && due ? <>
              <p className="text-xs font-bold text-gray-900 mt-1 truncate" title={`${next.r.project} · ${next.r.activity ?? ""}`}>
                {blankish(next.r.project) ? next.r.activity : <>{next.r.project}{next.r.activity ? <span className="font-medium text-gray-600"> · {next.r.activity}</span> : null}</>}</p>
              <p className={`text-[11px] font-semibold mt-0.5 ${due.late ? "text-red-600" : next.d! <= THRESHOLDS.dueSoon ? "text-yellow-700" : "text-gray-600"}`}>
                {due.late ? "Next step " : "Next step due "}{due.text}{next.r.owner ? <span className="font-normal text-gray-500"> · {next.r.owner}</span> : null}
              </p>
            </> : <p className="text-[11px] text-gray-600 mt-1">No project here has a date yet — add a Timeline so it can be tracked.</p>}
          </div>)}

        <div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-gray-600">Completed</span>
            <span className="text-gray-600"><b className="text-gray-900">{g.done}</b> of {g.rows.length} · {pct}%</span>
          </div>
          <span className="block h-2 mt-1.5 rounded-full bg-gray-100 overflow-hidden">
            <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: HEALTH.on_track.swatch }} /></span>
        </div>

        <div className="mt-auto pt-3 border-t border-gray-100 flex items-end justify-between gap-3">
          <div className="min-w-0 flex flex-col gap-1.5">
            <div className="flex flex-wrap gap-1">
              {models.slice(0, 4).map(([m, n]) => (
                <span key={m} className="text-[10px] font-semibold text-gray-600 bg-white border border-gray-200 rounded-md px-1.5 py-0.5">
                  {m}{n > 1 && <span className="text-gray-500"> ×{n}</span>}</span>))}
              {models.length > 4 && <span className="text-[10px] text-gray-500 px-1 py-0.5">+{models.length - 4} more</span>}
            </div>
            {people.length > 0 && (
              <p className="text-[10px] text-gray-500 truncate" title={people.join(", ")}>
                <Users size={10} className="inline -mt-0.5 mr-1" />{people.slice(0, 3).join(", ")}{people.length > 3 ? ` +${people.length - 3}` : ""}
              </p>)}
          </div>
          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-brand-orange group-hover:gap-1.5 transition-all">
            View projects <ArrowRight size={12} />
          </span>
        </div>
      </div>
    </button>
  );
}

// ── Register ──────────────────────────────────────────────────────────────────

function Register({ rows, today, rowActions }: { rows: Judged[]; today: Date; rowActions?: RowActions }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const sorted = useMemo(() => [...rows].sort((a, b) => Number(a.done) - Number(b.done) || worstFirst(a, b)), [rows]);
  const c = countBy(rows.filter((r) => !r.done));
  const th = "py-3 pr-3 text-left text-[10px] font-bold uppercase tracking-wider text-gray-500 whitespace-nowrap";
  return (
    <div className={`${card} min-w-0 overflow-hidden`}>
      <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap border-b border-gray-100">
        <div>
          <h3 className="text-sm font-black text-gray-900">Project Register</h3>
          <p className="text-xs text-gray-500">{plural(rows.length, "project")} — open ones worst first, completed at the bottom. Click a row for the full story.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {HEALTH_ORDER.filter((lv) => c[lv]).map((lv) => (
            <span key={lv} className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-600">
              <span className="w-2 h-2 rounded-sm" style={{ background: HEALTH[lv].swatch }} />{HEALTH[lv].label} <b className="text-gray-800">{c[lv]}</b>
              <span className="text-gray-200 ml-1">|</span>
            </span>))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="border-b border-gray-100 bg-gray-50/70">
            <th className={th + " pl-5"}>Health</th>
            <th className={th}>Client · Project</th>
            <th className={th}>Activity</th>
            <th className={th}>Current status</th>
            <th className={th}>Next step</th>
            <th className={th}>Closure</th>
            <th className={th}>Responsible</th>
            <th className="w-8" />
          </tr></thead>
          <tbody>{sorted.map((r, i) => {
            const k = r.id ?? String(i);
            return <RegRow key={k} r={r} today={today} open={openRow === k} toggle={() => setOpenRow(openRow === k ? null : k)} rowActions={rowActions} />;
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

function RegRow({ r, today, open, toggle, rowActions }: { r: Judged; today: Date; open: boolean; toggle: () => void; rowActions?: RowActions }) {
  const lv: HealthLevel = r.done ? "on_track" : r.health;
  return (
    <>
      <tr onClick={toggle} className={`border-b border-gray-50 align-top cursor-pointer transition-colors ${open ? "bg-orange-50/40" : "hover:bg-orange-50/25"} ${r.done ? "opacity-70" : ""}`}>
        <td className="py-3 pr-3 pl-5 relative">
          <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: r.done ? "transparent" : HEALTH[lv].swatch }} />
          <StatusPill r={r} />
        </td>
        <td className="py-3 pr-3 min-w-[150px]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{r.client}</p>
          <p className="font-bold text-gray-900">{r.project}</p>
          {r.type && <span className="inline-block mt-1 text-[9px] font-bold uppercase tracking-wider text-gray-500 bg-gray-100 rounded px-1.5 py-0.5">{r.type}</span>}
        </td>
        <td className="py-3 pr-3 text-gray-700 min-w-[150px] max-w-[220px]">{r.activity ?? <span className="text-gray-400">—</span>}</td>
        <td className="py-3 pr-3 text-gray-600 min-w-[180px] max-w-[300px]"><p className="line-clamp-2" title={r.status ?? ""}>{r.status ?? <span className="text-gray-400">—</span>}</p></td>
        <td className="py-3 pr-3"><Due r={r} field="timeline" today={today} /></td>
        <td className="py-3 pr-3"><Due r={r} field="closure" today={today} /></td>
        <td className="py-3 pr-3 min-w-[110px]"><People owner={r.owner} /></td>
        <td className="py-3 pr-3"><ChevronDown size={14} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} /></td>
      </tr>
      {open && (
        <tr className="bg-orange-50/20 border-b border-orange-100">
          <td colSpan={8} className="px-5 py-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Detail title={r.done ? "Completed" : `Why it is ${HEALTH[lv].label.toLowerCase()}`}>
                {r.done ? <p className="text-xs text-gray-600">Final status: <b>{r.final}</b>. Completed projects are not judged.</p>
                  : <ul className="flex flex-col gap-1">{r.reasons.map((x, j) => <li key={j} className={`text-xs font-semibold ${HEALTH[x.level].text}`}>● {x.text}</li>)}</ul>}
              </Detail>
              <Detail title="Dates">
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-gray-400">Next step</dt><dd><Due r={r} field="timeline" today={today} /></dd>
                  <dt className="text-gray-400">Closure</dt><dd><Due r={r} field="closure" today={today} /></dd>
                  <dt className="text-gray-400">Final status</dt><dd className="text-gray-700">{r.final ?? "Open"}</dd>
                </dl>
              </Detail>
              <Detail title="Remarks">
                <p className="text-xs text-gray-600 whitespace-pre-line leading-relaxed">{r.remarks ?? "No remarks recorded."}</p>
                {r.status && r.status.length > 60 && <p className="text-xs text-gray-600 mt-2 pt-2 border-t border-gray-100"><b className="text-gray-700">Status:</b> {r.status}</p>}
              </Detail>
            </div>
            {(rowActions || r.updated_at) && (
              <div className="flex items-center justify-between gap-3 mt-3">
                <p className="text-[10px] text-gray-400">
                  {r.sample ? "Sample row — delete or edit it when the real data is in" : r.imported ? "Imported from the sheet" : "Added in the portal"}
                  {r.updated_at && <> · last changed {fmtDay(r.updated_at.slice(0, 10))}{r.updated_by_name ? ` by ${r.updated_by_name}` : ""}</>}
                </p>
                {rowActions && r.id && (
                  <div className="flex items-center gap-1.5">
                    {r.can_edit !== false && <button onClick={(e) => { e.stopPropagation(); rowActions.onEdit(r); }}
                      className="flex items-center gap-1 text-[11px] font-semibold text-white px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400">
                      <Pencil size={11} /> Edit project
                    </button>}
                    {r.can_delete !== false && <button onClick={(e) => { e.stopPropagation(); rowActions.onDelete(r); }}
                      className="flex items-center gap-1 text-[11px] font-semibold text-gray-500 px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:border-red-200 hover:text-red-600">
                      <Trash2 size={11} /> Delete
                    </button>}
                  </div>)}
              </div>)}
          </td>
        </tr>)}
    </>
  );
}

function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-gray-100 rounded-xl p-3.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">{title}</p>
      {children}
    </div>
  );
}
