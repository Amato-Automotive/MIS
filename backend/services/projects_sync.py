"""
AutoForm MIS — Projects: the parser for the client project tracker workbook.

One tab per client, every tab with the same header row:

    Project/Model | On going activity | Type | Current Status | Timeline |
    Responsibility | Remarks | Project Closure Deadline | Final Project status

The tab's name IS the client. A tab called MASTER SUMMARY is skipped — it is a
hand-typed roll-up of the others, and the dashboard computes its own.

Quiet hazards this guards against:

  RENAMED HEADER   Columns are found by name, not position, so reordering is
                   fine; a retyped header would make a field blank on every
                   row, so a tab missing one is reported by name.
  NOT A DATE       "Timeline: soon" is stored empty and reported. A made-up
                   date would colour the project red or green for no reason.
  UNKNOWN STATUS   Kept as typed and warned about. The dropdown belongs to the
                   team; dropping the row would hide a project.
  A TAB WITH       Reported rather than silently dropped, so a client whose
  NO HEADER        tab was rebuilt does not just vanish from the dashboard.
  EMPTY RESULT     No project rows at all is a parse error the router turns
                   into a failed sync, so the stored data is never replaced
                   with nothing.

Pure (grids in, rows out) so the rules are unit-tested; only parse_projects
touches Google.
"""
from typing import Optional

from services.oe_network_sync import _clean, _cut, _fetch_all_grids, parse_date_cell

SKIP_TABS = {"MASTER SUMMARY", "SUMMARY", "LISTS", "README"}
STATUSES = ("Not Started", "In Progress", "On Hold", "Delayed", "Completed")

# header (spaces/punctuation/case ignored) -> output field
_HEADERS = {
    "PROJECTMODEL": "project", "PROJECT": "project", "MODEL": "project",
    "ONGOINGACTIVITY": "activity", "ACTIVITY": "activity",
    "TYPE": "type",
    "CURRENTSTATUS": "status", "STATUS": "status",
    "TIMELINE": "timeline",
    "RESPONSIBILITY": "owner", "OWNER": "owner",
    "REMARKS": "remarks",
    "PROJECTCLOSUREDEADLINE": "closure_deadline", "CLOSUREDEADLINE": "closure_deadline",
    "FINALPROJECTSTATUS": "final_status", "FINALSTATUS": "final_status",
}
_REQUIRED_FIELDS = ("project",)
_EXPECTED_FIELDS = ("project", "activity", "type", "status", "timeline", "owner",
                    "remarks", "closure_deadline", "final_status")


def _hkey(v) -> str:
    return "".join(ch for ch in str(v).upper() if ch.isalnum()) if v is not None else ""


def _status(raw, where: str, label: str, errors: list) -> Optional[str]:
    s = _clean(raw)
    if not s:
        return None
    for known in STATUSES:
        if s.lower() == known.lower():
            return known
    errors.append(f"{where}: {label} {s!r} is not one of {', '.join(STATUSES)} — kept as typed, "
                  f"but it will not be coloured or filtered like the others.")
    return _cut(s, 30)


def _find_header(grid: list):
    """(row_idx, {field: col_idx}) for the first of the top rows with the project column."""
    for r_idx, line in enumerate(grid[:5]):
        cols: dict = {}
        for c_idx, v in enumerate(line or []):
            f = _HEADERS.get(_hkey(v))
            if f:
                cols.setdefault(f, c_idx)
        if all(f in cols for f in _REQUIRED_FIELDS):
            return r_idx, cols
    return None


def parse_projects_grids(grids: dict):
    """(records, errors) from {tab title: grid}."""
    records: list = []
    errors: list = []
    for title, grid in grids.items():
        client = " ".join(str(title).split())
        if client.upper() in SKIP_TABS:
            continue
        hdr = _find_header(grid or [])
        if not hdr:
            errors.append(f"Tab '{client}' has no 'Project/Model' header in its first rows — "
                          f"the whole tab was skipped.")
            continue
        h_idx, cols = hdr
        missing = [f for f in _EXPECTED_FIELDS if f not in cols]
        if missing:
            errors.append(f"Tab '{client}' has no column for: {', '.join(missing)} — "
                          f"those fields are empty on every row. Check the header row.")

        def cell(line, field):
            c = cols.get(field)
            return line[c] if c is not None and c < len(line) else None

        for i, line in enumerate(grid[h_idx + 1:], start=h_idx + 2):
            line = line or []
            project = _clean(cell(line, "project"))
            if not project:
                # A row with detail but no project is data we would drop quietly.
                if any(_clean(cell(line, f)) for f in ("activity", "status", "timeline", "owner")):
                    errors.append(f"{client} row {i}: has details but no Project/Model — skipped.")
                continue
            where = f"{client} row {i}"
            rec = {"client": _cut(client, 80), "sheet_row": i, "project": _cut(project, 200)}
            rec["activity"] = _clean(cell(line, "activity"))
            rec["type"] = _cut(_clean(cell(line, "type")), 60)
            rec["status"] = _status(cell(line, "status"), where, "Current Status", errors)
            rec["owner"] = _cut(_clean(cell(line, "owner")), 100)
            rec["remarks"] = _clean(cell(line, "remarks"))
            rec["final_status"] = _status(cell(line, "final_status"), where, "Final Project status", errors)
            for field, label in (("timeline", "Timeline"), ("closure_deadline", "Project Closure Deadline")):
                raw = cell(line, field)
                d = parse_date_cell(raw)
                if d is None and _clean(raw):
                    errors.append(f"{where}: {label} {_clean(raw)!r} is not a date — left blank.")
                rec[field] = d
            records.append(rec)

    if not records and not errors:
        errors.append("No project rows found in any client tab.")
    return records, errors


def parse_projects(sheet_id: str):
    return parse_projects_grids(_fetch_all_grids(sheet_id))
