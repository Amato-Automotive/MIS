// Client Projects — the live module: fetches the synced rows and hands them to
// ProjectsPage. The page itself is data-agnostic (the preview feeds it sample
// rows), so everything about the API lives here.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { RefreshButton, SyncButton } from "@/components/ui/FilterBar";
import { formatDate } from "@/lib/format";
import { API_URL } from "../export/shared";
import ProjectsPage from "./ProjectsPage";
import ProjectsSheetTab from "./ProjectsSheetTab";
import type { ProjectRow } from "./model";

interface ItemsResponse {
  rows: ProjectRow[];
  sync: { registered: boolean; last_synced_at: string | null; last_sync_status: string | null };
}

// Register and remove are refused by the API for anyone else; hiding the tab
// is a convenience, not the control.
const MANAGERS = new Set(["superadmin", "management"]);

export default function ProjectsModule() {
  const { token, user } = useAuth();
  const toast = useToast();
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const canManage = MANAGERS.has(user?.role ?? "");

  const [data, setData] = useState<ItemsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`${API_URL}/projects/items`, { headers, signal: ctrl.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.detail ?? `Request failed (${res.status})`);
        setData(body);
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
      if (!res.ok) throw new Error(body.detail ?? "Sync failed");
      const n: number = body.warnings?.length ?? 0;
      const loaded = `${body.rows_inserted} projects across ${body.clients} clients`;
      if (n) toast.warning(`Synced — ${loaded}`,
        `${n} problem${n === 1 ? "" : "s"} in the sheet${canManage ? " — listed on the Data Source Sheet tab" : ""}`);
      else toast.success("Sync complete", loaded);
    } catch (e) {
      toast.error("Sync failed", e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
      refresh();
    }
  }, [syncing, headers, toast, canManage, refresh]);

  const sync = data?.sync;
  const notice = error ? (
    <><p className="font-semibold text-gray-600 mb-1">Could not load the projects</p><p>{error}</p></>
  ) : sync && !sync.registered ? (
    <>No projects sheet is connected yet. {canManage ? "Register the workbook on the Data Source Sheet tab." : "Ask a management user to connect it."}</>
  ) : data && data.rows.length === 0 ? (
    <>The sheet is connected but no projects have been loaded — press <b className="text-gray-600">Sync</b> to pull them.</>
  ) : undefined;

  return (
    <ProjectsPage
      rows={data?.rows ?? []}
      notice={notice}
      sheetTab={canManage ? <ProjectsSheetTab headers={headers} onSync={runSync} syncing={syncing} onChanged={refresh} /> : undefined}
      actions={<>
        {sync?.last_synced_at && (
          <span className="text-[10px] text-gray-500 hidden xl:block" title="Most recent sheet sync">
            Data as of {formatDate(sync.last_synced_at)}
          </span>
        )}
        <RefreshButton onClick={refresh} disabled={loading} />
        <SyncButton onClick={runSync} syncing={syncing} title="Pull the latest rows from the client projects workbook" />
      </>}
    />
  );
}
