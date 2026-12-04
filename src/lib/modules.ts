export type ModuleKey = "sales" | "leads" | "finance" | "oe_network" | "export" | "projects" | "projects_admin" | "projects_viewer" | "chat";

export const ALL_MODULES: ModuleKey[] = ["sales", "leads", "finance", "oe_network", "export", "projects", "projects_admin", "projects_viewer", "chat"];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  sales: "Sales (AFAC)",
  leads: "Leads Analytics (AFAC)",
  finance: "Finance",
  oe_network: "OE Network",
  export: "Export",
  projects: "OEM Dashboard",
  projects_admin: "OEM Dashboard — Admin",
  projects_viewer: "OEM Dashboard — View Only",
  chat: "AI Assistant",
};

/** Single source of truth for module gating — used by the sidebar and the overview launcher. */
export function canAccessModule(
  user: { role: string; modules?: string[] } | null | undefined,
  moduleKey: ModuleKey
): boolean {
  if (!user) return false;
  const mods = user.modules ?? [];
  // Admin and viewer modules also open the OEM Dashboard sidebar item.
  return user.role === "superadmin" || mods.includes(moduleKey)
    || (moduleKey === "projects" && (mods.includes("projects_admin") || mods.includes("projects_viewer")));
}
