"""
AutoForm MIS — Projects (client project tracker) Router

One registered workbook, one tab per client. Registry and sync follow the
standard sheet_sources pattern used by Export. The read side is one endpoint:
it returns the rows exactly as stored, and the page works out each project's
traffic light for today (src/pages/projects/model.ts). Health is not stored,
because it changes with the date, not with the sheet.

Who can do what:
  • read and press Sync — anyone holding the 'projects' module.
  • register or remove the sheet — superadmin / management only, because
    removing it clears every synced project.
"""
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from database import get_db
from models import SheetSource, SyncLog, User
from routers.auth import get_current_user
from routers.oe_network import _bulk_insert, _db_message
from services.google_sheets import extract_sheet_id
from services.permissions import require_module
from services.projects_sync import STATUSES, parse_projects
from services.sync_logs import SYNC_LOG_RETENTION, prune_sync_logs

router = APIRouter(prefix="/projects", tags=["Projects"])

MODULE_KEY = "projects"
MODULE = "projects"
LABEL = "Client Projects"

_COLS = ("id", "sheet_source_id", "client", "sheet_row", "project", "activity", "type",
         "status", "timeline", "owner", "remarks", "closure_deadline", "final_status", "sync_log_id")


def _require_access(db: Session, user: User) -> None:
    require_module(db, user, MODULE_KEY)


def _require_admin(db: Session, user: User) -> None:
    require_module(db, user, MODULE_KEY)
    if user.role not in {"superadmin", "management"}:
        raise HTTPException(status_code=403,
                            detail="Only a superadmin or management user can manage the projects sheet")


def _source(db: Session) -> Optional[SheetSource]:
    return db.query(SheetSource).filter(SheetSource.module == MODULE).first()


def _last_log(db: Session, s: SheetSource) -> Optional[SyncLog]:
    return (db.query(SyncLog)
            .filter(SyncLog.module == MODULE, SyncLog.source_label == s.sheet_id)
            .order_by(SyncLog.synced_at.desc()).first())


def _source_out(db: Session, s: SheetSource) -> dict:
    log = _last_log(db, s)
    return {
        "id": str(s.id), "sheet_id": s.sheet_id, "label": s.label,
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "last_synced_at": log.synced_at.isoformat() if log and log.synced_at else None,
        "last_sync_status": log.status if log else None,
    }


# ── Registry ──────────────────────────────────────────────────────────────────

class SheetSourceIn(BaseModel):
    sheet_url_or_id: str


@router.post("/sheet-sources")
def add_sheet_source(body: SheetSourceIn, db: Session = Depends(get_db),
                     current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    source = SheetSource(id=uuid.uuid4(), module=MODULE, sheet_id=extract_sheet_id(body.sheet_url_or_id),
                         label=LABEL, created_by=current_user.id)
    db.add(source)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400,
                            detail="A projects sheet is already registered — remove it first to replace it")
    db.refresh(source)
    return _source_out(db, source)


@router.get("/sheet-sources")
def list_sheet_sources(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_access(db, current_user)
    s = _source(db)
    return [_source_out(db, s)] if s else []


@router.delete("/sheet-sources/{source_id}")
def delete_sheet_source(source_id: str, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    source = db.query(SheetSource).filter(SheetSource.id == source_id, SheetSource.module == MODULE).first()
    if not source:
        raise HTTPException(status_code=404, detail="Sheet source not found")
    rows = db.execute(text("SELECT COUNT(*) FROM project_items WHERE sheet_source_id = :sid"),
                      {"sid": str(source.id)}).scalar()
    db.delete(source)         # ON DELETE CASCADE clears the projects
    db.commit()
    return {"deleted": True, "rows_deleted": rows}


# ── Sync ──────────────────────────────────────────────────────────────────────

def run_sync(db: Session, source: SheetSource, user_id) -> dict:
    """Pull the workbook and replace the stored copy in one transaction, under a
    NOWAIT lock on the source row, so two presses of Sync cannot both insert and
    a failure leaves the previous data exactly as it was."""
    log = SyncLog(id=uuid.uuid4(), module=MODULE, source_label=source.sheet_id,
                  status="Processing", synced_by=user_id)
    db.add(log)
    db.commit()
    db.refresh(log)
    prune_sync_logs(db, MODULE, source.sheet_id)

    try:
        db.execute(text("SELECT 1 FROM sheet_sources WHERE id = :id FOR UPDATE NOWAIT"), {"id": str(source.id)})
    except OperationalError:
        db.rollback()
        log.status, log.error_details = "Failed", "A sync for this sheet was already running."
        db.commit()
        raise HTTPException(status_code=409, detail="The projects sheet is already syncing — wait for that run to finish.")

    def fail(status: int, detail: str, stored: str):
        db.rollback()
        log.status, log.error_details = "Failed", stored
        db.commit()
        raise HTTPException(status_code=status, detail=detail)

    try:
        records, errors = parse_projects(source.sheet_id)
    except Exception as e:
        fail(502, f"Could not sync from Google Sheets: {_db_message(e)}", _db_message(e, 4000))

    # Replacing the tracker with nothing would look like every project closed.
    if not records:
        msg = "\n".join(errors) or "No project rows found."
        fail(422, msg, msg)

    try:
        sid = str(source.id)
        deleted = db.execute(text("DELETE FROM project_items WHERE sheet_source_id = :sid"), {"sid": sid}).rowcount
        stamp = {"sheet_source_id": sid, "sync_log_id": str(log.id)}
        written = _bulk_insert(db, "project_items", _COLS,
                               [{**r, **stamp, "id": str(uuid.uuid4())} for r in records])
        db.commit()
    except Exception as e:
        fail(500, f"Could not store synced rows: {_db_message(e)}", _db_message(e, 4000))

    log.rows_total = log.rows_inserted = written
    log.rows_updated = log.rows_failed = 0
    log.rows_deleted = deleted
    log.status = "Done"
    log.error_details = "\n".join(errors) if errors else None
    db.commit()
    return {"sync_id": str(log.id), "rows_total": written, "rows_inserted": written, "rows_deleted": deleted,
            "clients": len({r["client"] for r in records}), "warnings": errors[:50], "status": "Done"}


@router.post("/sync")
def sync(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_access(db, current_user)
    source = _source(db)
    if not source:
        raise HTTPException(status_code=400, detail="No projects sheet registered yet")
    return run_sync(db, source, current_user.id)


@router.get("/sync-history")
def sync_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """The last few runs with their warnings — the warnings are the list of
    things to fix in the sheet, so they are shown, not just logged."""
    _require_access(db, current_user)
    logs = (db.query(SyncLog).filter(SyncLog.module == MODULE)
            .order_by(SyncLog.synced_at.desc()).limit(SYNC_LOG_RETENTION).all())
    return [{"id": str(l.id), "status": l.status,
             "synced_at": l.synced_at.isoformat() if l.synced_at else None,
             "rows_inserted": l.rows_inserted, "rows_deleted": l.rows_deleted,
             "warnings": l.error_details.split("\n") if l.error_details else []} for l in logs]


# ── Read side ─────────────────────────────────────────────────────────────────

@router.get("/items")
def items(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Every stored project line, in the order of the sheet, plus sync metadata.
    Filtering and health are done by the page: there are a few hundred rows at
    most, and doing it there keeps every figure consistent with the rows shown."""
    _require_access(db, current_user)
    s = _source(db)
    rows = db.execute(text("""
        SELECT client, project, activity, type, status, timeline, owner, remarks,
               closure_deadline AS closure, final_status AS final
        FROM project_items ORDER BY client, sheet_row
    """)).mappings().all()
    log = _last_log(db, s) if s else None
    return {
        "rows": [{**dict(r),
                  "timeline": r["timeline"].isoformat() if r["timeline"] else None,
                  "closure": r["closure"].isoformat() if r["closure"] else None} for r in rows],
        "statuses": list(STATUSES),
        "sync": {"registered": s is not None,
                 "last_synced_at": log.synced_at.isoformat() if log and log.synced_at else None,
                 "last_sync_status": log.status if log else None},
    }
