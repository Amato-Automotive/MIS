"""
Load (or remove) the OEM Dashboard sample rows: the same placeholder rows the
preview page uses (src/pages/projects/sampleData.ts).

Sample rows carry import_key 'sample:<n>', so the page labels them "Sample
data" and they can all be removed in one go once the real projects are in:

    venv/Scripts/python seed_projects_sample.py           # load (safe to re-run)
    venv/Scripts/python seed_projects_sample.py --remove  # delete them all

Uses DATABASE_URL from backend/.env. Locally that is the tunnel to PRODUCTION.
"""
import json
import os
import re
import sys
import uuid

from dotenv import load_dotenv

load_dotenv()
from sqlalchemy import text  # noqa: E402
from database import engine  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
TS = os.path.join(HERE, "..", "src", "pages", "projects", "sampleData.ts")
FIELDS = ("client", "project", "activity", "type", "status", "timeline", "owner", "remarks", "closure", "final")


def load_rows() -> list:
    src = open(TS, encoding="utf-8").read()
    return json.loads(re.search(r"SAMPLE_ROWS[^=]*=\s*(\[.*\]);", src, re.S).group(1))


def main():
    with engine.begin() as c:
        if "--remove" in sys.argv:
            n = c.execute(text("DELETE FROM project_items WHERE import_key LIKE 'sample:%'")).rowcount
            print(f"Removed {n} sample rows.")
            return
        rows = load_rows()
        added = 0
        for i, r in enumerate(rows, start=1):
            added += c.execute(text("""
                INSERT INTO project_items (id, client, sheet_row, project, activity, type, status, timeline, owner,
                                           remarks, closure_deadline, final_status, import_key, updated_at)
                VALUES (:id, :client, :row, :project, :activity, :type, :status, :timeline, :owner,
                        :remarks, :closure, :final, :key, NOW())
                ON CONFLICT (import_key) DO NOTHING
            """), {**{k: r.get(k) for k in FIELDS}, "id": str(uuid.uuid4()), "row": i, "key": f"sample:{i}"}).rowcount
        print(f"Added {added} sample rows ({len(rows)} in the file).")


if __name__ == "__main__":
    main()
