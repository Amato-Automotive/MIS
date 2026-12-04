// Client Projects › Data Source Sheet — register the workbook, import from it,
// and read back what the last imports complained about. Management only: the
// API refuses add/remove to anyone else. The portal is the master copy: an
// import only adds rows not seen before, and removing the sheet keeps every
// project.
//
// The sync warnings are shown in full, not just counted — they are the list of
// things the team has to fix in their sheet.
import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, RefreshCw, History, CheckCircle2, XCircle, Clock, ExternalLink } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { formatDate } from "@/lib/format";
import Explain from "../oe-network/dealers/Explain";
import { API_URL, Panel } from "../export/shared";
import type { Company } from "./model";

interface Source {
  id: string; sheet_id: string; label: string; created_at: string | null;
  last_synced_at: string | null; last_sync_status: string | null;
  company_id: string | null; company_name: string | null;
}
interface HistoryItem {
  id: string; status: string; synced_at: string | null;
  rows_total: number | null; rows_inserted: number | null; warnings: string[];
}

const inputClass =
  "h-9 px-3 rounded-xl border border-gray-200 text-xs text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 transition-all";

function statusIcon(status: string | null) {
  if (status === "Done") return <CheckCircle2 size={13} className="text-green-500" />;
  if (status === "Failed") return <XCircle size={13} className="text-red-500" />;
  if (status) return <Clock size={13} className="text-amber-500" />;
  return null;
}

export default function ProjectsSheetTab({ headers, onSync, syncing, onChanged, companies = [] }: {
  headers: Record<string, string>; onSync: () => Promise<void>; syncing: boolean; onChanged: () => void;
  companies?: Company[];
}) {
  const toast = useToast();
  const [sources, setSources] = useState<Source[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [link, setLink] = useState("");
  const [newCoId, setNewCoId] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [openLog, setOpenLog] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, h] = await Promise.all([
      fetch(`${API_URL}/projects/sheet-sources`, { headers }),
      fetch(`${API_URL}/projects/sync-history`, { headers }),
    ]);
    if (s.ok) setSources(await s.json());
    if (h.ok) {
      const items: HistoryItem[] = await h.json();
      setHistory(items);
      setOpenLog((cur) => cur ?? items[0]?.id ?? null);   // the newest run’s warnings are why anyone comes here
    }
  }, [headers]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!syncing) load(); }, [syncing, load]);

  const add = async () => {
    setAdding(true);
    try {
      const body: Record<string, unknown> = { sheet_url_or_id: link.trim() };
      if (newCoId) body.company_id = newCoId;
      const res = await fetch(`${API_URL}/projects/sheet-sources`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? "Could not register the sheet");
      setLink("");
      setNewCoId("");
      await load();
      await onSync();
    } catch (e) {
      toast.error("Could not add sheet", e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  };

  const remove = async (s: Source) => {
    if (!window.confirm(`Disconnect "${s.label}"? Every project stays in the portal; only further imports stop.`)) return;
    setDeleting(true);
    try {
      const res = await fetch(`${API_URL}/projects/sheet-sources/${s.id}`, { method: "DELETE", headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? "Delete failed");
      toast.success("Sheet disconnected", "All projects were kept");
      await load();
      onChanged();
    } catch (e) {
      toast.error("Could not remove sheet", e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  };

  // Group sources by company
  const registeredCoIds = new Set(sources.filter((s) => s.company_id).map((s) => s.company_id!));
  const unregisteredCompanies = companies.filter((c) => !registeredCoIds.has(c.id));

  return (
    <div className="flex flex-col gap-4">
      <Panel title="OEM Dashboard Workbooks"
        sub="One workbook per company (RP / SRN / YS). One tab per client; tab name = client name; MASTER SUMMARY is ignored.">
        {/* Registered sheets */}
        {sources.length > 0 && (
          <ul className="divide-y divide-gray-50 mb-3">
            {sources.map((source) => (
              <li key={source.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {source.company_name && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded">
                        {source.company_name}
                      </span>
                    )}
                    <a href={`https://docs.google.com/spreadsheets/d/${source.sheet_id}`} target="_blank" rel="noreferrer"
                      className="text-xs font-semibold text-gray-700 hover:text-brand-orange inline-flex items-center gap-1">
                      {source.label} <ExternalLink size={11} />
                    </a>
                  </div>
                  <p className="text-[10px] text-gray-500 flex items-center gap-1 mt-0.5">
                    {statusIcon(source.last_sync_status)}
                    {source.last_synced_at ? `Last import ${formatDate(source.last_synced_at)}` : "Never imported"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button onClick={onSync} disabled={syncing}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-white px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 disabled:opacity-50 transition-all">
                    {syncing
                      ? <><div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Importing…</>
                      : <><RefreshCw size={11} /> Import</>}
                  </button>
                  <button onClick={() => remove(source)} disabled={deleting} title="Disconnect this sheet (projects are kept)"
                    className="flex items-center text-gray-500 hover:text-red-500 p-1.5 rounded-lg border border-transparent hover:border-red-100 transition-all disabled:opacity-40">
                    <Trash2 size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {/* Add new sheet */}
        {(unregisteredCompanies.length > 0 || companies.length === 0) && (
          <div className="bg-orange-50/50 rounded-xl p-3 my-2 flex flex-wrap gap-2">
            {companies.length > 0 && (
              <select value={newCoId} onChange={(e) => setNewCoId(e.target.value)} className={`${inputClass} w-28`}>
                <option value="">Company…</option>
                {unregisteredCompanies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
              </select>
            )}
            <input value={link} onChange={(e) => setLink(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/d/…" className={`${inputClass} flex-1 min-w-48`} />
            <button onClick={add} disabled={adding || !link.trim() || (companies.length > 0 && !newCoId)}
              className="flex items-center gap-1.5 text-xs font-semibold text-white px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 transition-all">
              <Plus size={13} /> {adding ? "Adding…" : "Add & Import"}
            </button>
          </div>
        )}
        <Explain>
          Every client tab needs the same header row: <b className="text-gray-700">Project/Model, On going activity, Type,
          Current Status, Timeline, Responsibility, Remarks, Project Closure Deadline, Final Project status</b>. Columns are
          found by name, so they may be reordered. Share each sheet <b className="text-gray-700">Restricted</b> with the MIS
          service account as an <b className="text-gray-700">Editor</b> — never &ldquo;anyone with the link&rdquo;. <b className="text-gray-700">The portal is
          the master copy:</b> an import only adds rows it has not added before. It never changes or removes a project
          edited or deleted in the portal, so after the first import keep the projects up to date in the portal itself.
        </Explain>
      </Panel>

      <Panel title="Import History" sub="The last few runs. Warnings are problems in the sheet itself — pass them to the team.">
        {history.length === 0 ? (
          <p className="text-xs text-gray-500 py-3">No imports yet.</p>
        ) : (
          <div className="flex flex-col">
            {history.map((h) => (
              <div key={h.id} className="border-b border-gray-50 last:border-0">
                <button onClick={() => setOpenLog(openLog === h.id ? null : h.id)}
                  className="w-full flex items-center gap-3 py-2.5 text-left text-xs hover:bg-orange-50/40 rounded-lg px-1 -mx-1">
                  <History size={13} className="text-gray-400 shrink-0" />
                  <span className="flex items-center gap-1 w-20 shrink-0">{statusIcon(h.status)}<span className="text-gray-600">{h.status}</span></span>
                  <span className="text-gray-500 flex-1">{h.synced_at ? formatDate(h.synced_at) : "—"}</span>
                  <span className="text-gray-600 w-36 text-right">{h.rows_inserted ?? 0} new of {h.rows_total ?? 0}</span>
                  <span className={`w-28 text-right ${h.warnings.length ? "text-amber-600 font-semibold" : "text-gray-500"}`}>
                    {h.warnings.length ? `${h.warnings.length} warning${h.warnings.length === 1 ? "" : "s"}` : "no warnings"}
                  </span>
                </button>
                {openLog === h.id && h.warnings.length > 0 && (
                  <div className="mb-3 bg-amber-50 border border-amber-100 rounded-xl p-3">
                    {h.warnings.map((w, i) => <p key={i} className="text-[11px] text-amber-700">{w}</p>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
