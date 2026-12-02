-- Phase 37 — OEM Dashboard masters: the client list and the responsible persons.
--
-- Run AFTER migrate_phase36_projects_crud.sql. Expand-only and idempotent; safe
-- to run twice. Run it on the VPS, not through the local tunnel.
--
-- project_items keeps client and owner as plain text (what the workbook has),
-- so imports keep working unchanged. These tables are the pick-lists the
-- portal offers, and the API keeps the text in step: renaming a client or a
-- person renames it on every project; one still used by a project cannot be
-- deleted.

CREATE TABLE IF NOT EXISTS project_clients (
    id          UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    name        VARCHAR(80)  NOT NULL,
    sort_order  INTEGER      NOT NULL DEFAULT 1000,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_clients_name ON project_clients (LOWER(name));

CREATE TABLE IF NOT EXISTS project_owners (
    id          UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    phone       VARCHAR(50),
    email       VARCHAR(200),
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_owners_name ON project_owners (LOWER(name));

-- The nine client tabs of the agreed format workbook, in its order.
INSERT INTO project_clients (name, sort_order) VALUES
    ('M&M', 10), ('SKODA-VW', 20), ('RENAULT-NISSAN', 30), ('STELLANTIS', 40), ('MOBIS', 50),
    ('ADIENT', 60), ('LEAR', 70), ('TM SEATING', 80), ('MAYUR', 90)
ON CONFLICT DO NOTHING;

-- Anything already typed on a project joins the lists.
INSERT INTO project_clients (name)
SELECT DISTINCT ON (LOWER(client)) client FROM project_items WHERE client IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO project_owners (name)
SELECT DISTINCT ON (LOWER(owner)) owner FROM project_items WHERE owner IS NOT NULL
ON CONFLICT DO NOTHING;

-- Projects typed in another case ('m&m') take the list's spelling ('M&M'), so
-- they group under one client.
UPDATE project_items p SET client = c.name
FROM project_clients c WHERE LOWER(p.client) = LOWER(c.name) AND p.client <> c.name;
UPDATE project_items p SET owner = o.name
FROM project_owners o WHERE LOWER(p.owner) = LOWER(o.name) AND p.owner <> o.name;

ALTER TABLE project_clients OWNER TO mis_user;
ALTER TABLE project_owners  OWNER TO mis_user;
GRANT ALL PRIVILEGES ON TABLE project_clients, project_owners TO mis_user;

-- Verify
SELECT 'clients' AS list, COUNT(*) FROM project_clients
UNION ALL SELECT 'owners', COUNT(*) FROM project_owners;
