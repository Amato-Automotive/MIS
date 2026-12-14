-- SRN: move Timeline / Closure / Status out of Remarks into their own columns.
--
-- seed_srn_data.sql ran before migrate_phase40, when those columns could not hold
-- text, so it packed them into remarks as "Status: … | Timeline: … | Closure: …".
-- This unpacks them, restores statuses cut at 30 characters, keeps any genuine
-- remark, and tags SRN rows with their company.
--
-- Run AFTER migrate_phase40. Safe to run twice. Rows edited in the portal, or that
-- already have a timeline or closure, are left alone.

\set ON_ERROR_STOP on
BEGIN;

WITH parts AS (
    SELECT p.id, t.part, t.n
    FROM project_items p
    JOIN project_clients c   ON c.name = p.client
    JOIN project_companies o ON o.id = c.company_id AND o.name = 'SRN'
    CROSS JOIN LATERAL unnest(string_to_array(p.remarks, ' | ')) WITH ORDINALITY AS t(part, n)
    WHERE p.deleted_at IS NULL AND p.updated_by IS NULL
      AND p.timeline IS NULL AND p.closure_deadline IS NULL
      AND p.remarks ~ '(^| \| )(Status|Timeline|Closure): '
), unpacked AS (
    SELECT id,
           MAX(substr(part, 9))  FILTER (WHERE part LIKE 'Status: %')   AS status,
           MAX(substr(part, 11)) FILTER (WHERE part LIKE 'Timeline: %') AS timeline,
           MAX(substr(part, 10)) FILTER (WHERE part LIKE 'Closure: %')  AS closure,
           string_agg(part, ' | ' ORDER BY n)
               FILTER (WHERE part !~ '^(Status|Timeline|Closure): ')    AS remarks
    FROM parts GROUP BY id
)
UPDATE project_items p
SET status = COALESCE(u.status, p.status), timeline = u.timeline,
    closure_deadline = u.closure, remarks = u.remarks
FROM unpacked u WHERE u.id = p.id;

UPDATE project_items p SET company_id = c.company_id
FROM project_clients c JOIN project_companies o ON o.id = c.company_id AND o.name = 'SRN'
WHERE c.name = p.client AND p.company_id IS NULL;

COMMIT;

-- Verify
SELECT p.client, p.project, p.activity, p.status, p.timeline, p.closure_deadline AS closure, p.remarks
FROM project_items p JOIN project_companies o ON o.id = p.company_id AND o.name = 'SRN'
WHERE p.deleted_at IS NULL ORDER BY 1, 2, 3;
