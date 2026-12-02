-- Phase 35 — Projects: the client project tracker.
--
-- Source: one workbook, one tab per client (M&M, SKODA-VW, RENAULT-NISSAN, ...)
-- plus a MASTER SUMMARY tab that is ignored — the dashboard builds its own
-- summary from the client tabs, so a hand-typed one can never disagree.
--
-- Expand-only and idempotent: new table, new index, nothing existing is
-- altered. Safe to run twice. NOT yet applied anywhere — run it on the VPS, not
-- through the local tunnel (that tunnel points at the production database).
--
-- Design notes:
--   * A SNAPSHOT, replaced on every sync, like Export's Leads. Health is not
--     stored: it depends on today's date, so it is worked out when read.
--   * status / final_status are free text, not a CHECK. The team's dropdown is
--     the authority and may gain a value; the sync warns on any word it does
--     not know instead of rejecting the whole sheet.
--   * Dates are real DATE columns; a cell that is not a date is stored NULL and
--     reported, never guessed.
--   * One row per sheet row (client + sheet_row), because a project can have
--     several ongoing activities and none of the columns is a natural key.

-- ─── 1. Registry: one workbook for the whole module ──────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS idx_sheet_sources_projects
    ON sheet_sources (module)
    WHERE module = 'projects';

-- ─── 2. One row per project line ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS project_items (
    id               UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    sheet_source_id  UUID NOT NULL REFERENCES sheet_sources(id) ON DELETE CASCADE,
    client           VARCHAR(80)  NOT NULL,     -- the tab's name
    sheet_row        INTEGER      NOT NULL,     -- 1-based row within that tab
    project          VARCHAR(200) NOT NULL,
    activity         TEXT,
    type             VARCHAR(60),
    status           VARCHAR(30),
    timeline         DATE,                      -- date of the next step
    owner            VARCHAR(100),
    remarks          TEXT,
    closure_deadline DATE,
    final_status     VARCHAR(30),
    sync_log_id      UUID REFERENCES sync_logs(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_project_items_row
    ON project_items (sheet_source_id, client, sheet_row);
CREATE INDEX IF NOT EXISTS idx_project_items_source ON project_items (sheet_source_id);

-- ─── 3. Grants ───────────────────────────────────────────────────────────────
ALTER TABLE project_items OWNER TO mis_user;
GRANT ALL PRIVILEGES ON TABLE project_items TO mis_user;

-- Verify
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'project_items'
ORDER BY ordinal_position;
