// Client Projects — the add / edit form. The same fields as the workbook's
// header row, so a project typed here and one imported from the sheet look the
// same everywhere on the page.
import { useState } from "react";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import type { ProjectRow } from "./model";

export type ProjectDraft = Omit<ProjectRow, "can_edit" | "can_delete" | "imported" | "updated_at" | "updated_by_name">;

export const EMPTY_DRAFT: ProjectDraft = {
  client: "", project: "", activity: null, type: null, status: null, timeline: null,
  owner: null, remarks: null, closure: null, final: null,
};

const FINAL_STATUSES = ["Open", "Converted", "Closed", "On Hold"];

const inp = "h-9 px-3 rounded-xl border border-gray-200 text-sm text-gray-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 bg-white w-full";
const lbl = "text-[11px] font-bold uppercase tracking-wider text-gray-500";

/** `suggest.clients` / `suggest.owners` are the master lists (Clients & People
 *  tab) and fill the two dropdowns; `suggest.types` feeds the Type datalist. */
export default function ProjectForm({ initial, suggest, hint, saving, onSave, onClose }: {
  initial: ProjectDraft;
  suggest: { clients: string[]; types: string[]; owners: string[]; statuses: string[] };
  hint: React.ReactNode;
  saving: boolean;
  onSave: (d: ProjectDraft) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState<ProjectDraft>(initial);
  const set = <K extends keyof ProjectDraft>(k: K) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setD({ ...d, [k]: e.target.value === "" ? null : e.target.value });
  const isNew = !initial.id;
  const ok = (d.client ?? "").trim() && (d.project ?? "").trim();

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.2 }}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden"
        onSubmit={(e) => { e.preventDefault(); if (ok && !saving) onSave(d); }}>
        <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-black text-gray-900">{isNew ? "Add a project" : `Edit ${initial.client} · ${initial.project}`}</h2>
            <p className="text-xs text-gray-500 mt-0.5">Fields marked * are required. The dates decide the project's colour on the dashboard.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400 transition-all"><X size={15} /></button>
        </div>

        <div className="px-6 py-5 flex flex-col gap-5 max-h-[70vh] overflow-y-auto">
          <Group n={1} title="The project">
            <Field label="Client *">
              <select value={d.client ?? ""} onChange={set("client")} className={inp} autoFocus required>
                <option value="">— Pick a client —</option>
                {withCurrent(suggest.clients, initial.client).map((v) => <option key={v}>{v}</option>)}
              </select>
            </Field>
            <Field label="Project / Model *">
              <input value={d.project ?? ""} onChange={set("project")} placeholder="e.g. XUV700" className={inp} required maxLength={200} />
            </Field>
            <Field label="On going activity" wide>
              <input value={d.activity ?? ""} onChange={set("activity")} placeholder="What is being worked on, e.g. Seat cover, Floor mat" className={inp} />
            </Field>
            <Field label="Type" help="RFQ, RFI, Development…">
              <input value={d.type ?? ""} onChange={set("type")} list="pj-types" placeholder="e.g. RFQ" className={inp} maxLength={60} />
            </Field>
            <Field label="Responsibility" help="Several people? Separate with /">
              <input value={d.owner ?? ""} onChange={set("owner")} list="pj-owners"
                placeholder="e.g. Lave/Parth" className={inp} maxLength={100} />
            </Field>
          </Group>

          <Group n={2} title="Where it stands">
            <Field label="Current status" wide>
              <input value={d.status ?? ""} onChange={set("status")} list="pj-statuses"
                placeholder="e.g. Sample submitted, feedback awaited" className={inp} maxLength={200} />
            </Field>
            <Field label="Timeline (next step)" help="When the next step is due. Typed dates work: Dec First Week, Jan End, 17-12-2026">
              <input value={d.timeline ?? ""} onChange={set("timeline")}
                placeholder="e.g. Dec First Week" className={inp} maxLength={100} />
            </Field>
            <Field label="Project closure deadline" help="When the whole project should be done">
              <input value={d.closure ?? ""} onChange={set("closure")}
                placeholder="e.g. Feb End" className={inp} maxLength={100} />
            </Field>
            <Field label="Final project status" help="Converted or Closed moves it to completed">
              <select value={d.final ?? ""} onChange={set("final")} className={inp}>
                <option value="">Not set — still open</option>
                {FINAL_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
          </Group>

          <Group n={3} title="Notes">
            <Field label="Remarks" wide>
              <textarea value={d.remarks ?? ""} onChange={set("remarks")} rows={3} placeholder="Anything the team should know"
                className={inp.replace("h-9", "py-2") + " resize-y"} />
            </Field>
          </Group>
        </div>

        <datalist id="pj-types">{suggest.types.map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="pj-owners">{withCurrent(suggest.owners, initial.owner).map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="pj-statuses">{suggest.statuses.map((v) => <option key={v} value={v} />)}</datalist>

        <p className="px-6 -mt-2 pb-3 text-[11px] text-gray-500">{hint}</p>
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-100 bg-gray-50/50">
          <button type="button" onClick={onClose} className="text-xs font-semibold text-gray-600 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={!ok || saving}
            className="text-xs font-semibold text-white px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 transition-all">
            {saving ? "Saving…" : isNew ? "Add Project" : "Save Changes"}
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
}

function Field({ label, wide, help, children }: { label: string; wide?: boolean; help?: string; children: React.ReactNode }) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <label className={lbl}>{label}</label>{children}
      {help && <p className="text-[10px] text-gray-400 leading-snug">{help}</p>}
    </div>);
}

function Group({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="flex items-center gap-2 text-xs font-black text-gray-900 mb-3">
        <span className="w-5 h-5 rounded-md bg-orange-50 text-[10px] font-black flex items-center justify-center" style={{ color: "#f46617" }}>{n}</span>{title}
      </legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>
    </fieldset>);
}

/** The list, plus the row's current value if it is not on it (e.g. typed in the sheet). */
function withCurrent(list: string[], current: string | null) {
  return current && !list.includes(current) ? [...list, current] : list;
}
