-- Phase 41 — OEM Dashboard: responsible persons belong to a company.
--
-- Run AFTER migrate_phase40. Expand-only and safe to run twice.
--
-- A company head (project_company_admins) runs their company: its projects, clients
-- and people. A responsible person sees only the projects that name them, inside
-- their own company. "Ankit" in RP and "Ankit" in SRN are therefore two entries,
-- so names are unique per company instead of across the whole portal, and one login
-- may be a person in more than one company.

BEGIN;

ALTER TABLE project_owners
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES project_companies(id) ON DELETE CASCADE;

DROP INDEX IF EXISTS idx_project_owners_name;
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_owners_company_name
    ON project_owners (COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(name));

DROP INDEX IF EXISTS idx_project_owners_user;
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_owners_company_user
    ON project_owners (COALESCE(company_id, '00000000-0000-0000-0000-000000000000'::uuid), user_id)
    WHERE user_id IS NOT NULL;

COMMIT;

-- Verify
SELECT indexname FROM pg_indexes WHERE tablename = 'project_owners' ORDER BY 1;
