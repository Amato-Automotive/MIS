-- Phase 39 — OEM Dashboard: company layer (RP, SRN, YS).
--
-- Run AFTER migrate_phase38_projects_scope.sql on the VPS.
-- Expand-only and idempotent; safe to run twice.
--
-- RP, SRN and YS are AutoForm's own group companies. Each has its own
-- Google Sheet and its own admin user. The viewer role (projects_viewer)
-- lets senior staff (Reenu Singh, Siddharth Gandhi) read all three companies'
-- data without being able to edit anything.
--
-- Changes:
--   * project_companies       — RP, SRN, YS master table
--   * project_clients.company_id — each OEM client belongs to one company
--   * project_items.company_id   — denormalised for fast company-scoped queries
--   * sheet_sources.company_id   — one registered sheet per company (not global)
--   * project_company_admins     — links a login to the company they administer

-- ── Company master ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_companies (
    id         UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    name       VARCHAR(80)  NOT NULL,
    sort_order INTEGER      NOT NULL DEFAULT 1000,
    created_at TIMESTAMPTZ  DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_companies_name ON project_companies (LOWER(name));

-- Seed the three AutoForm group companies
INSERT INTO project_companies (name, sort_order)
VALUES ('RP', 10), ('SRN', 20), ('YS', 30)
ON CONFLICT DO NOTHING;

-- ── Company FK on master tables ────────────────────────────────────────────────

ALTER TABLE project_clients
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES project_companies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_project_clients_company ON project_clients (company_id);

ALTER TABLE project_items
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES project_companies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_project_items_company
    ON project_items (company_id) WHERE deleted_at IS NULL;

-- ── Per-company sheet registration ────────────────────────────────────────────
-- The old global-projects index (one sheet per module) is replaced with one
-- sheet per company.  Existing global registrations keep working until removed.

ALTER TABLE sheet_sources
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES project_companies(id) ON DELETE CASCADE;

DROP INDEX IF EXISTS idx_sheet_sources_projects;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sheet_sources_projects_co
    ON sheet_sources (module, company_id)
    WHERE module = 'projects' AND company_id IS NOT NULL;

-- ── Company admin junction ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS project_company_admins (
    company_id UUID NOT NULL REFERENCES project_companies(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id)             ON DELETE CASCADE,
    PRIMARY KEY (company_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_co_admins_user ON project_company_admins (user_id);

-- ── Grants ────────────────────────────────────────────────────────────────────

ALTER TABLE project_companies      OWNER TO mis_user;
ALTER TABLE project_company_admins OWNER TO mis_user;
GRANT ALL PRIVILEGES ON TABLE project_companies, project_company_admins TO mis_user;

-- ── Verify ────────────────────────────────────────────────────────────────────

SELECT 'companies' AS tbl, name FROM project_companies ORDER BY sort_order;
SELECT 'company_admins' AS tbl, COUNT(*) FROM project_company_admins;
