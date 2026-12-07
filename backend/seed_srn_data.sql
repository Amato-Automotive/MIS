-- SRN seed data — 29 rows from Dashboard Format.xlsx (v3)
-- status capped at 30 chars; overflow + timeline/closure stored in remarks.

BEGIN;

DO $$ DECLARE srn_id UUID;
BEGIN
  SELECT id INTO srn_id FROM project_companies WHERE LOWER(name) = 'srn';
  IF srn_id IS NULL THEN
    RAISE EXCEPTION 'SRN company not found';
  END IF;

  -- Clients
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('TATA', 10, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('Honda 4W', 20, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('TS Tech', 30, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('Hero', 40, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('RE', 50, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;
  INSERT INTO project_clients (name, sort_order, company_id)
    VALUES ('ATHER', 60, srn_id)
    ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = srn_id;

  -- Project rows
  -- TATA (10 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Sierra', 'Sierra Diggy Bag', 'RFI', 'Sample Submitted', NULL, 'Mr. Aman Singh', NULL, NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Sierra' AND activity = 'Sierra Diggy Bag' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Sierra', 'Sierra Under Seat Bag', 'RFI', 'Sample Submitted', NULL, 'Mr. Aman Singh', NULL, NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Sierra' AND activity = 'Sierra Under Seat Bag' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Sierra', 'Sierra Front Armrest', 'RFI', 'Sample Submitted', NULL, 'Mr. Aman Singh', NULL, NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Sierra' AND activity = 'Sierra Front Armrest' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Sierra', 'Boot Organizer', 'RFI', 'Sample Submitted', NULL, 'Mr. Aman Singh', NULL, NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Sierra' AND activity = 'Boot Organizer' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', '7D Mat Development', 'RFQ', 'Sample Development', NULL, 'Mr. Prince', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = '7D Mat Development' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', 'Seat Organizer', 'RFI', 'Sample Development', NULL, 'Mr. Anil', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = 'Seat Organizer' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', 'Diggy Organizer', 'RFI', 'Sample Development', NULL, 'Mr. Anil', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = 'Diggy Organizer' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', 'Tissue Box', 'RFI', 'Sample Development', NULL, 'Mr. Aashish Diwedi', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = 'Tissue Box' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', 'Seat Belt', 'RFI', 'Sample Development', NULL, 'Mr. Ankit Verma', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = 'Seat Belt' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TATA', 'Safari EV', 'Comfort Kit', 'RFI', 'Sample Development', NULL, 'Mr. Aashish Diwedi', 'Timeline: Nov Third Week | Closure: Dec End', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TATA' AND project = 'Safari EV' AND activity = 'Comfort Kit' AND deleted_at IS NULL
    );
  -- Honda 4W (3 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Honda 4W', '3BT', 'Seat Cover', 'RFQ', 'MP Go Pending', NULL, 'Honda', 'Timeline: Nov End | Closure: Nov End', NULL, 'Converted'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Honda 4W' AND project = '3BT' AND activity = 'Seat Cover' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Honda 4W', '3BT', 'Rear Seat Extender Cover', 'RFQ', 'Final Part Submission Pending', NULL, 'Ankit Verma', 'Timeline: Nov First Week | Closure: Nov End', NULL, 'Converted'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Honda 4W' AND project = '3BT' AND activity = 'Rear Seat Extender Cover' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Honda 4W', '-', 'Glove Box Organizer', 'RFI', 'Proto Sample Submission Pendin', NULL, 'Ankit Verma', 'Status: Proto Sample Submission Pending | Timeline: Nov First Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Honda 4W' AND project = '-' AND activity = 'Glove Box Organizer' AND deleted_at IS NULL
    );
  -- TS Tech (1 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'TS Tech', '3BT', 'Embossing on Top 1', 'RFQ', 'Final Approval Pending', NULL, 'TS tech', 'Timeline: Nov First Week | Closure: Nov First Week', NULL, 'Converted'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'TS Tech' AND project = '3BT' AND activity = 'Embossing on Top 1' AND deleted_at IS NULL
    );
  -- Hero (13 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'B1BS', 'BASIC PVC', NULL, 'feedback awaited', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'B1BS' AND activity = 'BASIC PVC' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'A2AA', 'Xpulse 200- grey/blk', NULL, 'Under approval', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'A2AA' AND activity = 'Xpulse 200- grey/blk' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'ACLA', 'Xtreme', NULL, 'Under approval', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'ACLA' AND activity = 'Xtreme' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'SPLENDOR+', 'XTEC2.0 BASIC', NULL, 'sample OK, Costing & drawing s', NULL, 'Tarun', 'Status: sample OK, Costing & drawing sent// Rework feedback receied on 30th October | Timeline: Nov Third Week | Closure: Dec First week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'SPLENDOR+' AND activity = 'XTEC2.0 BASIC' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'SPLENDOR+', 'XTEC2.0 Psilver stripe', NULL, 'sample OK, Costing & drawing s', NULL, 'Tarun', 'Status: sample OK, Costing & drawing sent// Rework feedback receied on 30th October | Timeline: Nov Third Week | Closure: Dec First week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'SPLENDOR+' AND activity = 'XTEC2.0 Psilver stripe' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'SPLENDOR+', 'Spl Edition revised', NULL, 'sample OK, Costing & drawing s', NULL, 'Tarun', 'Status: sample OK, Costing & drawing sent// Rework feedback receied on 30th October | Timeline: Nov Third Week | Closure: Dec First week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'SPLENDOR+' AND activity = 'Spl Edition revised' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'SPLENDOR+', 'Flex fuel', NULL, 'sample OK, Costing & drawing s', NULL, 'Tarun', 'Status: sample OK, Costing & drawing sent// Rework feedback receied on 30th October | Timeline: Nov Third Week | Closure: Dec First week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'SPLENDOR+' AND activity = 'Flex fuel' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'ADVA', 'VIDA BIKE', NULL, 'Tool DieGo awaited from Hero', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'ADVA' AND activity = 'VIDA BIKE' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'AEDA', 'Vida', NULL, 'Tool DieGo awaited from Hero', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'AEDA' AND activity = 'Vida' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'ACDA', 'Xpulse440', NULL, 'Low & High seat received. Patt', NULL, 'Tarun', 'Status: Low & High seat received. Pattern & sample ready by 5th Nov | Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'ACDA' AND activity = 'Xpulse440' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'A1AV', 'Splendor Gabru', NULL, 'Hold from Hero/ Tool ready', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'A1AV' AND activity = 'Splendor Gabru' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'ADTA', 'Hunter', NULL, 'Hold from Hero/ Tool ready', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'ADTA' AND activity = 'Hunter' AND deleted_at IS NULL
    );
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'Hero', 'A4AH', 'saddle bag', NULL, 'feedback meeting awaited', NULL, 'HERO', 'Timeline: Dec Second Week | Closure: Dec Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'Hero' AND project = 'A4AH' AND activity = 'saddle bag' AND deleted_at IS NULL
    );
  -- RE (1 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'RE', 'R2G MESH', 'SAMPLE SENT TO UK', NULL, 'FEEDBACK AWAITED', NULL, 'RE', 'FEEDBACK PENDING | Timeline: FEB SECOND WEEK | Closure: MARCH SECOND WEEK', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'RE' AND project = 'R2G MESH' AND activity = 'SAMPLE SENT TO UK' AND deleted_at IS NULL
    );
  -- ATHER (1 rows)
  INSERT INTO project_items (client, project, activity, type, status, timeline, owner, remarks, closure_deadline, final_status)
    SELECT 'ATHER', 'KONARC FLOOR MAT', 'Cost shared/ further response from Ather awaited', NULL, 'FEEDBACK AWAITED', NULL, 'Ather', 'Timeline: Jan First week | Closure: Feb Third Week', NULL, 'Open'
    WHERE NOT EXISTS (
      SELECT 1 FROM project_items WHERE client = 'ATHER' AND project = 'KONARC FLOOR MAT' AND activity = 'Cost shared/ further response from Ather awaited' AND deleted_at IS NULL
    );

END $$;

COMMIT;

-- Verify
SELECT c.name AS client, COUNT(p.id) AS rows
FROM project_clients c
LEFT JOIN project_items p ON p.client = c.name AND p.deleted_at IS NULL
JOIN project_companies co ON co.id = c.company_id AND LOWER(co.name) = 'srn'
GROUP BY c.name ORDER BY c.name;