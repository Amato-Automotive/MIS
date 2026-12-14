-- RP seed data — 89 projects, 12 clients, from "Dashboard Format_AMATO_Filled.xlsx".
--
-- Run AFTER migrate_phase39 and migrate_phase40. All or nothing, and safe to run
-- twice: a project already present (even one deleted in the portal) is skipped.
--
-- Rows come from the client tabs. Differences from the workbook, all deliberate:
--   * Final status is the summary tab's Open/Closed where the client tab says
--     Awaited/Nominated, which the portal's dropdown does not have.
--   * Real dates are stored YYYY-MM-DD so the health colours work; text such as
--     "Jan'26" or "TBC" is kept as typed.
--   * "Mr." dropped from Responsibility, as on the summary tab.

\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE rp_clients (name text, sort_order int) ON COMMIT DROP;
INSERT INTO rp_clients VALUES
    ('M&M', 10),
    ('SKODA-VW', 20),
    ('RENAULT-NISSAN', 30),
    ('STELLANTIS', 40),
    ('JSW', 50),
    ('MOBIS', 60),
    ('MAYUR', 70),
    ('VINFAST', 80),
    ('MERCEDES', 90),
    ('ADIENT', 100),
    ('LEAR', 110),
    ('TM SEATING', 120);

CREATE TEMP TABLE rp_rows (client text, sheet_row int, project text, activity text, type text, status text,
    timeline text, owner text, remarks text, closure text, final text) ON COMMIT DROP;
INSERT INTO rp_rows VALUES
    ('M&M', 3, 'W610', 'Wheel cover', 'RFQ', 'Quotes submitted, VOB awaited', 'Jan''26', 'Lave/Jagjeet', NULL, 'TBC', 'Open'),
    ('M&M', 4, 'Z115', 'Seat Cover', 'RFQ', 'Quotes submitted, VOB awaited', 'TBC', 'Lave/Parth', NULL, 'TBC', 'Open'),
    ('M&M', 5, 'Z115', '3D mat', 'RFQ', 'Quotes submitted, VOB awaited', 'TBC', 'Lave/Parth', NULL, 'TBC', 'Open'),
    ('M&M', 6, 'Z115', 'Body Cover', 'RFQ', 'Quotes submitted, VOB awaited', 'TBC', 'Lave/Parth', NULL, 'TBC', 'Open'),
    ('M&M', 7, 'Z115', 'Z115', NULL, 'RFQ awaited from M&M', 'TBC', 'Lave/Parth', NULL, 'TBC', 'Open'),
    ('M&M', 8, 'M210', 'Seat Cover', NULL, 'RFQ awaited from M&M', 'Jan''26', 'Lave/Jagjeet', NULL, 'Jan''26', 'Open'),
    ('M&M', 9, 'M210', 'Z115', NULL, 'RFQ awaited from M&M', 'Jan''26', 'Lave/Jagjeet', NULL, 'Jan''26', 'Open'),
    ('M&M', 10, 'M210', 'Comfort kit', 'RFQ', 'Quotes submitted, VOB awaited', 'Jan''26', 'Lave/Jagjeet', NULL, 'Jan''26', 'Open'),
    ('M&M', 11, 'Z121', 'Seat Cover', 'RFQ', 'Quotes submitted, VOB awaited', 'TBC', 'Lave/Kedar', NULL, 'TBC', 'Open'),
    ('M&M', 12, 'U171', 'Seat cover (Sporty & Adventure theme)', NULL, 'RFQ awaited from M&M', 'Jan''26', 'Lave/Sunil', 'Initital sample and renders ubmitted. Feedback awaited from Studio team', 'Jan''26', 'Open'),
    ('M&M', 13, 'U171', 'Kitting proposal', NULL, 'Proposal submitted to M&M. Feedback awaited', NULL, 'Lave/Neeraj Dadhwal', NULL, 'Dec''26', 'Open'),
    ('M&M', 14, 'XEV9S', 'Kitting proposal', NULL, 'Vehicle is being prepared. To be showcased on 17th Dec''26', '2026-12-17', 'Lave/Neeraj Dadhwal', NULL, 'TBC', 'Open'),
    ('M&M', 15, 'THAR OG', 'Seat Cover', 'RFQ', 'Quotes submitted, VOB awaited', NULL, 'Lave/Akash', NULL, 'TBC', 'Open'),
    ('M&M', 16, 'D101', 'Knee support cuhion', 'RFQ', 'Quotes submitted, VOB awaited', 'TBC', 'Lave/Sunil', NULL, 'TBC', 'Open'),
    ('M&M', 17, 'Tractor Division', 'Seat cover, foot mat, steering cover', NULL, 'Sample prepared. Fitment to be cheked st the dealership', 'Dec''26', 'Lave/Faizan', NULL, 'TBC', 'Open'),
    ('SKODA-VW', 3, 'KUSHAQ & SLAVIA PA', 'Seat Cover', 'RFQ', 'Nominated to AMATO', 'Oct''26', 'Lave/Nitin/Kunal', 'Sample and fitment report submitted.Feedback awaited.', 'Oct''26', 'Closed'),
    ('SKODA-VW', 4, 'VWSub4M', 'Seat Cover', 'RFQ', 'Design renders submitted and feedback awaited', 'TBC', 'Lave/Nitin', NULL, 'TBC', 'Open'),
    ('SKODA-VW', 5, 'Accessory', 'Lumbar Support', 'RFQ', 'Quotes submitted, nomination awaited.', 'TBC', 'Lave/Nitin', 'Sample submitted to PD team and feedback awaited.', 'TBC', 'Open'),
    ('RENAULT-NISSAN', 3, 'RB3L5', 'Seat cover', 'RFQ', 'Quotes submitted, nomination awaited.', 'TBC', 'Lave/Kartik/Naresh', NULL, 'Samples submitted for review.', 'Open'),
    ('RENAULT-NISSAN', 4, 'RB3L5', 'Steering cover', 'RFQ', 'Quotes submitted, nomination awaited.', 'TBC', 'Lave/Kartik/Naresh', NULL, NULL, 'Open'),
    ('RENAULT-NISSAN', 5, 'RB3L5', 'Body cover', 'RFQ', 'Quotes submitted, nomination awaited.', 'TBC', 'Lave/Kartik/Naresh', NULL, NULL, 'Open'),
    ('RENAULT-NISSAN', 6, 'RB3L5', '3D mats', 'RFQ', 'Quotes submitted', NULL, 'Lave/Kartik/Naresh', NULL, 'Nominated to exisiting vendor', 'Closed'),
    ('RENAULT-NISSAN', 7, 'Magnite', 'Kitting Proposal', NULL, 'Proposal submitted to Renault. Feedback awaited', NULL, 'Lave/Kartik/Nagraj', NULL, NULL, 'Open'),
    ('RENAULT-NISSAN', 8, 'RB3K2', 'Fuel Lid Animation', 'RFQ', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 9, 'RB3K2', 'Storage Organizer', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 10, 'RB3K2', 'Pet Accesssories', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 11, 'RB3K2', 'Frunk Light', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 12, 'RB3K2', 'Partition Grid', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 13, 'RB3K2', 'Decals', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 14, 'RB3K2', 'Rear sit out', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 15, 'RB3K2', 'Roof Lighting', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 16, 'RB3K2', 'Screen Guard', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 17, 'RB3K2', 'Moon roof illumination', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 18, 'RB3K2', 'Hand protection', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 19, 'RB3K2', 'Floor mat 7D moulded mat', 'RFQ', 'Quotes submitted, nomination awaited.', NULL, 'Kartik/ Vin Enterprise/ Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 20, 'RB3K2', 'Floor mat carpet', 'RFQ', 'Quotes submitted, nomination awaited.', NULL, 'Kartik/ Vin Enterprise/ Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 21, 'RB3K2', 'Floor mat printed', 'RFQ', 'Quotes submitted, nomination awaited.', NULL, 'Kartik/ Vin Enterprise/ Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 22, 'RB3K2', 'Floor mat rubber', 'RFQ', 'Quotes submitted, nomination awaited.', NULL, 'Kartik/VINTT/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 23, 'RB3K2', 'Rear entry sill plate', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 24, 'RB3K2', 'AC embellisher', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 25, 'RB3K2', 'Lamp Garnish', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 26, 'RB3K2', 'Boot Liner', 'RFQ', NULL, NULL, NULL, NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 27, 'RB3K2', 'Boot Mat', 'RFQ', 'Quotes submitted, nomination awaited.', NULL, 'Kartik/VINTT/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 28, 'RB3K2', 'Sun Blinds', 'RFQ', NULL, NULL, 'Kartik/Deevanshu/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 29, 'RB3K2', 'Fire extenguisher bracket', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 30, 'RB3K2', 'Car Cover', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 31, 'RB3K2', 'Sports Pedal', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 32, 'RB3K2', 'Seat Cover', 'RFQ', NULL, NULL, 'Kartik/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 33, 'RB3K2', 'Frunk Mat', 'RFQ', NULL, NULL, 'Kartik/VINTT/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 34, 'RB3K2', 'Tailgate template', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 35, 'RB3K2', 'Rear Dash cam', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 36, 'RB3K2', 'Boot organizer', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 37, 'RB3K2', 'Smart storage solution', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 38, 'RB3K2', 'Horizontal Trunk storage', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 39, 'RB3K2', 'Vertical trunk storage', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 40, 'RB3K2', 'Trunck Threshold bench', 'RFQ', NULL, NULL, 'Kartik/SRN/Naresh', NULL, 'TBC', 'Open'),
    ('RENAULT-NISSAN', 41, 'RB3K2', 'Wireless Charger', 'RFQ', NULL, NULL, 'Kartik/Ankur/Naresh', NULL, 'TBC', 'Open'),
    ('STELLANTIS', 3, 'Jeep Sport Edition', 'Kitting proposal', NULL, 'Design proposal sbmitted ans shortlisted 2 designs', 'Jan''26', 'Lave/Kartik/Mahin', 'Waiting for child parts and seats for further development and feasibility check.', 'Jan''26', 'Open'),
    ('JSW', 3, 'J01', '7D mat', 'RFQ', 'Nominated to AMATO', 'Nov''26', 'Lave/Ankit/Guga', NULL, 'Supply to be initiated.', 'Closed'),
    ('JSW', 4, 'J01', 'Comfort kit', 'RFQ', 'Nominated to other vendor', 'Nov''26', 'Lave/Ankit/Guga', NULL, NULL, 'Closed'),
    ('JSW', 5, 'J01', 'Lumbar support', 'RFQ', 'Nominated to AMATO', 'Nov''26', 'Lave/Ankit/Guga', NULL, 'Feedback awaited.', 'Closed'),
    ('JSW', 6, 'J01', 'Protective disposalbe cover', 'RFQ', 'Quotes to be submitted', 'Nov''26', 'Lave/Ankit', NULL, NULL, 'Open'),
    ('MOBIS', 3, 'Bayon/BC4i', 'Neckrest & Cushion Kit', 'C/O', 'Closed', NULL, 'Karan', 'Nominated to AMATO', 'Nov''26 last week', 'Closed'),
    ('MOBIS', 4, 'Ioniq/HE1', 'Seat Cover', 'RFQ', 'Samples developed, Final fitment awaited', 'Dec 3rd Week', 'Karan', NULL, 'Dec 4th Week', 'Open'),
    ('MOBIS', 5, 'Ioniq/HE1', 'Neckrest & Cushion Kit', 'RFI', 'Proposal PPT shared', NULL, 'Karan', NULL, NULL, 'Open'),
    ('MOBIS', 6, 'Ioniq/HE1', 'Charging Plug Cover', 'RFI', 'Proposal images shared', NULL, 'Karan', NULL, NULL, 'Open'),
    ('MOBIS', 7, 'Creta/SX3', 'Seat Cover', 'RFQ', 'Submitted the quotation, result awaited', NULL, 'Karan', NULL, NULL, 'Open'),
    ('MAYUR', 3, 'VW panels', 'Shell Beige', 'RFQ', 'Sample submitted for testing', 'Nov''26', 'Lave/Amar/Manish', NULL, 'Nov''26', 'Closed'),
    ('VINFAST', 3, 'VF5', 'Floor Mat', 'RFI', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 4, 'VF5', 'Door Visor', 'RFI', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 5, 'VF5', 'Parcel Tray', 'RFI', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 6, 'VF5', 'Mud Flap', 'RFI', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 7, 'Universal', 'Car Care products', 'SOR', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 8, 'Universal', 'Head Rest Cushion', 'SOR', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 9, 'Universal', 'Back rest pillow', 'SOR', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 10, 'Universal', 'Microfiber cloth', 'SOR', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('VINFAST', 11, 'Universal', 'Brand keychains', 'SOR', 'Quotes submitted, nomination awaited.', 'TBC', 'Kartik / Raghav Mittal', NULL, 'TBC', 'Open'),
    ('MERCEDES', 3, 'GLC Electric', 'Car Cover', NULL, '2nd sample being developed', 'TBC', 'Kartik/Kathir', '1st sample required some measurement corrections. New measurements taken', 'TBC', 'Open'),
    ('MERCEDES', 4, 'GLC Electric', 'Sun roof Blinds', NULL, '2nd sample being developed', 'TBC', 'Kartik/Kathir', '1st sample required some measurement corrections. New measurements taken', 'TBC', 'Open'),
    ('MERCEDES', 5, 'GLC Electric', 'Cushion Pillows', NULL, 'Sample Submitted. Awating PO of 15 more cushions for new launch', NULL, 'Kartik/Praveen/Kathir', NULL, NULL, NULL),
    ('MERCEDES', 6, 'GLC Electric', 'Headrest Cushions', NULL, 'Sample Submitted. Need corrections in length. Update design team.', NULL, 'Kartik/Praveen/Kathir', NULL, NULL, NULL),
    ('MERCEDES', 7, 'GLC Electric', 'Rear Seat Entertainment', NULL, 'Sample Submitted. Issues in the AV.', NULL, 'Ankur/Kartik/Kathir', NULL, NULL, NULL),
    ('MERCEDES', 8, 'GLC Electric', 'Car Air puifier', NULL, 'Sample submitted. Not upto their standard', NULL, 'Ankur/Kartik/Kathir', NULL, NULL, NULL),
    ('MERCEDES', 9, 'EQS', 'Sun blinds', NULL, 'Business going on.', NULL, 'Ankur/Kartik/Kathir', 'New PO of 300 sets awaited', 'TBC', 'Closed'),
    ('MERCEDES', 10, 'EQS', 'Car Spa Essentials ( Auto smart kit)', NULL, 'Business going on.', NULL, 'Ankur/Kartik/Kathir', 'New PO of 150 sets received', 'TBC', 'Closed'),
    ('ADIENT', 3, 'Nexon Garuda', 'Trim cover', 'RFQ', 'PO Recived , IN SOP STAGE', '2027-01-01', 'Pankaj Dhiman', NULL, '2027-01-01', 'Open'),
    ('LEAR', 3, 'U171', 'Trim cover', 'RFQ', 'PO Recived , IN SOP STAGE', '2027-01-01', 'Pankaj Dhiman', NULL, '2027-01-01', 'Open'),
    ('LEAR', 4, 'M210', 'Trim cover', 'RFQ', 'POPending , IN SOP STAGE', '2027-01-01', 'Pankaj Dhiman', NULL, '2027-01-01', 'Open'),
    ('LEAR', 5, 'D101', 'Trim cover', 'RFQ', 'intial phase , under discussion with customer', '2027-06-01', 'Pankaj Dhiman', NULL, '2027-06-01', 'Open');

DO $$
DECLARE rp UUID; clash text;
BEGIN
  SELECT id INTO rp FROM project_companies WHERE LOWER(name) = 'rp';
  IF rp IS NULL THEN RAISE EXCEPTION 'RP company not found - run migrate_phase39 first'; END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'project_items'
             AND column_name = 'timeline' AND data_type = 'date') THEN
    RAISE EXCEPTION 'project_items.timeline is still a DATE - run migrate_phase40 first';
  END IF;

  SELECT string_agg(c.name, ', ') INTO clash
  FROM project_clients c JOIN rp_clients r ON LOWER(r.name) = LOWER(c.name)
  WHERE c.company_id <> rp;
  IF clash IS NOT NULL THEN RAISE EXCEPTION 'Already assigned to another company: %', clash; END IF;

  INSERT INTO project_clients (name, sort_order, company_id)
  SELECT name, sort_order, rp FROM rp_clients
  ON CONFLICT (LOWER(name)) DO UPDATE SET company_id = rp;

  -- Use the client's name as the portal spells it: rows join to clients by name.
  INSERT INTO project_items (client, sheet_row, project, activity, type, status, timeline, owner,
                             remarks, closure_deadline, final_status, company_id)
  SELECT c.name, r.sheet_row, r.project, r.activity, r.type, r.status, r.timeline, r.owner,
         r.remarks, r.closure, r.final, rp
  FROM rp_rows r JOIN project_clients c ON LOWER(c.name) = LOWER(r.client)
  WHERE NOT EXISTS (
    SELECT 1 FROM project_items p
    WHERE LOWER(p.client) = LOWER(r.client) AND p.project = r.project
      AND p.activity IS NOT DISTINCT FROM r.activity
      AND COALESCE(p.import_key, '') NOT LIKE 'sample:%');
END $$;

COMMIT;

-- Verify: expect 89 projects in total on a first run
SELECT c.name AS client, COUNT(p.id) AS projects,
       COUNT(p.id) FILTER (WHERE p.import_key LIKE 'sample:%') AS of_which_sample
FROM project_clients c
JOIN project_companies co ON co.id = c.company_id AND LOWER(co.name) = 'rp'
LEFT JOIN project_items p ON p.client = c.name AND p.deleted_at IS NULL
GROUP BY c.name, c.sort_order ORDER BY c.sort_order;
