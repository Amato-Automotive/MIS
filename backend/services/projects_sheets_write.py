"""
AutoForm MIS — Write-back service for the OEM Dashboard.

When a project is created or edited in the portal and the company has a
registered Google Sheet, the matching row in the sheet is updated (or a new
row is appended) so the sheet stays in step with the portal.

IMPORTANT: The service account must have EDITOR access (not just Viewer) to the
sheet. In Google Drive: open the sheet → Share → add the service account email
→ Editor. Without this, every write-back will return a 403 and be logged as a
warning.

This is best-effort: a sheet write failure is logged and surfaced as a warning
in the API response, but it never rolls back the portal save. The portal
database is always the master copy.

Sheet column layout (column A is an empty marker; data starts at B):
  B  Project/Model          F  Responsibility (owner)
  C  On going activity      G  Remarks
  D  Type                   H  Project Closure Deadline
  E  Current Status         I  Final Project status
  F  Timeline
"""
import logging
import re
from typing import Optional

from services.google_sheets import get_sheets_service_rw, SHEETS_RETRIES

logger = logging.getLogger(__name__)

# Fields in sheet-column order (B through J)
_FIELDS = ["project", "activity", "type", "status", "timeline",
           "owner", "remarks", "closure_deadline", "final_status"]
_COL_START = "B"
_COL_END = chr(ord(_COL_START) + len(_FIELDS) - 1)   # "J"

# Extracts row number from a range like "M&M!B5:J5" or "Sheet1!A5"
_ROW_RE = re.compile(r"!(?:[A-Z]+)(\d+)")


def _fmt(v) -> str:
    if v is None:
        return ""
    if hasattr(v, "isoformat"):        # date / datetime
        return v.isoformat()
    return str(v)


def _row_values(row: dict) -> list:
    """Nine sheet-column values in B-to-J order."""
    return [_fmt(row.get(f)) for f in _FIELDS]


def _parse_import_key(import_key: str) -> Optional[tuple]:
    """Return (sheet_id, tab, row_num) from 'sheetid:TabName:rownum', or None."""
    # import_key may contain ':' in the sheet_id (it shouldn't but guard anyway)
    parts = import_key.split(":", 2)
    if len(parts) != 3:
        return None
    sheet_id, tab, row_str = parts
    try:
        return sheet_id, tab, int(row_str)
    except ValueError:
        return None


def update_row(import_key: str, row: dict) -> bool:
    """Write updated values to the existing sheet row identified by import_key.

    Returns True on success. Returns False and logs a warning on any error —
    the caller should surface this as a warning, not raise an exception."""
    parsed = _parse_import_key(import_key)
    if not parsed:
        logger.warning("projects write-back: bad import_key %r — skipped", import_key)
        return False
    sheet_id, tab, row_num = parsed
    range_a1 = f"{tab}!{_COL_START}{row_num}:{_COL_END}{row_num}"
    try:
        svc = get_sheets_service_rw()
        svc.spreadsheets().values().update(
            spreadsheetId=sheet_id,
            range=range_a1,
            valueInputOption="USER_ENTERED",
            body={"values": [_row_values(row)]},
        ).execute(num_retries=SHEETS_RETRIES)
        return True
    except Exception as e:
        logger.warning("projects write-back: update %s failed: %s", range_a1, e)
        return False


def append_row(sheet_id: str, tab: str, row: dict) -> Optional[int]:
    """Append a new row to the named tab.

    Returns the new 1-based row number on success, or None on error. The
    caller stores this as part of the import_key so future edits can find
    the row."""
    range_a1 = f"{tab}!A:{_COL_END}"
    try:
        svc = get_sheets_service_rw()
        result = svc.spreadsheets().values().append(
            spreadsheetId=sheet_id,
            range=range_a1,
            valueInputOption="USER_ENTERED",
            insertDataOption="INSERT_ROWS",
            body={"values": [[""] + _row_values(row)]},   # col A blank marker
        ).execute(num_retries=SHEETS_RETRIES)
        updated = result.get("updates", {}).get("updatedRange", "")
        m = _ROW_RE.search(updated)
        return int(m.group(1)) if m else None
    except Exception as e:
        logger.warning("projects write-back: append to %s/%s failed: %s", sheet_id, tab, e)
        return None
