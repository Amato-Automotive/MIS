// OEM Dashboard › Client Sheets — the agreed format workbook, in the portal:
// one tab per client, the same nine columns in the same order, and every row
// editable. A MASTER SUMMARY tab lists every client's rows together, like the
// workbook's own summary tab.
import { useMemo, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Panel, HealthPill, fmtDay } from "../export/shared";
import { judgeAll, type ClientMaster, type ProjectRow } from "./model";

const SUMMARY = "__summary__";
const COLS = ["Project/Model", "On going activity", "Type", "Current Status", "Timeline", "Responsibility",
  "Remarks", "Project Closure Deadline", "Final Project status"];

export default function ClientSheetsTab({ rows, clients, today = new Date(), onAdd, onEdit, onDelete }: {
  rows: ProjectRow[]; clients: ClientMaster[]; today?: Date;
  onAdd: (client: string) => void; onEdit: (r: ProjectRow) => void; onDelete: (r: ProjectRow) => void;
}) {
  // Clients from the master list first (in its order), then any name only typed on a row.
  const names = useMemo(() => {
    const seen = new Set(clients.map((c) => c.name));
    return [...clients.map((c) => c.name), ...[...new Set(rows.map((r) => r.client))].filter((n) => !seen.has(n)).sort()];
  }, [clients, rows]);
  const [pick, setPick] = useState<string>(SUMMARY);
  const judged = useMemo(() => judgeAll(rows, today), [rows, today]);
  const count = (n: string) => rows.filter((r) => r.client === n).length;
  const shown = pick === SUMMARY ? judged : judged.filter((r) => r.client === pick);
  const summary = pick === SUMMARY;

  const th = "py-2.5 pr-3 text-left text-[10px] font-bold uppercase tracking-wider text-gray-500 whitespace-nowrap";
  const td = "py-2 pr-3 align-top";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5 bg-white border border-orange-100 rounded-2xl p-2 shadow-sm">
        {[SUMMARY, ...names].map((n) => (
          <button key={n} onClick={() => setPick(n)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition-all ${pick === n
              ? "bg-brand-orange text-white shadow-sm" : "text-gray-600 hover:bg-orange-50"}`}>
            {n === SUMMARY ? "MASTER SUMMARY" : n}
            <span className={`ml-1.5 text-[10px] ${pick === n ? "text-white/80" : "text-gray-400"}`}>{n === SUMMARY ? rows.length : count(n)}</span>
          </button>))}
      </div>

      <Panel title={summary ? "Master Summary" : pick}
        sub={summary ? "Every client's rows together — pick a client above to work on its sheet"
          : `${shown.length} row${shown.length === 1 ? "" : "s"} — the same columns as the client's tab in the format workbook`}
        right={!summary ? (
          <button onClick={() => onAdd(pick)}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-white px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500">
            <Plus size={12} /> Add Row
          </button>) : undefined}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-gray-200 bg-gray-50/60">
              <th className={th + " pl-3"}>#</th>
              {summary && <th className={th}>Client</th>}
              {COLS.map((h) => <th key={h} className={th}>{h}</th>)}
              <th className={th}>Health</th>
              <th className="w-16" />
            </tr></thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.id ?? i} className="border-b border-gray-50 hover:bg-orange-50/30">
                  <td className={td + " pl-3 text-gray-400"}>{i + 1}</td>
                  {summary && <td className={td + " font-semibold text-gray-800 whitespace-nowrap"}>{r.client}</td>}
                  <td className={td + " font-semibold text-gray-800"}>{r.project}</td>
                  <td className={td + " text-gray-600 min-w-[180px]"}>{r.activity ?? ""}</td>
                  <td className={td + " text-gray-600 whitespace-nowrap"}>{r.type ?? ""}</td>
                  <td className={td + " whitespace-nowrap"}>{r.status ?? ""}</td>
                  <td className={td + " whitespace-nowrap"}>{r.timeline ? fmtDay(r.timeline) : ""}</td>
                  <td className={td + " whitespace-nowrap"}>{r.owner ?? ""}</td>
                  <td className={td + " text-gray-600 min-w-[180px]"}>{r.remarks ?? ""}</td>
                  <td className={td + " whitespace-nowrap"}>{r.closure ? fmtDay(r.closure) : ""}</td>
                  <td className={td + " whitespace-nowrap"}>{r.final ?? ""}</td>
                  <td className={td}><HealthPill level={r.done ? "on_track" : r.health} /></td>
                  <td className={td + " pr-2"}>
                    {r.id && (
                      <div className="flex items-center gap-0.5 justify-end">
                        {r.can_edit !== false && <button onClick={() => onEdit(r)} title="Edit row" className="p-1.5 rounded-lg text-gray-400 hover:text-brand-orange hover:bg-orange-50"><Pencil size={12} /></button>}
                        {r.can_delete !== false && <button onClick={() => onDelete(r)} title="Delete row" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={12} /></button>}
                      </div>)}
                  </td>
                </tr>))}
              {!shown.length && (
                <tr><td colSpan={summary ? 13 : 12} className="py-10 text-center text-gray-500">
                  {summary ? "No rows yet." : <>No rows for {pick} yet — <button onClick={() => onAdd(pick)} className="font-semibold text-brand-orange underline underline-offset-2">add the first one</button>.</>}
                </td></tr>)}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
