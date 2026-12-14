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
import type { ClientMaster, Company, OwnerMaster, ProjectRow, Scope, UserOption } from "./model";

interface ItemsResponse {
  rows: ProjectRow[];
  clients: ClientMaster[];
  owners: OwnerMaster[];
  users: UserOption[];
  scope: Scope;
  sync: { registered: boolean; last_synced_at: string | null; last_sync_status: string | null };
}

// Who sees what comes from the API (`scope`), which enforces it; hiding controls
// here is a convenience. Managers run everything and appoint company heads, a head
// runs their own company, a responsible person works on the projects naming them.

const uniq = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].sort();

export default function ProjectsModule() {
  const { token } = useAuth();
  const toast = useToast();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const [data, setData] = useState<ItemsResponse | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedCompany, setSelectedCompany] = useState<string>("");
  const [editing, setEditing] = useState<ProjectDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const scope = data?.scope;
  const isManager = !!scope?.manager, canManage = !!scope?.can_manage, isViewer = !!scope?.viewer;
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
        const [items, clients, owners, users, cos] = await Promise.all([
          get("items"), get("clients"), get("owners"), get("users"), get("companies"),
        ]);
        setData({ ...items, clients, owners, users });
        setCompanies(cos);
        setError(null);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [headers, refreshKey]);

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
        `${n} problem${n === 1 ? "" : "s"} in the sheet — listed on the Data Source Sheet tab`);
      else toast.success("Import complete", loaded);
    } catch (e) {
      toast.error("Import failed", e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
      refresh();
    }
  }, [syncing, headers, toast, refresh]);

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

  const allRows = data?.rows ?? [];
  // Company filter: when multiple companies exist and the user can see all of them, show a picker
  const showCompanyFilter = companies.length > 1 && (canManage || isViewer);
  const filteredRows = useMemo(() => {
    if (!selectedCompany || !showCompanyFilter) return allRows;
    // Filter by company: match the client's company via the clients list
    const clientsInCo = new Set(
      (data?.clients ?? []).filter((c) => c.company_id === selectedCompany).map((c) => c.name)
    );
    return allRows.filter((r) => clientsInCo.has(r.client));
  }, [allRows, selectedCompany, showCompanyFilter, data]);

  const rows = filteredRows;
  const clients = useMemo(() => data?.clients ?? [], [data]);
  const owners = useMemo(() => data?.owners ?? [], [data]);
  const suggest = useMemo(() => ({
    clients: clients.map((c) => c.name),
    types: uniq(allRows.map((r) => r.type)),
    owners: uniq([...allRows.map((r) => r.owner), ...owners.map((o) => o.name), scope?.person ?? null]),
    statuses: uniq(allRows.map((r) => r.status)),
  }), [allRows, clients, owners, scope]);
  // A responsible person starts with their own name filled in; the API insists on it.
  const blank = (client = ""): ProjectDraft =>
    ({ ...EMPTY_DRAFT, client, owner: canManage ? null : scope?.person ?? null });
  const editRow = (r: ProjectRow) => setEditing({ id: r.id, client: r.client, project: r.project, activity: r.activity,
    type: r.type, status: r.status, timeline: r.timeline, owner: r.owner, remarks: r.remarks, closure: r.closure, final: r.final });

  const sync = data?.sync;
  const notice = error ? (
    <><p className="font-semibold text-gray-600 mb-1">Could not load the projects</p><p>{error}</p></>
  ) : scope && !scope.all && !canManage && !scope.person ? (
    <><p className="font-semibold text-gray-600 mb-1">Your login is not set up for the OEM Dashboard yet</p>
      <p>Ask your company head to add you under <b>Clients &amp; People</b>.</p></>
  ) : scope && !scope.all && !canManage && !scope.clients?.length ? (
    <><p className="font-semibold text-gray-600 mb-1">No projects name {scope.person} yet</p>
      <p>Your projects appear here once <b>{scope.person}</b> is in their Responsibility. Your company head can also tick clients for you to add projects to.</p></>
  ) : data && rows.length === 0 && !isViewer ? (
    <>No projects yet{!isManager ? <> — press <b className="text-gray-600">Add Project</b></> : sync?.registered
      ? <> — press <b className="text-gray-600">Import</b> to pull them from the workbook, or <b className="text-gray-600">Add Project</b></>
      : <> — connect the workbook on the Data Source Sheet tab, or <b className="text-gray-600">Add Project</b></>}.</>
  ) : undefined;

  return (
    <>
      <ProjectsPage
        rows={rows}
        sample={rows.some((r) => r.sample)}
        notice={notice}
        viewer={isViewer}
        rowActions={isViewer ? undefined : { onEdit: editRow, onDelete: remove }}
        companyFilter={showCompanyFilter ? (
          <div className="flex items-center gap-2">
            {companies.map((co) => (
              <button key={co.id} onClick={() => setSelectedCompany(selectedCompany === co.id ? "" : co.id)}
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-all ${
                  selectedCompany === co.id
                    ? "bg-orange-500 border-orange-500 text-white"
                    : "bg-white border-gray-200 text-gray-600 hover:border-orange-300"}`}>
                {co.name}
              </button>
            ))}
            {selectedCompany && (
              <button onClick={() => setSelectedCompany("")}
                className="text-[11px] text-gray-500 hover:text-gray-700 px-1">All</button>
            )}
          </div>
        ) : undefined}
        extraTabs={isViewer ? [] : [
          { id: "client-sheets", label: "Client Sheets", subtitle: "The format workbook in the portal — one tab per client, every row editable",
            node: <ClientSheetsTab rows={rows} clients={clients} onAdd={(client) => setEditing(blank(client))}
              onEdit={editRow} onDelete={remove} /> },
          ...(canManage ? [{ id: "masters", label: "Clients & People", subtitle: "Company heads, clients, and the people responsible for projects",
            node: <MastersTab headers={headers} clients={clients} owners={owners} users={data?.users ?? []} companies={companies}
              rows={allRows} manager={isManager} onChanged={refresh} /> }] : []),
        ]}
        sheetTab={isManager ? <ProjectsSheetTab headers={headers} onSync={runSync} syncing={syncing} onChanged={refresh} companies={companies} /> : undefined}
        actions={<>
          {sync?.last_synced_at && (
            <span className="text-[10px] text-gray-500 hidden xl:block" title="Most recent import from the workbook">
              Last import {formatDate(sync.last_synced_at)}
            </span>
          )}
          {scope?.viewer && (
            <span className="text-[10px] text-orange-600 font-semibold hidden lg:block">View only</span>
          )}
          {scope && !scope.all && (
            <span className="text-[10px] text-gray-500 hidden lg:block">
              Showing {canManage
                ? <><b className="text-gray-700">{companies.map((c) => c.name).join(", ")}</b>{scope.person && " and your own projects"}</>
                : <><b className="text-gray-700">{scope.person}</b>’s projects</>}
            </span>
          )}
          <RefreshButton onClick={refresh} disabled={loading} />
          {isManager && sync?.registered && (
            <button onClick={runSync} disabled={syncing} title="Add rows from the workbook that are not here yet — never overwrites portal edits"
              className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:border-orange-300 disabled:opacity-50 transition-all">
              {syncing ? <div className="w-3 h-3 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" /> : <Download size={11} />}
              {syncing ? "Importing…" : "Import"}
            </button>
          )}
          {!isViewer && (scope?.all || !!scope?.clients?.length) && (
            <button onClick={() => setEditing(blank())}
              className="flex items-center gap-1.5 text-[11px] font-semibold text-white px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 transition-all">
              <Plus size={12} /> Add Project
            </button>
          )}
        </>}
      />
      <AnimatePresence>
        {editing && <ProjectForm key={editing.id ?? "new"} initial={editing} suggest={suggest} saving={saving}
          hint={canManage ? <>A client not in the list? Add it on the <b>Clients &amp; People</b> tab. Separate several people with “/”.</>
            : <>Keep your own name in Responsibility. Separate several people with “/”.</>}
          onSave={save} onClose={() => setEditing(null)} />}
      </AnimatePresence>
    </>
  );
}
