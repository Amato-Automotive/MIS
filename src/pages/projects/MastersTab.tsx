// OEM Dashboard › Clients & People — the two pick-lists the project form uses,
// and who sees what. Management only (the API refuses anyone else).
// Renaming a client or a person renames it on every project; one still in use
// by a project cannot be deleted (the API refuses and says how many).
// Access: each person is linked to their MIS login and assigned clients; that
// login then sees, adds, edits and deletes rows of those clients only.
import { useState } from "react";
import { Plus, Pencil, Trash2, Check, X, ArrowUp, ArrowDown, Phone, Mail, KeyRound, UserCircle2, UserPlus, Copy } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { API_URL, Panel } from "../export/shared";
import type { ClientMaster, Company, OwnerMaster, UserOption } from "./model";

const inp = "h-8 px-2.5 rounded-lg border border-gray-200 text-xs text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 bg-white";
const addBtn = "flex items-center gap-1 text-[11px] font-semibold text-white px-3 h-8 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50";
const icon = "p-1.5 rounded-lg text-gray-400 disabled:opacity-30";

type Send = (path: string, method: string, body?: unknown) => Promise<boolean>;

export default function MastersTab({ headers, clients, owners, users, companies, onChanged }: {
  headers: Record<string, string>; clients: ClientMaster[]; owners: OwnerMaster[]; users: UserOption[];
  companies: Company[]; onChanged: () => void;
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
      return { name: data.name, email: data.email, password: data.temp_password };
    } catch (e) {
      toast.error("Could not create login", e instanceof Error ? e.message : String(e));
      return null;
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      <Clients clients={clients} companies={companies} send={send} />
      <Owners owners={owners} clients={clients} users={users} send={send} createLogin={createLogin} />
    </div>
  );
}

// ── Clients ───────────────────────────────────────────────────────────────────

function Clients({ clients, companies, send }: { clients: ClientMaster[]; companies: Company[]; send: Send }) {
  const [name, setName] = useState("");
  const [coId, setCoId] = useState("");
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
      <form className="flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => send("clients", "POST", { name, company_id: coId || null }), () => { setName(""); setCoId(""); }); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New client, e.g. TATA" maxLength={80} className={`${inp} flex-1`} />
        {companies.length > 0 && (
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
                {companies.length > 0 && (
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
              {companies.length > 0 && (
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

interface Draft { id?: string; name: string; phone: string; email: string }
interface Created { name: string; email: string; password: string }
const EMPTY: Draft = { name: "", phone: "", email: "" };

function Owners({ owners, clients, users, send, createLogin }: {
  owners: OwnerMaster[]; clients: ClientMaster[]; users: UserOption[]; send: Send;
  createLogin: (ownerId: string, email: string) => Promise<Created | null>;
}) {
  const [making, setMaking] = useState<{ id: string; email: string } | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [add, setAdd] = useState<Draft>(EMPTY);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [access, setAccess] = useState<{ id: string; user_id: string; client_ids: string[] } | null>(null);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "?";
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>, after?: () => void) => { setBusy(true); if (await fn()) after?.(); setBusy(false); };
  const body = (d: Draft) => ({ name: d.name, phone: d.phone || null, email: d.email || null });

  const fields = (d: Draft, set: (d: Draft) => void, focus = false) => (<>
    <input autoFocus={focus} value={d.name} onChange={(e) => set({ ...d, name: e.target.value })} placeholder="Name" maxLength={100} className={`${inp} flex-1 min-w-[120px]`} />
    <input value={d.phone} onChange={(e) => set({ ...d, phone: e.target.value })} placeholder="Phone" maxLength={50} className={`${inp} w-32`} />
    <input value={d.email} onChange={(e) => set({ ...d, email: e.target.value })} placeholder="Email" type="email" maxLength={200} className={`${inp} w-44`} />
  </>);

  return (
    <Panel title="Responsible Persons" sub="The Responsibility column — and who sees which clients. A person sees only the clients assigned to them.">
      <form className="flex flex-wrap gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); if (add.name.trim()) run(() => send("owners", "POST", body(add)), () => setAdd(EMPTY)); }}>
        {fields(add, setAdd)}
        <button type="submit" disabled={busy || !add.name.trim()} className={addBtn}><Plus size={12} /> Add Person</button>
      </form>
      {created && (
        <div className="mb-3 p-3 rounded-xl bg-green-50 border border-green-100 text-xs text-green-800">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">Login created for {created.name}. Send them these details — the password is shown only once.</p>
            <button onClick={() => setCreated(null)} className="text-green-700 hover:text-green-900" title="Done"><X size={14} /></button>
          </div>
          <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[11px]">
            <span className="text-green-700">Link</span><span>https://mis.amatoautomotive.co.in</span>
            <span className="text-green-700">Email</span><span>{created.email}</span>
            <span className="text-green-700">Password</span><span className="font-bold">{created.password}</span>
          </div>
          <div className="flex items-center justify-between gap-2 mt-2">
            <p className="text-[11px] text-green-700">They will be asked to set their own password at first login. Now tick their clients with the key button.</p>
            <button onClick={() => navigator.clipboard?.writeText(`Link: https://mis.amatoautomotive.co.in\nEmail: ${created.email}\nPassword: ${created.password}`)}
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
                <p className="text-xs font-semibold text-gray-800">{o.name}</p>
                <p className="text-[10px] text-gray-500 flex flex-wrap gap-x-3">
                  {o.phone && <span className="inline-flex items-center gap-1"><Phone size={9} />{o.phone}</span>}
                  {o.email && <span className="inline-flex items-center gap-1"><Mail size={9} />{o.email}</span>}
                  {!o.phone && !o.email && <span>No contact details</span>}
                </p>
                <p className="text-[10px] mt-0.5 flex flex-wrap items-center gap-1">
                  <span className={`inline-flex items-center gap-1 ${o.user_id ? "text-gray-600" : "text-amber-600"}`}>
                    <UserCircle2 size={10} />{o.user_id ? `Login: ${o.user_email ?? o.user_name}` : "No login yet — use the green button to create one"}
                  </span>
                  <span className="text-gray-400">·</span>
                  {o.client_ids.length
                    ? o.client_ids.map((id) => <span key={id} className="px-1.5 py-px rounded bg-orange-50 text-orange-700 font-semibold">{clientName(id)}</span>)
                    : <span className="text-amber-600">No clients assigned</span>}
                </p>
                {access?.id === o.id && (
                  <div className="mt-2 p-3 rounded-xl bg-gray-50 border border-gray-100 flex flex-col gap-2.5">
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
                      MIS login
                      <select value={access.user_id} onChange={(e) => setAccess({ ...access, user_id: e.target.value })} className={`${inp} flex-1`}>
                        <option value="">— Not linked —</option>
                        {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
                      </select>
                    </label>
                    <div>
                      <p className="text-[11px] font-semibold text-gray-600 mb-1.5">Clients this person sees</p>
                      <div className="flex flex-wrap gap-1.5">
                        {clients.map((c) => {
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
                    <p className="w-full text-[10px] text-gray-500">Creates an MIS account with the OEM Dashboard only. It sees just the clients you tick for this person.</p>
                  </form>)}
              </div>
              <span className="text-[10px] text-gray-500 w-20 text-right">{o.projects} project{o.projects === 1 ? "" : "s"}</span>
              {!o.user_id && (
                <button onClick={() => { setAccess(null); setMaking(making?.id === o.id ? null : { id: o.id, email: o.email ?? "" }); }}
                  className={`${icon} hover:text-green-600 hover:bg-green-50`} title="Create an MIS login for this person"><UserPlus size={12} /></button>)}
              <button onClick={() => { setMaking(null); setAccess(access?.id === o.id ? null : { id: o.id, user_id: o.user_id ?? "", client_ids: o.client_ids }); }}
                className={`${icon} hover:text-brand-orange hover:bg-orange-50`} title="Login and clients this person sees"><KeyRound size={12} /></button>
              <button onClick={() => setEdit({ id: o.id, name: o.name, phone: o.phone ?? "", email: o.email ?? "" })} className={`${icon} hover:text-brand-orange hover:bg-orange-50`} title="Edit"><Pencil size={12} /></button>
              <button disabled={busy} onClick={() => window.confirm(`Delete "${o.name}"?`) && run(() => send(`owners/${o.id}`, "DELETE"))}
                className={`${icon} hover:text-red-600 hover:bg-red-50`} title={o.projects ? "Has projects — reassign them first" : "Delete"}><Trash2 size={12} /></button>
            </>)}
          </li>))}
        {!owners.length && <li className="py-6 text-center text-xs text-gray-500">No one on the list yet.</li>}
      </ul>
    </Panel>
  );
}
