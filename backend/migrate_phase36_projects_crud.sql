-- Phase 36 — Client Projects: the portal becomes the master copy.
--
-- Run AFTER migrate_phase35_projects.sql. Expand-only and idempotent; safe to
-- run twice. Run it on the VPS, not through the local tunnel.
--
-- Before: project_items was a snapshot of the workbook, deleted and rewritten
-- on every sync, so nothing typed in the portal could survive.
-- After:  rows are created, edited and deleted in the portal. The workbook is
-- an IMPORT that only adds rows it has not added before; it never overwrites
-- or removes a row.
--
--   * import_key = '<google sheet id>:<tab>:<row>' marks where an imported row
--     came from. It is UNIQUE, so importing the same workbook twice adds
--     nothing. Portal-created rows have NULL here.
--   * deleted_at is a soft delete. A deleted imported row keeps its
--     import_key, so the next import does not bring it back.
--   * Removing the registered sheet no longer clears the projects
--     (ON DELETE SET NULL instead of CASCADE).

ALTER TABLE project_items ALTER COLUMN sheet_source_id DROP NOT NULL;
ALTER TABLE project_items ALTER COLUMN sheet_row DROP NOT NULL;

ALTER TABLE project_items DROP CONSTRAINT IF EXISTS project_items_sheet_source_id_fkey;
ALTER TABLE project_items
    ADD CONSTRAINT project_items_sheet_source_id_fkey
    FOREIGN KEY (sheet_source_id) REFERENCES sheet_sources(id) ON DELETE SET NULL;

ALTER TABLE project_items
    ADD COLUMN IF NOT EXISTS import_key  VARCHAR(300),
    ADD COLUMN IF NOT EXISTS created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS deleted_at  TIMESTAMPTZ;

-- Rows that a phase-35 sync already wrote get their import key, so the first
-- import after this migration does not duplicate them.
UPDATE project_items p
SET import_key = s.sheet_id || ':' || p.client || ':' || p.sheet_row
FROM sheet_sources s
WHERE p.sheet_source_id = s.id AND p.import_key IS NULL AND p.sheet_row IS NOT NULL;

-- The phase-35 (source, client, row) index belonged to the snapshot model.
DROP INDEX IF EXISTS idx_project_items_row;
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_items_import_key ON project_items (import_key);
CREATE INDEX IF NOT EXISTS idx_project_items_live ON project_items (client) WHERE deleted_at IS NULL;

-- Verify
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'project_items'
ORDER BY ordinal_position;
