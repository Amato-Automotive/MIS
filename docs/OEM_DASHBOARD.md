# OEM Dashboard — Company-Based Access Guide

The OEM Dashboard (Client Projects module) is organised around three AutoForm group companies: **RP**, **SRN**, and **YS**. Each company has its own Google Sheet and its own set of OEM clients. Changes made in the portal write back to the sheet automatically.

---

## Who can see what

| Role | Sees | Can do |
|---|---|---|
| **Superadmin**, and **Management** not added to any company | Every company | Everything, including setting each company's management, the sheet and the import |
| **Company management** (e.g. Lave for RP; can be a Management login) | Everything in their company, nothing of the others | Add, edit and delete projects; add clients and responsible persons; create logins for those persons |
| **Responsible person** | Only the projects that name them in Responsibility, inside their company | Add and edit those projects. Cannot delete. Must keep their own name on a project |
| **Viewer** (`OEM Dashboard — View Only`) | Every company | Nothing: read-only |

- A project shared as `Lave/Kartik/Naresh` shows for all three people. Names are separated by `/`, `,` or `&`; capitals and "Mr." do not matter, but the rest must match: "Kartik" does not match "Kartik Sharma".
- The same name in two companies is two different people.
- Someone can be on one company's management and a responsible person in another; they see both.
- A Management login added to a company's management sees only that company. Removed again, it goes back to seeing every company.
- `OEM Dashboard — Admin` with no company gives full access to every company. Do not tick it for company management: adding them is enough.

The rules live in `backend/services/oem_access.py`; `backend/tests/test_oem_access.py` covers them.

---

## Sheet write-back

When someone edits or creates a project in the portal, the matching row in the Google Sheet is updated automatically:

- **Editing an imported row** — the original sheet row is updated in-place.
- **Creating a new row in the portal** — a new row is appended to the sheet and the portal stores the row number so future edits can find it.
- **Write-back is best-effort**: if the sheet is unreachable or the service account does not have Editor access, the portal save still succeeds and the response shows a warning. The portal database is always the master copy.

> **Important**: The service account must have **Editor** access (not just Viewer) on each company's sheet. In Google Drive: open the sheet → Share → add the service account email → Editor.

---

## Sheet column layout

Each client tab must have this header row (columns are matched by name, so order does not matter):

| Column | Field |
|---|---|
| B | Project/Model |
| C | On going activity |
| D | Type |
| E | Current Status |
| F | Timeline |
| G | Responsibility |
| H | Remarks |
| I | Project Closure Deadline |
| J | Final Project status |

Column A is left blank (used as a row-presence marker). A tab named **MASTER SUMMARY** is ignored.

Share each sheet **Restricted** with the service account — never "anyone with the link".

---

## Setting up a company's management

1. Create their login on the **Users** page, if they do not have one. No modules need ticking.
2. OEM Dashboard → **Clients & People** → **Company Management** → pick the login under the company → **Add**. Management logins are in the list too.

Removing someone takes away their access to that company at once.

## Adding a responsible person (company management)

1. OEM Dashboard → **Clients & People** → **Responsible Persons**. Names already used on the company's projects are listed; click one to fill it in, then **Add Person**.
2. Press the green button next to the person and enter their email. If that email already has an MIS login it is linked; otherwise a new login is made and its password is shown once.
3. Optional: with the key button, tick extra clients they may add new projects to.

---

## Setting up a viewer (Reenu Singh, Siddharth Gandhi)

Assign the `OEM Dashboard — View Only` module to their account. No SQL required. They will see all companies' data but all write controls are hidden.

---

## Registering a company's Google Sheet

1. Log in as a management user.
2. Open the OEM Dashboard → **Data Source Sheet** tab.
3. Select the company from the dropdown, paste the Google Sheet URL, and click **Add & Import**.

Each company can have exactly one registered sheet. The import only adds rows not seen before — it never overwrites portal edits.

---

## Assigning clients to companies

1. Open the OEM Dashboard → **Clients & People** tab (management only).
2. Each client row has a company dropdown. Select RP, SRN, or YS.
3. Save. The company filter pills on the main view now show correctly.

---

## Migration (VPS, one-time)

Apply `backend/migrate_phase39_projects_companies.sql` after all earlier migrations (up to phase 38):

```bash
psql -U mis_user -d mis -f backend/migrate_phase39_projects_companies.sql
```

This creates the `project_companies` table (RP, SRN, YS pre-seeded), adds `company_id` columns to clients/items/sheet_sources, and creates the `project_company_admins` junction table. It is idempotent — safe to run twice.

Then apply `migrate_phase40_projects_field_types.sql` (once) and `migrate_phase41_projects_company_people.sql` (safe to run twice), before restarting the backend.
