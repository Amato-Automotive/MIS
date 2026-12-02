-- Phase 38 — OEM Dashboard: each responsible person sees only their clients.
--
-- Run AFTER migrate_phase37_projects_masters.sql. Expand-only and idempotent;
-- safe to run twice. Run it on the VPS, not through the local tunnel.
--
--   * project_owners.user_id links a responsible person to their MIS login
--     (one login per person).
--   * project_owner_clients lists the clients each person is assigned.
--
-- Rule (enforced by the API, routers/projects.py): superadmin / management see
-- and change everything. Anyone else holding the module sees, adds, edits and
-- deletes rows only for the clients assigned to the person linked to their
-- login, and sees nothing if their login is not linked.

ALTER TABLE project_owners
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_owners_user ON project_owners (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS project_owner_clients (
    owner_id   UUID NOT NULL REFERENCES project_owners(id)  ON DELETE CASCADE,
    client_id  UUID NOT NULL REFERENCES project_clients(id) ON DELETE CASCADE,
    PRIMARY KEY (owner_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_project_owner_clients_client ON project_owner_clients (client_id);

ALTER TABLE project_owner_clients OWNER TO mis_user;
GRANT ALL PRIVILEGES ON TABLE project_owner_clients TO mis_user;

-- Verify
SELECT column_name FROM information_schema.columns WHERE table_name = 'project_owners' AND column_name = 'user_id'
UNION ALL SELECT 'project_owner_clients: ' || COUNT(*) FROM project_owner_clients;
