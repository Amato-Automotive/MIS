// OEM Dashboard › Clients & People — who runs each company, its clients, and the
// people responsible for projects. Managers see every company and appoint the
// heads; a company head sees only their own company here (the API enforces it).
// Renaming a client or a person renames it on their projects; a client still in
// use cannot be deleted.
// Access: a person with a login sees and edits the projects that name them in
// Responsibility. Ticked clients are the ones they may add new projects to.
import { useMemo, useState } from "react";
import { Plus, Pencil, Trash2, Check, X, ArrowUp, ArrowDown, Phone, Mail, KeyRound, UserCircle2, UserPlus, Copy, Search } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { API_URL, Panel } from "../export/shared";
import { namesNotListed, type ClientMaster, type Company, type OwnerMaster, type ProjectRow, type UserOption } from "./model";

const inp = "h-8 px-2.5 rounded-lg border border-gray-200 text-xs text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 bg-white";
const addBtn = "flex items-center gap-1 text-[11px] font-semibold text-white px-3 h-8 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50";
const icon = "p-1.5 rounded-lg text-gray-400 disabled:opacity-30";

type Send = (path: string, method: string, body?: unknown) => Promise<boolean>;

export default function MastersTab({ headers, clients, owners, users, companies, rows, manager, onChanged }: {
  headers: Record<string, string>; clients: ClientMaster[]; owners: OwnerMaster[]; users: UserOption[];
  companies: Company[]; rows: ProjectRow[]; manager: boolean; onChanged: () => void;
}) {
  const toast = useToast();
  const send: Send = async (path, method, body) => {
    try {
      const res = await fetch(`${API_URL}/projects/${path}`, {
        method, headers: { ...headers, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Request failed");
      if (data.projects_renamed) toast.success("Renamed", `Updated on ${data.projects_renamed} project${data.projects_renamed === 1 ? "" : "s"}`);
      onChanged();
      return true;
    } catch (e) {
      toast.error("Could not save", e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  /** Create a login for a person; returns the one-time password, or null on failure. */
  const createLogin = async (ownerId: string, email: string): Promise<Created | null> => {
    try {
      const res = await fetch(`${API_URL}/projects/owners/${ownerId}/login`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Could not create the login");
      onChanged();
      return { name: data.name, email: data.email, password: data.temp_password ?? null };
    } catch (e) {
      toast.error("Could not create login", e instanceof Error ? e.message : String(e));
      return null;
    }
  };

  return (
    <div className="flex flex-col gap-4">
    {manager && <Heads companies={companies} users={users} send={send} />}
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      <Clients clients={clients} companies={companies} send={send} />
      <Owners owners={owners} clients={clients} users={users} companies={companies} rows={rows} send={send} createLogin={createLogin} />
    </div>
    </div>
  );
}

// ── Company management (managers only) ─────────────────────────────────────────────

function Heads({ companies, users, send }: { companies: Company[]; users: UserOption[]; send: Send }) {
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>, after?: () => void) => { setBusy(true); if (await fn()) after?.(); setBusy(false); };
  // A super admin always sees every company. A management login can be put on
  // one company's management; from then on it sees that company only.
  const eligible = users.filter((u) => u.role !== "superadmin");
  return (
    <Panel title="Company Management" sub="The company's management sees everything in that company and manages its team: adds clients and the people responsible for projects. They see nothing of the other companies.">
      <ul className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {companies.map((co) => (
          <li key={co.id} className="rounded-xl border border-gray-100 p-3">
            <p className="text-xs font-bold text-gray-800">{co.name}
              <span className="ml-2 text-[10px] font-normal text-gray-500">{co.clients} clients · {co.projects} projects</span></p>
            <ul className="my-2 flex flex-col gap-1">
              {co.heads.map((h) => (
                <li key={h.id} className="flex items-center gap-1.5 text-xs text-gray-700">
                  <UserCircle2 size={12} className="text-orange-500 shrink-0" />
                  <span className="flex-1 min-w-0 truncate" title={h.email}><b>{h.name}</b> <span className="text-[10px] text-gray-500">{h.email}</span></span>
                  <button disabled={busy} title={`Remove ${h.name} from ${co.name} management`}
                    onClick={() => window.confirm(`Remove ${h.name} from ${co.name} management? They will no longer see this company${h.role === "management" ? " (as a management login they go back to seeing every company)" : ""}.`)
                      && run(() => send(`companies/${co.id}/admins/${h.id}`, "DELETE"))}
                    className={`${icon} hover:text-red-600 hover:bg-red-50`}><X size={12} /></button>
                </li>))}
              {!co.heads.length && <li className="text-[11px] text-amber-600">No management added yet</li>}
            </ul>
            <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (pick[co.id]) run(() => send(`companies/${co.id}/admins`, "POST", { user_id: pick[co.id] }), () => setPick({ ...pick, [co.id]: "" })); }}>
              <LoginSearch label={`Management of ${co.name}`} value={pick[co.id] ?? ""} onChange={(id) => setPick({ ...pick, [co.id]: id })}
                options={eligible.filter((u) => !co.heads.some((h) => h.id === u.id))} />
              <button type="submit" disabled={busy || !pick[co.id]} className={addBtn}>Add</button>
            </form>
          </li>))}
      </ul>
      <p className="mt-3 text-[11px] text-gray-500">A management login added here sees only this company on the OEM Dashboard. Someone not in the list? Create their login on the <b>Users</b> page first.</p>
    </Panel>
  );
}

/** Type a name or email, pick from the matches. `value` is the chosen login's id. */
function LoginSearch({ label, value, onChange, options }: {
  label: string; value: string; onChange: (id: string) => void; options: UserOption[] }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const chosen = options.find((u) => u.id === value);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = options.filter((u) => words.every((w) => `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(w)));
  const choose = (u: UserOption) => { onChange(u.id); setQ(""); setOpen(false); };
  return (
    <div className="relative flex-1 min-w-0">
      <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
      <input aria-label={label} value={chosen && !open ? chosen.name : q} placeholder="Search name or email…"
        onFocus={() => { setOpen(true); setQ(""); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange(""); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && open && hits.length) { e.preventDefault(); choose(hits[0]); }
          if (e.key === "Escape") setOpen(false);
        }}
        className={`${inp} w-full pl-7 ${chosen && !open ? "font-semibold" : ""}`} />
      {open && (
        <ul className="absolute z-20 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-gray-200 rounded-lg shadow-lg py-1">
          {hits.slice(0, 30).map((u) => (
            <li key={u.id}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); choose(u); }}
                className="w-full text-left px-2.5 py-1.5 hover:bg-orange-50 flex flex-col">
                <span className="text-xs font-semibold text-gray-800">{u.name}
                  {u.role === "management" && <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-orange-600 bg-orange-50 rounded px-1 py-0.5">Management</span>}</span>
                <span className="text-[10px] text-gray-500">{u.email}</span>
              </button>
            </li>))}
          {!hits.length && <li className="px-2.5 py-2 text-[11px] text-gray-500">No login matches “{q}”</li>}
          {hits.length > 30 && <li className="px-2.5 py-1.5 text-[10px] text-gray-500">{hits.length - 30} more — keep typing</li>}
        </ul>)}
    </div>
  );
}

/** The company, when there is only one to choose. */
const only = (companies: Company[]) => (companies.length === 1 ? companies[0].id : "");

// ── Clients ───────────────────────────────────────────────────────────────────

function Clients({ clients, companies, send }: { clients: ClientMaster[]; companies: Company[]; send: Send }) {
  const [name, setName] = useState("");
  const [coId, setCoId] = useState(only(companies));
  const [edit, setEdit] = useState<{ id: string; name: string; company_id: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>, after?: () => void) => { setBusy(true); if (await fn()) after?.(); setBusy(false); };

  // Swap sort_order with the neighbour; equal orders get spread out first.
  const move = (i: number, dir: -1 | 1) => {
    const a = clients[i], b = clients[i + dir];
    const oa = a.sort_order === b.sort_order ? (i + dir) * 10 : b.sort_order;
    const ob = a.sort_order === b.sort_order ? i * 10 : a.sort_order;
    run(async () => (await send(`clients/${a.id}`, "PUT", { name: a.name, sort_order: oa, company_id: a.company_id }))
      && send(`clients/${b.id}`, "PUT", { name: b.name, sort_order: ob, company_id: b.company_id }));
  };

  const coLabel = (id: string | null) => companies.find((c) => c.id === id)?.name ?? null;

  return (
    <Panel title="Clients" sub="One per tab of the format workbook, in the order the Client Sheets tab shows them">
      <form className="flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => send("clients", "POST", { name, company_id: coId || null }), () => setName("")); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New client, e.g. TATA" maxLength={80} className={`${inp} flex-1`} />
        {companies.length > 1 && (
          <select value={coId} onChange={(e) => setCoId(e.target.value)} className={`${inp} w-24`}>
            <option value="">Company</option>
            {companies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
          </select>
        )}
        <button type="submit" disabled={busy || !name.trim()} className={addBtn}><Plus size={12} /> Add</button>
      </form>
      <ul className="divide-y divide-gray-50">
        {clients.map((c, i) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            {edit?.id === c.id ? (
              <form className="flex items-center gap-1.5 flex-1" onSubmit={(e) => { e.preventDefault(); run(() => send(`clients/${c.id}`, "PUT", { name: edit.name, sort_order: c.sort_order, company_id: edit.company_id }), () => setEdit(null)); }}>
                <input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={80} className={`${inp} flex-1`} />
                {companies.length > 1 && (
                  <select value={edit.company_id ?? ""} onChange={(e) => setEdit({ ...edit, company_id: e.target.value || null })} className={`${inp} w-24`}>
                    <option value="">—</option>
                    {companies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
                  </select>
                )}
                <button type="submit" disabled={busy || !edit.name.trim()} className={`${icon} hover:text-green-600 hover:bg-green-50`} title="Save"><Check size={14} /></button>
                <button type="button" onClick={() => setEdit(null)} className={`${icon} hover:text-gray-600 hover:bg-gray-100`} title="Cancel"><X size={14} /></button>
              </form>
            ) : (<>
              <span className="flex-1 text-xs font-semibold text-gray-800">{c.name}</span>
              {companies.length > 1 && (
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${c.company_id ? "bg-orange-50 text-orange-600" : "text-gray-400"}`}>
                  {coLabel(c.company_id) ?? "—"}
                </span>
              )}
              <span className="text-[10px] text-gray-500 w-16 text-right">{c.projects}p</span>
              <button onClick={() => move(i, -1)} disabled={busy || i === 0} className={`${icon} hover:text-gray-700 hover:bg-gray-100`} title="Move up"><ArrowUp size={12} /></button>
              <button onClick={() => move(i, 1)} disabled={busy || i === clients.length - 1} className={`${icon} hover:text-gray-700 hover:bg-gray-100`} title="Move down"><ArrowDown size={12} /></button>
              <button onClick={() => setEdit({ id: c.id, name: c.name, company_id: c.company_id })} className={`${icon} hover:text-brand-orange hover:bg-orange-50`} title="Edit"><Pencil size={12} /></button>
              <button disabled={busy} onClick={() => window.confirm(`Delete client "${c.name}"?`) && run(() => send(`clients/${c.id}`, "DELETE"))}
                className={`${icon} hover:text-red-600 hover:bg-red-50`} title={c.projects ? "Has projects — move or delete them first" : "Delete"}><Trash2 size={12} /></button>
            </>)}
          </li>))}
        {!clients.length && <li className="py-6 text-center text-xs text-gray-500">No clients yet.</li>}
      </ul>
    </Panel>
  );
}

// ── Responsible persons ───────────────────────────────────────────────────────

interface Draft { id?: string; name: string; phone: string; email: string; company_id: string }
/** password is null when an existing MIS login was linked instead of a new one made. */
interface Created { name: string; email: string; password: string | null }

function Owners({ owners, clients, users, companies, rows, send, createLogin }: {
  owners: OwnerMaster[]; clients: ClientMaster[]; users: UserOption[]; companies: Company[]; rows: ProjectRow[]; send: Send;
  createLogin: (ownerId: string, email: string) => Promise<Created | null>;
}) {
  const [making, setMaking] = useState<{ id: string; email: string } | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const empty = (company_id: string): Draft => ({ name: "", phone: "", email: "", company_id });
  const [add, setAdd] = useState<Draft>(() => empty(only(companies)));
  const [edit, setEdit] = useState<Draft | null>(null);
  const [access, setAccess] = useState<{ id: string; user_id: string; client_ids: string[] } | null>(null);
  const coName = (id: string | null) => companies.find((c) => c.id === id)?.name ?? null;
  // Names already on this company's projects with nobody on the list to match them.
  const missing = useMemo(() => {
    if (!add.company_id) return [];
    const mine = new Set(clients.filter((c) => c.company_id === add.company_id).map((c) => c.name));
    return namesNotListed(rows.filter((r) => mine.has(r.client)),
      owners.filter((o) => o.company_id === add.company_id).map((o) => o.name));
  }, [rows, clients, owners, add.company_id]);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "?";
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>, after?: () => void) => { setBusy(true); if (await fn()) after?.(); setBusy(false); };
  const body = (d: Draft) => ({ name: d.name, phone: d.phone || null, email: d.email || null,
    ...(d.company_id ? { company_id: d.company_id } : {}) });

  const fields = (d: Draft, set: (d: Draft) => void, focus = false) => (<>
    <input autoFocus={focus} value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} placeholder="Name" maxLength={100} className={`${inp} flex-1 min-w-[120px]`} />
    <input value={d.phone} onChange={(e) => set({ ...d, phone: e.target.value })} placeholder="Phone" maxLength={50} className={`${inp} w-32`} />
    <input value={d.email} onChange={(e) => set({ ...d, email: e.target.value })} placeholder="Email" type="email" maxLength={200} className={`${inp} w-44`} />
    {companies.length > 1 && (
      <select aria-label="Company" value={d.company_id} onChange={(e) => set({ ...d, company_id: e.target.value })} className={`${inp} w-24`}>
        <option value="">Company</option>
        {companies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
      </select>)}
  </>);

  return (
    <Panel title="Responsible Persons" sub="With a login, a person sees and edits only the projects that name them in Responsibility. Spell the name as it is on the projects.">
      <form className="flex flex-wrap gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); if (add.name.trim()) run(() => send("owners", "POST", body(add)), () => setAdd(empty(add.company_id))); }}>
        {fields(add, setAdd)}
        <button type="submit" disabled={busy || !add.name.trim() || !add.company_id} className={addBtn}><Plus size={12} /> Add Person</button>
      </form>
      {missing.length > 0 && (
        <div className="mb-3 text-[11px] text-gray-500">
          <p className="mb-1">Named on {coName(add.company_id)}’s projects but not added yet — click to fill in:</p>
          <div className="flex flex-wrap gap-1">
            {missing.map((m) => (
              <button key={m.name} type="button" onClick={() => setAdd({ ...add, name: m.name })}
                className="px-2 py-0.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:border-orange-300">
                {m.name} <span className="text-gray-400">{m.projects}</span>
              </button>))}
          </div>
        </div>)}
      {created && (
        <div className="mb-3 p-3 rounded-xl bg-green-50 border border-green-100 text-xs text-green-800">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">{created.password
              ? <>Login created for {created.name}. Send them these details — the password is shown only once.</>
              : <>{created.name} already had an MIS login, so it is now linked. They sign in with their usual password.</>}</p>
            <button onClick={() => setCreated(null)} className="text-green-700 hover:text-green-900" title="Done"><X size={14} /></button>
          </div>
          <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[11px]">
            <span className="text-green-700">Link</span><span>https://mis.amatoautomotive.co.in</span>
            <span className="text-green-700">Email</span><span>{created.email}</span>
            {created.password && <><span className="text-green-700">Password</span><span className="font-bold">{created.password}</span></>}
          </div>
          <div className="flex items-center justify-between gap-2 mt-2">
            <p className="text-[11px] text-green-700">{created.password && "They will be asked to set their own password at first login. "}They see the projects that name them.</p>
            <button onClick={() => navigator.clipboard?.writeText(`Link: https://mis.amatoautomotive.co.in\nEmail: ${created.email}${created.password ? `\nPassword: ${created.password}` : ""}`)}
              className="shrink-0 flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-green-200 hover:border-green-400">
              <Copy size={11} /> Copy
            </button>
          </div>
        </div>)}
      <ul className="divide-y divide-gray-50">
        {owners.map((o) => (
          <li key={o.id} className="flex items-start gap-2 py-2">
            {edit?.id === o.id ? (
              <form className="flex flex-wrap items-center gap-1.5 flex-1" onSubmit={(e) => { e.preventDefault(); run(() => send(`owners/${o.id}`, "PUT", body(edit)), () => setEdit(null)); }}>
                {fields(edit, (d) => setEdit(d), true)}
                <button type="submit" disabled={busy || !edit.name.trim()} className={`${icon} hover:text-green-600 hover:bg-green-50`} title="Save"><Check size={14} /></button>
                <button type="button" onClick={() => setEdit(null)} className={`${icon} hover:text-gray-600 hover:bg-gray-100`} title="Cancel"><X size={14} /></button>
              </form>
            ) : (<>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-gray-800">{o.name}
                  {companies.length > 1 && <span className={`ml-2 text-[10px] font-semibold ${o.company_id ? "text-orange-600" : "text-amber-600"}`}>{coName(o.company_id) ?? "No company — edit to pick one"}</span>}</p>
                <p className="text-[10px] text-gray-500 flex flex-wrap gap-x-3">
                  {o.phone && <span className="inline-flex items-center gap-1"><Phone size={9} />{o.phone}</span>}
                  {o.email && <span className="inline-flex items-center gap-1"><Mail size={9} />{o.email}</span>}
                  {!o.phone && !o.email && <span>No contact details</span>}
                </p>
                <p className="text-[10px] mt-0.5 flex flex-wrap items-center gap-1">
                  <span className={`inline-flex items-center gap-1 ${o.user_id ? "text-gray-600" : "text-amber-600"}`}>
                    <UserCircle2 size={10} />{o.user_id ? `Login: ${o.user_email ?? o.user_name}` : "No login yet — use the green button to create one"}
                  </span>
                  {o.client_ids.length > 0 && <><span className="text-gray-400">·</span><span className="text-gray-500">can add to</span></>}
                  {o.client_ids.map((id) => <span key={id} className="px-1.5 py-px rounded bg-orange-50 text-orange-700 font-semibold">{clientName(id)}</span>)}
                </p>
                {access?.id === o.id && (
                  <div className="mt-2 p-3 rounded-xl bg-gray-50 border border-gray-100 flex flex-col gap-2.5">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
                      MIS login
                      <LoginSearch label="MIS login" value={access.user_id} options={users}
                        onChange={(id) => setAccess({ ...access, user_id: id })} />
                      {access.user_id && <button type="button" onClick={() => setAccess({ ...access, user_id: "" })}
                        className="text-[10px] font-semibold text-gray-500 hover:text-red-600 whitespace-nowrap">Unlink</button>}
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold text-gray-600 mb-1.5">Extra clients they may add projects to <span className="font-normal text-gray-500">(clients they already have projects with are always allowed)</span></p>
                      <div className="flex flex-wrap gap-1.5">
                        {clients.filter((c) => !o.company_id || c.company_id === o.company_id).map((c) => {
                          const on = access.client_ids.includes(c.id);
                          return (
                            <button key={c.id} type="button"
                              onClick={() => setAccess({ ...access, client_ids: on ? access.client_ids.filter((x) => x !== c.id) : [...access.client_ids, c.id] })}
                              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-all ${on
                                ? "bg-orange-500 border-orange-500 text-white" : "bg-white border-gray-200 text-gray-600 hover:border-orange-300"}`}>
                              {on && <Check size={10} className="inline mr-1 -mt-px" />}{c.name}
                            </button>);
                        })}
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setAccess(null)} className="text-[11px] font-semibold text-gray-600 px-3 h-8 rounded-lg hover:bg-gray-100">Cancel</button>
                      <button type="button" disabled={busy}
                        onClick={() => run(() => send(`owners/${o.id}`, "PUT", { name: o.name, phone: o.phone, email: o.email,
                          user_id: access.user_id || null, client_ids: access.client_ids }), () => setAccess(null))}
                        className={addBtn}><Check size={12} /> Save Access</button>
                    </div>
                  </div>)}
                {making?.id === o.id && (
                  <form className="mt-2 p-3 rounded-xl bg-gray-50 border border-gray-100 flex flex-wrap items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault(); setBusy(true);
                      const r = await createLogin(o.id, making.email);
                      setBusy(false);
                      if (r) { setCreated(r); setMaking(null); }
                    }}>
                    <span className="text-[11px] font-semibold text-gray-600">Login email</span>
                    <input autoFocus type="email" required value={making.email} onChange={(e) => setMaking({ ...making, email: e.target.value })}
                      placeholder="name@company.com" className={`${inp} flex-1 min-w-[180px]`} />
                    <button type="button" onClick={() => setMaking(null)} className="text-[11px] font-semibold text-gray-600 px-3 h-8 rounded-lg hover:bg-gray-100">Cancel</button>
                    <button type="submit" disabled={busy || !making.email.trim()} className={addBtn}><UserPlus size={12} /> Create Login</button>
                    <p className="w-full text-[10px] text-gray-500">If this email already has an MIS login, it is linked. Otherwise a new one is made that opens only the OEM Dashboard. Either way it shows only the projects naming {o.name}.</p>
                  </form>)}
              </div>
              <span className="text-[10px] text-gray-500 w-20 text-right">{o.projects} project{o.projects === 1 ? "" : "s"}</span>
              {!o.user_id && (
                <button onClick={() => { setAccess(null); setMaking(making?.id === o.id ? null : { id: o.id, email: o.email ?? "" }); }}
                  className={`${icon} hover:text-green-600 hover:bg-green-50`} title="Create an MIS login for this person"><UserPlus size={12} /></button>)}
              <button onClick={() => { setMaking(null); setAccess(access?.id === o.id ? null : { id: o.id, user_id: o.user_id ?? "", client_ids: o.client_ids }); }}
                className={`${icon} hover:text-brand-orange hover:bg-orange-50`} title="Login and clients"><KeyRound size={12} /></button>
              <button onClick={() => setEdit({ id: o.id, name: o.name, phone: o.phone ?? "", email: o.email ?? "", company_id: o.company_id ?? "" })} className={`${icon} hover:text-brand-orange hover:bg-orange-50`} title="Edit"><Pencil size={12} /></button>
              <button disabled={busy} onClick={() => window.confirm(`Take "${o.name}" off the list?${o.user_id ? " Their login will no longer show these projects." : ""} The projects keep the name.`) && run(() => send(`owners/${o.id}`, "DELETE"))}
                className={`${icon} hover:text-red-600 hover:bg-red-50`} title="Take off the list"><Trash2 size={12} /></button>
            </>)}
          </li>))}
        {!owners.length && <li className="py-6 text-center text-xs text-gray-500">No one on the list yet.</li>}
      </ul>
    </Panel>
  );
}
