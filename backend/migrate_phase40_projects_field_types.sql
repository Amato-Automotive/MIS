-- Phase 40 — OEM Dashboard: fix field types to match real data format.
--
-- The team uses free-text descriptions for status, timeline and closure,
-- not date pickers or a fixed enum. This alters the columns to match.
--
-- Safe to run twice (all ALTER TYPE operations are idempotent via USING cast).

-- status: VARCHAR(30) → VARCHAR(200)  (real values can be ~100 chars)
ALTER TABLE project_items
    ALTER COLUMN status TYPE VARCHAR(200) USING status::VARCHAR(200);

-- final_status: VARCHAR(30) → VARCHAR(100)
ALTER TABLE project_items
    ALTER COLUMN final_status TYPE VARCHAR(100) USING final_status::VARCHAR(100);

-- timeline: DATE → VARCHAR(100)  (team uses "Nov Third Week" etc.)
ALTER TABLE project_items
    ALTER COLUMN timeline TYPE VARCHAR(100) USING to_char(timeline, 'YYYY-MM-DD');

-- closure_deadline: DATE → VARCHAR(100)
ALTER TABLE project_items
    ALTER COLUMN closure_deadline TYPE VARCHAR(100) USING to_char(closure_deadline, 'YYYY-MM-DD');

-- Verify
SELECT column_name, data_type, character_maximum_length
FROM information_schema.columns
WHERE table_name = 'project_items'
  AND column_name IN ('status','final_status','timeline','closure_deadline')
ORDER BY column_name;
