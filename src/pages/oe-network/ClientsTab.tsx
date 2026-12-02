import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Trash2, Pencil, X, ChevronDown, ChevronRight,
  Building2, Phone, Mail, User, Star, Check,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { API_URL } from "./shared";

interface Contact {
  id: number;
  client_id: number;
  name: string;
  designation: string | null;
  phone: string | null;
  email: string | null;
  is_primary: boolean;
  notes: string | null;
}

interface Client {
  id: number;
  oem_brand: string;
  name: string;
  region: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  notes: string | null;
  responsible_user_id: string | null;
  responsible_name: string | null;
  contacts: Contact[];
}

interface UserOption {
  id: string;
  name: string;
  role: string;
}

const OEM_BRANDS = ["MSIL", "TATA", "Hyundai", "Mahindra", "Kia", "Renault", "Honda", "Toyota", "MG", "Skoda", "Other"];
const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "prospect", label: "Prospect" },
];

const statusColors: Record<string, string> = {
  active: "bg-green-50 text-green-700 border-green-200",
  inactive: "bg-gray-100 text-gray-500 border-gray-200",
  prospect: "bg-amber-50 text-amber-700 border-amber-200",
};

const inp = "h-9 px-3 rounded-xl border border-gray-200 text-sm text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 bg-white w-full";
const textArea = "px-3 py-2 rounded-xl border border-gray-200 text-sm text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 bg-white w-full resize-none";

const BLANK_CLIENT: Omit<Client, "id" | "contacts" | "responsible_name"> = {
  oem_brand: "MSIL", name: "", region: "", city: "", state: "",
  phone: "", email: "", status: "active", notes: "", responsible_user_id: null,
};
const BLANK_CONTACT: Omit<Contact, "id" | "client_id"> = {
  name: "", designation: "", phone: "", email: "", is_primary: false, notes: "",
};

export default function ClientsTab({ headers }: { headers: Record<string, string> }) {
  const toast = useToast();
  const [clients, setClients] = useState<Client[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Which client card is expanded
  const [expanded, setExpanded] = useState<number | null>(null);
  // Client being edited (null = add new)
  const [editClient, setEditClient] = useState<(typeof BLANK_CLIENT & { id?: number }) | null>(null);
  // Contact being edited { clientId, contact? }
  const [editContact, setEditContact] = useState<{ clientId: number; contact?: Contact } | null>(null);

  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cr, ur] = await Promise.all([
        fetch(`${API_URL}/oe-network/clients`, { headers }),
        fetch(`${API_URL}/oe-network/clients/users-list`, { headers }),
      ]);
      if (cr.ok) setClients(await cr.json());
      if (ur.ok) setUsers(await ur.json());
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  // ── Client save ──────────────────────────────────────────────────────────────
  const handleSaveClient = async () => {
    if (!editClient || !editClient.name.trim() || !editClient.oem_brand.trim()) return;
    setSaving(true);
    try {
      const isNew = !editClient.id;
      const url = isNew
        ? `${API_URL}/oe-network/clients`
        : `${API_URL}/oe-network/clients/${editClient.id}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          oem_brand: editClient.oem_brand,
          name: editClient.name.trim(),
          region: editClient.region || null,
          city: editClient.city || null,
          state: editClient.state || null,
          phone: editClient.phone || null,
          email: editClient.email || null,
          status: editClient.status,
          notes: editClient.notes || null,
          responsible_user_id: editClient.responsible_user_id || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? "Save failed");
      toast.success(isNew ? "Client added" : "Client updated", data.name);
      setEditClient(null);
      load();
    } catch (e) {
      toast.error("Could not save", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClient = async (c: Client) => {
    if (!window.confirm(`Delete "${c.name}" and all their contacts? This cannot be undone.`)) return;
    try {
      const res = await fetch(`${API_URL}/oe-network/clients/${c.id}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error((await res.json()).detail ?? "Delete failed");
      toast.success("Client deleted", c.name);
      if (expanded === c.id) setExpanded(null);
      load();
    } catch (e) {
      toast.error("Could not delete", e instanceof Error ? e.message : String(e));
    }
  };

  // ── Contact save ─────────────────────────────────────────────────────────────
  const handleSaveContact = async (form: typeof BLANK_CONTACT) => {
    if (!editContact || !form.name.trim()) return;
    setSaving(true);
    try {
      const isNew = !editContact.contact;
      const url = isNew
        ? `${API_URL}/oe-network/clients/${editContact.clientId}/contacts`
        : `${API_URL}/oe-network/clients/contacts/${editContact.contact!.id}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          designation: form.designation || null,
          phone: form.phone || null,
          email: form.email || null,
          is_primary: form.is_primary,
          notes: form.notes || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail ?? "Save failed");
      toast.success(isNew ? "Contact added" : "Contact updated", form.name);
      setEditContact(null);
      load();
    } catch (e) {
      toast.error("Could not save contact", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContact = async (contact: Contact) => {
    if (!window.confirm(`Remove "${contact.name}"?`)) return;
    try {
      const res = await fetch(`${API_URL}/oe-network/clients/contacts/${contact.id}`, { method: "DELETE", headers });
      if (!res.ok) throw new Error((await res.json()).detail ?? "Delete failed");
      toast.success("Contact removed", contact.name);
      load();
    } catch (e) {
      toast.error("Could not remove", e instanceof Error ? e.message : String(e));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 border-2 border-orange-200 border-t-orange-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">
          {clients.length} client{clients.length !== 1 ? "s" : ""}
        </p>
        <button
          onClick={() => setEditClient({ ...BLANK_CLIENT })}
          className="flex items-center gap-1.5 text-xs font-semibold text-white px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 transition-all shadow-sm"
        >
          <Plus size={13} /> Add Client
        </button>
      </div>

      {/* Client list */}
      {clients.length === 0 ? (
        <div className="bg-white border border-orange-100 rounded-2xl p-10 flex flex-col items-center gap-3 text-center shadow-sm">
          <Building2 size={28} className="text-gray-300" />
          <p className="text-sm font-semibold text-gray-500">No clients yet</p>
          <p className="text-xs text-gray-400">Add an OEM brand account to track contacts and responsibility.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {clients.map((client) => (
            <ClientCard
              key={client.id}
              client={client}
              expanded={expanded === client.id}
              onToggle={() => setExpanded(expanded === client.id ? null : client.id)}
              onEdit={() => setEditClient({ ...client })}
              onDelete={() => handleDeleteClient(client)}
              onAddContact={() => setEditContact({ clientId: client.id })}
              onEditContact={(c) => setEditContact({ clientId: client.id, contact: c })}
              onDeleteContact={handleDeleteContact}
            />
          ))}
        </div>
      )}

      {/* Add / Edit Client Modal */}
      <AnimatePresence>
        {editClient !== null && (
          <ClientModal
            value={editClient}
            onChange={(v) => setEditClient(v as NonNullable<typeof editClient>)}
            users={users}
            saving={saving}
            onSave={handleSaveClient}
            onClose={() => setEditClient(null)}
          />
        )}
      </AnimatePresence>

      {/* Add / Edit Contact Modal */}
      <AnimatePresence>
        {editContact !== null && (
          <ContactModal
            initial={editContact.contact}
            saving={saving}
            onSave={handleSaveContact}
            onClose={() => setEditContact(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Client card ────────────────────────────────────────────────────────────────

function ClientCard({
  client, expanded, onToggle, onEdit, onDelete,
  onAddContact, onEditContact, onDeleteContact,
}: {
  client: Client;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddContact: () => void;
  onEditContact: (c: Contact) => void;
  onDeleteContact: (c: Contact) => void;
}) {
  return (
    <div className="bg-white border border-orange-100 rounded-2xl shadow-sm overflow-hidden">
      {/* Header row */}
      <div className="flex items-center gap-3 p-4">
        {/* Brand badge */}
        <div className="shrink-0 w-11 h-11 rounded-xl bg-orange-50 border border-orange-100 flex items-center justify-center">
          <span className="text-[10px] font-black text-orange-600 tracking-tight text-center leading-tight px-0.5">
            {client.oem_brand}
          </span>
        </div>

        {/* Name + meta */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-bold text-gray-800">{client.name}</p>
            <span className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${statusColors[client.status] ?? statusColors.inactive}`}>
              {client.status}
            </span>
          </div>
          <div className="flex items-center gap-3 mt-0.5 flex-wrap">
            {client.city && <span className="text-xs text-gray-500">{client.city}{client.state ? `, ${client.state}` : ""}</span>}
            {client.responsible_name && (
              <span className="text-xs text-gray-500 flex items-center gap-1">
                <User size={10} className="text-gray-400" /> {client.responsible_name}
              </span>
            )}
            <span className="text-xs text-gray-400">{client.contacts.length} contact{client.contacts.length !== 1 ? "s" : ""}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={onEdit}
            className="p-2 rounded-lg text-gray-400 hover:text-orange-500 hover:bg-orange-50 transition-all">
            <Pencil size={13} />
          </button>
          <button onClick={onDelete}
            className="p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-all">
            <Trash2 size={13} />
          </button>
          <button onClick={onToggle}
            className="p-2 rounded-lg text-gray-400 hover:text-gray-600 transition-all">
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </div>
      </div>

      {/* Expanded — contacts */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-orange-50 p-4 flex flex-col gap-3">
              {/* Client detail row */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                {client.phone && (
                  <span className="flex items-center gap-1.5 text-gray-600">
                    <Phone size={11} className="text-gray-400 shrink-0" /> {client.phone}
                  </span>
                )}
                {client.email && (
                  <span className="flex items-center gap-1.5 text-gray-600 col-span-2">
                    <Mail size={11} className="text-gray-400 shrink-0" /> {client.email}
                  </span>
                )}
                {client.region && (
                  <span className="text-gray-500">Region: {client.region}</span>
                )}
              </div>
              {client.notes && (
                <p className="text-xs text-gray-500 bg-gray-50 rounded-xl px-3 py-2">{client.notes}</p>
              )}

              {/* Contacts section */}
              <div className="flex items-center justify-between mt-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Contacts</p>
                <button onClick={onAddContact}
                  className="flex items-center gap-1 text-xs font-semibold text-orange-600 hover:text-orange-500 transition-all">
                  <Plus size={12} /> Add Contact
                </button>
              </div>

              {client.contacts.length === 0 ? (
                <p className="text-xs text-gray-400 italic">No contacts yet — add someone from the OEM side.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {client.contacts.map((contact) => (
                    <ContactRow
                      key={contact.id}
                      contact={contact}
                      onEdit={() => onEditContact(contact)}
                      onDelete={() => onDeleteContact(contact)}
                    />
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ContactRow({ contact, onEdit, onDelete }: {
  contact: Contact; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl bg-orange-50/40 border border-orange-100">
      <div className="w-8 h-8 rounded-lg bg-orange-100 flex items-center justify-center shrink-0">
        <User size={13} className="text-orange-500" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold text-gray-800">{contact.name}</p>
          {contact.is_primary && (
            <span className="flex items-center gap-0.5 text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
              <Star size={9} /> Primary
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-0.5 flex-wrap">
          {contact.designation && <span className="text-[11px] text-gray-500">{contact.designation}</span>}
          {contact.phone && <span className="text-[11px] text-gray-500 flex items-center gap-1"><Phone size={9} /> {contact.phone}</span>}
          {contact.email && <span className="text-[11px] text-gray-500 flex items-center gap-1"><Mail size={9} /> {contact.email}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button onClick={onEdit} className="p-1.5 rounded-lg text-gray-400 hover:text-orange-500 hover:bg-white transition-all">
          <Pencil size={12} />
        </button>
        <button onClick={onDelete} className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-white transition-all">
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}

// ── Modals ─────────────────────────────────────────────────────────────────────

function ModalOverlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.4)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.96 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

function ClientModal({ value, onChange, users, saving, onSave, onClose }: {
  value: Partial<Client>;
  onChange: (v: Partial<Client>) => void;
  users: UserOption[];
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const isNew = !value.id;
  const set = (k: keyof Client, v: unknown) => onChange({ ...value, [k]: v });

  return (
    <ModalOverlay onClose={onClose}>
      <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-100">
        <h2 className="text-sm font-black text-gray-900">{isNew ? "Add Client" : "Edit Client"}</h2>
        <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400 transition-all">
          <X size={15} />
        </button>
      </div>
      <div className="px-6 py-5 flex flex-col gap-4 max-h-[70vh] overflow-y-auto">
        {/* OEM Brand + Name */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">OEM Brand *</label>
            <select value={value.oem_brand ?? "MSIL"} onChange={(e) => set("oem_brand", e.target.value)} className={inp}>
              {OEM_BRANDS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Status</label>
            <select value={value.status ?? "active"} onChange={(e) => set("status", e.target.value)} className={inp}>
              {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Company Name *</label>
          <input value={value.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Maruti Suzuki India Limited" className={inp} />
        </div>

        {/* City + State + Region */}
        <div className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">City</label>
            <input value={value.city ?? ""} onChange={(e) => set("city", e.target.value)} placeholder="Gurugram" className={inp} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">State</label>
            <input value={value.state ?? ""} onChange={(e) => set("state", e.target.value)} placeholder="Haryana" className={inp} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Region</label>
            <input value={value.region ?? ""} onChange={(e) => set("region", e.target.value)} placeholder="North" className={inp} />
          </div>
        </div>

        {/* Phone + Email */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Phone</label>
            <input value={value.phone ?? ""} onChange={(e) => set("phone", e.target.value)} placeholder="+91 ..." className={inp} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Email</label>
            <input value={value.email ?? ""} onChange={(e) => set("email", e.target.value)} placeholder="contact@..." type="email" className={inp} />
          </div>
        </div>

        {/* Responsible person */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Responsible Person (AutoForm)</label>
          <select
            value={value.responsible_user_id ?? ""}
            onChange={(e) => set("responsible_user_id", e.target.value || null)}
            className={inp}
          >
            <option value="">— Unassigned —</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </div>

        {/* Notes */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Notes</label>
          <textarea value={value.notes ?? ""} onChange={(e) => set("notes", e.target.value)} rows={3} placeholder="Any relevant context..." className={textArea} />
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-gray-100">
        <button onClick={onClose} className="h-9 px-5 rounded-xl text-sm font-medium text-gray-500 border border-gray-200 hover:border-gray-300 transition-all">
          Cancel
        </button>
        <button
          onClick={onSave}
          disabled={saving || !value.name?.trim()}
          className="h-9 px-6 rounded-xl text-sm font-bold text-white disabled:opacity-50 transition-all"
          style={{ background: "linear-gradient(135deg,#f46617,#d85512)", boxShadow: "0 4px 16px rgba(244,102,23,0.3)" }}
        >
          {saving ? "Saving…" : isNew ? "Add Client" : "Save Changes"}
        </button>
      </div>
    </ModalOverlay>
  );
}

function ContactModal({ initial, saving, onSave, onClose }: {
  initial?: Contact;
  saving: boolean;
  onSave: (form: typeof BLANK_CONTACT) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<typeof BLANK_CONTACT>(
    initial
      ? { name: initial.name, designation: initial.designation ?? "", phone: initial.phone ?? "",
          email: initial.email ?? "", is_primary: initial.is_primary, notes: initial.notes ?? "" }
      : { ...BLANK_CONTACT }
  );
  const set = (k: keyof typeof form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <ModalOverlay onClose={onClose}>
      <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-100">
        <h2 className="text-sm font-black text-gray-900">{initial ? "Edit Contact" : "Add Contact"}</h2>
        <button onClick={onClose} className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400 transition-all"><X size={15} /></button>
      </div>
      <div className="px-6 py-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Name *</label>
          <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Contact name" className={inp} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Designation</label>
          <input value={form.designation ?? ""} onChange={(e) => set("designation", e.target.value)} placeholder="e.g. Procurement Manager" className={inp} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Phone</label>
            <input value={form.phone ?? ""} onChange={(e) => set("phone", e.target.value)} placeholder="+91 ..." className={inp} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Email</label>
            <input value={form.email ?? ""} onChange={(e) => set("email", e.target.value)} type="email" placeholder="name@oem.com" className={inp} />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <div
            onClick={() => set("is_primary", !form.is_primary)}
            className={`w-9 h-5 rounded-full transition-colors flex items-center px-0.5 ${form.is_primary ? "bg-orange-500" : "bg-gray-200"}`}
          >
            <div className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${form.is_primary ? "translate-x-4" : ""}`} />
          </div>
          <span className="text-xs font-semibold text-gray-700">Primary contact</span>
          {form.is_primary && <Star size={12} className="text-amber-500" />}
        </label>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Notes</label>
          <textarea value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} rows={2} placeholder="Any notes..." className={textArea} />
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-gray-100">
        <button onClick={onClose} className="h-9 px-5 rounded-xl text-sm font-medium text-gray-500 border border-gray-200 hover:border-gray-300 transition-all">
          Cancel
        </button>
        <button
          onClick={() => onSave(form)}
          disabled={saving || !form.name.trim()}
          className="h-9 px-6 rounded-xl text-sm font-bold text-white disabled:opacity-50 transition-all flex items-center gap-1.5"
          style={{ background: "linear-gradient(135deg,#f46617,#d85512)", boxShadow: "0 4px 16px rgba(244,102,23,0.3)" }}
        >
          {saving ? "Saving…" : <><Check size={13} /> {initial ? "Save" : "Add Contact"}</>}
        </button>
      </div>
    </ModalOverlay>
  );
}
