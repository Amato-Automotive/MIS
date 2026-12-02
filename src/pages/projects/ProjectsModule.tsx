// OEM Dashboard — the live module: fetches the rows, owns add / edit / delete,
// and hands the rows to ProjectsPage. The page itself is data-agnostic (the
// preview feeds it sample rows), so everything about the API lives here.
//
// The portal is the master copy. The workbook is an import that only adds rows
// it has not added before; it never overwrites what was edited here.
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Plus, Download } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { RefreshButton } from "@/components/ui/FilterBar";
import { formatDate } from "@/lib/format";
import { API_URL } from "../export/shared";
import ProjectsPage from "./ProjectsPage";
import ProjectsSheetTab from "./ProjectsSheetTab";
import ProjectForm, { EMPTY_DRAFT, type ProjectDraft } from "./ProjectForm";
import ClientSheetsTab from "./ClientSheetsTab";
import MastersTab from "./MastersTab";
import type { ClientMaster, OwnerMaster, ProjectRow, Scope, UserOption } from "./model";

interface ItemsResponse {
  rows: ProjectRow[];
  clients: ClientMaster[];
  owners: OwnerMaster[];
  users: UserOption[];
  scope: Scope;
  sync: { registered: boolean; last_synced_at: string | null; last_sync_status: string | null };
}

// Managers (superadmin, management, OEM admins) see every client and own the
// lists, the sheet and the import. Anyone
// else sees only the clients assigned to the person their login is linked to.
// The API enforces all of it; hiding controls here is a convenience.
const MANAGERS = new Set(["superadmin", "management"]);

const uniq = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].sort();

export default function ProjectsModule() {
  const { token, user } = useAuth();
  const toast = useToast();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const canManage = MANAGERS.has(user?.role ?? "") || (user?.modules ?? []).includes("projects_admin");

  const [data, setData] = useState<ItemsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [editing, setEditing] = useState<ProjectDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    (async () => {
      try {
        const get = async (path: string) => {
          const res = await fetch(`${API_URL}/projects/${path}`, { headers, signal: ctrl.signal });
          const body = await res.json();
          if (!res.ok) throw new Error(body.detail ?? `Request failed (${res.status})`);
          return body;
        };
        const [items, clients, owners, users] = await Promise.all([get("items"), get("clients"), get("owners"),
          canManage ? get("users") : Promise.resolve([])]);
        setData({ ...items, clients, owners, users });
        setError(null);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [headers, refreshKey, canManage]);

  const runSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch(`${API_URL}/projects/sync`, { method: "POST", headers });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail ?? "Import failed");
      const n: number = body.warnings?.length ?? 0;
      const loaded = body.rows_inserted
        ? `${body.rows_inserted} new project${body.rows_inserted === 1 ? "" : "s"} added · ${body.rows_skipped} already here`
        : `No new rows — all ${body.rows_total} are already here`;
      if (n) toast.warning(`Imported — ${loaded}`,
        `${n} problem${n === 1 ? "" : "s"} in the sheet${canManage ? " — listed on the Data Source Sheet tab" : ""}`);
      else toast.success("Import complete", loaded);
    } catch (e) {
      toast.error("Import failed", e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
      refresh();
    }
  }, [syncing, headers, toast, canManage, refresh]);

  const save = useCallback(async (d: ProjectDraft) => {
    setSaving(true);
    try {
      const { id, ...fields } = d;
      const res = await fetch(`${API_URL}/projects/items${id ? `/${id}` : ""}`, {
        method: id ? "PUT" : "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const body = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(body.detail)
          ? body.detail.map((x: { loc?: string[]; msg: string }) => `${x.loc?.slice(-1)[0] ?? ""}: ${x.msg}`).join("; ")
          : body.detail;
        throw new Error(detail ?? "Save failed");
      }
      toast.success(id ? "Project updated" : "Project added", `${body.client} · ${body.project}`);
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error("Could not save the project", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [headers, toast, refresh]);

  const remove = useCallback(async (r: ProjectRow) => {
    if (!r.id || !window.confirm(`Delete "${r.client} · ${r.project}"?${r.imported ? "\n\nIt will not come back on the next sheet import." : ""}`)) return;
    try {
      const res = await fetch(`${API_URL}/projects/items/${r.id}`, { method: "DELETE", headers });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail ?? "Delete failed");
      toast.success("Project deleted", `${r.client} · ${r.project}`);
      refresh();
    } catch (e) {
      toast.error("Could not delete the project", e instanceof Error ? e.message : String(e));
    }
  }, [headers, toast, refresh]);

  const rows = data?.rows ?? [];
  const clients = useMemo(() => data?.clients ?? [], [data]);
  const owners = useMemo(() => data?.owners ?? [], [data]);
  const suggest = useMemo(() => ({
    clients: clients.map((c) => c.name), types: uniq(rows.map((r) => r.type)), owners: owners.map((o) => o.name),
  }), [rows, clients, owners]);
  const editRow = (r: ProjectRow) => setEditing({ id: r.id, client: r.client, project: r.project, activity: r.activity,
    type: r.type, status: r.status, timeline: r.timeline, owner: r.owner, remarks: r.remarks, closure: r.closure, final: r.final });

  const sync = data?.sync;
  const scope = data?.scope;
  const notice = error ? (
    <><p className="font-semibold text-gray-600 mb-1">Could not load the projects</p><p>{error}</p></>
  ) : scope && !scope.all && !scope.person ? (
    <><p className="font-semibold text-gray-600 mb-1">Your login is not linked to a responsible person yet</p>
      <p>Ask a management user to link you on the <b>Clients &amp; People</b> tab and assign your clients.</p></>
  ) : scope && !scope.all && !scope.clients?.length ? (
    <><p className="font-semibold text-gray-600 mb-1">No clients assigned to {scope.person} yet</p>
      <p>Ask a management user to assign your clients on the <b>Clients &amp; People</b> tab.</p></>
  ) : data && rows.length === 0 ? (
    <>No projects yet — press <b className="text-gray-600">Add Project</b>{!canManage ? null : sync?.registered
      ? <>, or <b className="text-gray-600">Import</b> to pull them from the workbook</>
      : <>, or connect the workbook on the Data Source Sheet tab to import them</>}.</>
  ) : undefined;

  return (
    <>
      <ProjectsPage
        rows={rows}
        sample={rows.some((r) => r.sample)}
        notice={notice}
        rowActions={{ onEdit: editRow, onDelete: remove }}
        extraTabs={[
          { id: "client-sheets", label: "Client Sheets", subtitle: "The format workbook in the portal — one tab per client, every row editable",
            node: <ClientSheetsTab rows={rows} clients={clients} onAdd={(client) => setEditing({ ...EMPTY_DRAFT, client })}
              onEdit={editRow} onDelete={remove} /> },
          ...(canManage ? [{ id: "masters", label: "Clients & People", subtitle: "Clients, responsible persons, and which clients each person sees",
            node: <MastersTab headers={headers} clients={clients} owners={owners} users={data?.users ?? []} onChanged={refresh} /> }] : []),
        ]}
        sheetTab={canManage ? <ProjectsSheetTab headers={headers} onSync={runSync} syncing={syncing} onChanged={refresh} /> : undefined}
        actions={<>
          {sync?.last_synced_at && (
            <span className="text-[10px] text-gray-500 hidden xl:block" title="Most recent import from the workbook">
              Last import {formatDate(sync.last_synced_at)}
            </span>
          )}
          {scope && !scope.all && scope.person && (
            <span className="text-[10px] text-gray-500 hidden lg:block" title={`Clients assigned to ${scope.person}`}>
              Showing <b className="text-gray-700">{scope.clients?.join(", ") || "no clients"}</b>
            </span>
          )}
          <RefreshButton onClick={refresh} disabled={loading} />
          {canManage && sync?.registered && (
            <button onClick={runSync} disabled={syncing} title="Add rows from the workbook that are not here yet — never overwrites portal edits"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:border-orange-300 disabled:opacity-50 transition-all">
              {syncing ? <div className="w-3 h-3 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" /> : <Download size={11} />}
              {syncing ? "Importing…" : "Import"}
            </button>
          )}
          {(scope?.all || !!scope?.clients?.length) && <button onClick={() => setEditing({ ...EMPTY_DRAFT })}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-white px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 transition-all">
            <Plus size={12} /> Add Project
          </button>}
        </>}
      />
      <AnimatePresence>
        {editing && <ProjectForm key={editing.id ?? "new"} initial={editing} suggest={suggest} saving={saving}
          onSave={save} onClose={() => setEditing(null)} />}
      </AnimatePresence>
    </>
  );
}
