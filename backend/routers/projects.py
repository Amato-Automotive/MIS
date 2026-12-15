"""
AutoForm MIS — Projects (client project tracker) Router

The portal is the master copy (migrate_phase36_projects_crud.sql). Projects are
created, edited and deleted here; the registered workbook is an IMPORT that only
adds rows it has never added before, so nothing typed in the portal is ever
overwritten by the sheet.

The read side returns the live rows; the page works out each project's traffic
light for today (src/pages/projects/model.ts). Health is not stored, because it
changes with the date, not with the data.

Who can do what is decided in services/oem_access.py and enforced here, on every
endpoint; the page only mirrors it:
  • managers appoint company heads and see everything;
  • a company head runs their company's projects, clients and people;
  • a responsible person sees and edits only the projects that name them;
  • the sheet registry and the import are for managers.
"""
import secrets
import uuid
from collections import Counter
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from database import get_db
from models import SheetSource, SyncLog, User, UserModuleAccess
from routers.auth import get_current_user
from routers.oe_network import _db_message
from services.google_sheets import extract_sheet_id
from routers.auth import get_password_hash
from services.oem_access import (ADMIN_MODULE, MODULE_KEY, VIEWER_MODULE, Access, Person,
                                 load_access, name_key, names_in, rename_in)
from services.permissions import user_has_module
from services.projects_sync import STATUSES, parse_projects
from services.projects_sheets_write import update_row as sheet_update_row, append_row as sheet_append_row
from services.sync_logs import SYNC_LOG_RETENTION, prune_sync_logs

router = APIRouter(prefix="/projects", tags=["Projects"])

MODULE = "projects"
LABEL = "OEM Dashboard"

_IMPORT_COLS = ("id", "sheet_source_id", "client", "sheet_row", "project", "activity", "type",
                "status", "timeline", "owner", "remarks", "closure_deadline", "final_status",
                "sync_log_id", "import_key", "created_by", "updated_by")
_INSERT_CHUNK = 200


def _require_access(db: Session, user: User) -> None:
    if not (user_has_module(db, user, MODULE_KEY) or user_has_module(db, user, ADMIN_MODULE)
            or user_has_module(db, user, VIEWER_MODULE)):
        raise HTTPException(status_code=403, detail="Not authorized to access the OEM Dashboard")


def _access(db: Session, user: User) -> Access:
    _require_access(db, user)
    return load_access(db, user)


def _require_manager(db: Session, user: User) -> Access:
    a = _access(db, user)
    if not a.manager:
        raise HTTPException(status_code=403, detail="Only management can do this")
    return a


def _require_lead(db: Session, user: User) -> Access:
    """A manager or a company head."""
    a = _access(db, user)
    if not a.can_manage:
        raise HTTPException(status_code=403, detail="Only management can do this")
    return a


def _require_writer(db: Session, user: User) -> Access:
    a = _access(db, user)
    if a.viewer:
        raise HTTPException(status_code=403, detail="View-only access — this account cannot make changes")
    return a


def _pick_company(db: Session, a: Access, company_id: Optional[str], required: bool) -> Optional[str]:
    """The company a client or person goes to. A head's own company is filled in for
    them, and they cannot name another."""
    if not company_id:
        if not a.manager and len(a.companies) == 1:
            return next(iter(a.companies))
        if required or not a.manager:
            raise HTTPException(status_code=422, detail="Pick the company")
        return None
    cid = _uuid_or_404(company_id, "Company")
    if not a.manager and cid not in a.companies:
        raise HTTPException(status_code=403, detail="You can only do this for your own company")
    if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": cid}).scalar():
        raise HTTPException(status_code=404, detail="Company not found")
    return cid


def _source(db: Session, company_id: Optional[str] = None) -> Optional[SheetSource]:
    q = db.query(SheetSource).filter(SheetSource.module == MODULE)
    if company_id:
        q = q.filter(SheetSource.company_id == company_id)
    return q.first()


def _source_for_client(db: Session, client_name: str):
    """Find the sheet registered for the company that owns this client, if any."""
    return db.execute(text("""
        SELECT s.* FROM sheet_sources s
        JOIN project_clients c ON c.company_id = s.company_id
        WHERE s.module = 'projects' AND LOWER(c.name) = LOWER(:n)
        LIMIT 1
    """), {"n": client_name}).first()


# ── Companies ─────────────────────────────────────────────────────────────────

@router.get("/companies")
def list_companies(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _access(db, current_user)
    rows = db.execute(text("""
        SELECT co.id, co.name, co.sort_order,
               (SELECT COUNT(*) FROM project_clients c WHERE c.company_id = co.id) AS clients,
               (SELECT COUNT(*) FROM project_items p JOIN project_clients c ON c.name = p.client
                WHERE c.company_id = co.id AND p.deleted_at IS NULL) AS projects,
               s.id AS source_id
        FROM project_companies co
        LEFT JOIN sheet_sources s ON s.company_id = co.id AND s.module = 'projects'
        ORDER BY co.sort_order, LOWER(co.name)
    """)).mappings().all()
    if not a.sees_all:
        rows = [r for r in rows if str(r["id"]) in a.companies]
    heads: dict = {}
    if a.manager:
        for h in db.execute(text("""
            SELECT pca.company_id, u.id, u.name, u.email, u.role FROM project_company_admins pca
            JOIN users u ON u.id = pca.user_id ORDER BY LOWER(u.name)
        """)).mappings():
            heads.setdefault(str(h["company_id"]), []).append(
                {"id": str(h["id"]), "name": h["name"], "email": h["email"], "role": h["role"]})
    return [{**dict(r), "id": str(r["id"]), "has_sheet": r["source_id"] is not None,
             "source_id": str(r["source_id"]) if r["source_id"] else None,
             "heads": heads.get(str(r["id"]), [])} for r in rows]


class CompanyIn(BaseModel):
    name: str
    sort_order: Optional[int] = None


@router.post("/companies")
def create_company(body: CompanyIn, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    name = _clean_name(body.name, 80, "Company")
    order = body.sort_order if body.sort_order is not None else (
        db.execute(text("SELECT COALESCE(MAX(sort_order), 0) + 10 FROM project_companies")).scalar())
    try:
        new_id = db.execute(text(
            "INSERT INTO project_companies (name, sort_order) VALUES (:n, :o) RETURNING id"
        ), {"n": name, "o": order}).scalar()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, f"A company called '{name}' already exists")
    return {"id": str(new_id), "name": name, "sort_order": order, "clients": 0, "projects": 0, "has_sheet": False}


@router.put("/companies/{company_id}")
def update_company(company_id: str, body: CompanyIn, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    cid = _uuid_or_404(company_id, "Company")
    old = db.execute(text("SELECT name, sort_order FROM project_companies WHERE id = :id"), {"id": cid}).mappings().first()
    if not old:
        raise HTTPException(404, "Company not found")
    name = _clean_name(body.name, 80, "Company")
    order = body.sort_order if body.sort_order is not None else old["sort_order"]
    try:
        db.execute(text("UPDATE project_companies SET name = :n, sort_order = :o WHERE id = :id"),
                   {"n": name, "o": order, "id": cid})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(400, f"A company called '{name}' already exists")
    return {"id": cid, "name": name, "sort_order": order}


def _grant_module(db: Session, user: User, by: User) -> None:
    """Let this login open the OEM Dashboard. Which rows it sees is decided elsewhere."""
    if not user.is_active:
        raise HTTPException(status_code=400, detail=f"{user.name}'s login is switched off")
    if user_has_module(db, user, MODULE_KEY):
        return
    if user_has_module(db, user, VIEWER_MODULE):
        raise HTTPException(status_code=400, detail=f"{user.name} has view-only access to every company — "
                                                    "take that off on the Users page first")
    if not user_has_module(db, user, ADMIN_MODULE):
        db.add(UserModuleAccess(id=uuid.uuid4(), user_id=user.id, module=MODULE_KEY, granted_by=by.id))
        db.flush()


def _drop_admin_module(db: Session, user_id) -> None:
    """'projects_admin' with no company means every company, so it must not be left
    behind on someone who is, or was, the head of just one."""
    db.execute(text("DELETE FROM user_module_access WHERE user_id = :u AND module = :m"),
               {"u": str(user_id), "m": ADMIN_MODULE})


class CompanyAdminIn(BaseModel):
    user_id: str


@router.post("/companies/{company_id}/admins")
def add_company_admin(company_id: str, body: CompanyAdminIn, db: Session = Depends(get_db),
                      current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    cid = _uuid_or_404(company_id, "Company")
    uid = _uuid_or_404(body.user_id, "User")
    if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": cid}).scalar():
        raise HTTPException(404, "Company not found")
    head = db.get(User, uuid.UUID(uid))
    if not head:
        raise HTTPException(404, "User not found")
    if head.role == "superadmin":
        raise HTTPException(400, f"{head.name} is a super admin and always sees every company")
    _drop_admin_module(db, uid)
    _grant_module(db, head, current_user)
    db.execute(text("INSERT INTO project_company_admins (company_id, user_id) VALUES (:c, :u) ON CONFLICT DO NOTHING"),
               {"c": cid, "u": uid})
    db.commit()
    return {"assigned": True}


@router.delete("/companies/{company_id}/admins/{user_id}")
def remove_company_admin(company_id: str, user_id: str, db: Session = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    cid = _uuid_or_404(company_id, "Company")
    uid = _uuid_or_404(user_id, "User")
    db.execute(text(
        "DELETE FROM project_company_admins WHERE company_id = :c AND user_id = :u"
    ), {"c": cid, "u": uid})
    _drop_admin_module(db, uid)
    db.commit()
    return {"removed": True}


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
    company_id: Optional[str] = None   # required for per-company registration


@router.post("/sheet-sources")
def add_sheet_source(body: SheetSourceIn, db: Session = Depends(get_db),
                     current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    co_id: Optional[str] = None
    if body.company_id:
        co_id = _uuid_or_404(body.company_id, "Company")
        if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": co_id}).scalar():
            raise HTTPException(404, "Company not found")
    source = SheetSource(id=uuid.uuid4(), module=MODULE,
                         sheet_id=extract_sheet_id(body.sheet_url_or_id),
                         label=LABEL, created_by=current_user.id)
    if co_id:
        source.company_id = co_id
    db.add(source)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400,
                            detail="A projects sheet is already registered for this company — remove it first to replace it")
    db.refresh(source)
    return _source_out(db, source)


@router.get("/sheet-sources")
def list_sheet_sources(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    sources = db.query(SheetSource).filter(SheetSource.module == MODULE).all()
    return [_source_out(db, s) for s in sources]


@router.delete("/sheet-sources/{source_id}")
def delete_sheet_source(source_id: str, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    """Unregisters the workbook. The projects stay (ON DELETE SET NULL)."""
    _require_manager(db, current_user)
    source = db.query(SheetSource).filter(SheetSource.id == source_id, SheetSource.module == MODULE).first()
    if not source:
        raise HTTPException(status_code=404, detail="Sheet source not found")
    db.delete(source)
    db.commit()
    return {"deleted": True}


# ── Import ────────────────────────────────────────────────────────────────────

def _insert_new(db: Session, rows: list) -> int:
    """Multi-row INSERT … ON CONFLICT (import_key) DO NOTHING. Returns rows added.
    Only the column list and placeholder names are interpolated, both from
    _IMPORT_COLS; every value stays bound."""
    added = 0
    collist = ", ".join(_IMPORT_COLS)
    for i in range(0, len(rows), _INSERT_CHUNK):
        chunk = rows[i:i + _INSERT_CHUNK]
        values = ", ".join("(" + ", ".join(f":{c}_{n}" for c in _IMPORT_COLS) + ")" for n in range(len(chunk)))
        params = {f"{c}_{n}": row[c] for n, row in enumerate(chunk) for c in _IMPORT_COLS}
        added += db.execute(text(f"INSERT INTO project_items ({collist}) VALUES {values} "
                                 f"ON CONFLICT (import_key) DO NOTHING"), params).rowcount
    return added


def run_sync(db: Session, source: SheetSource, user_id) -> dict:
    """Read the workbook and add the rows not imported before, in one
    transaction under a NOWAIT lock on the source row. Existing projects —
    including ones edited or deleted in the portal — are never touched."""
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
        log.status, log.error_details = "Failed", "An import for this sheet was already running."
        db.commit()
        raise HTTPException(status_code=409, detail="The projects sheet is already importing — wait for that run to finish.")

    def fail(status: int, detail: str, stored: str):
        db.rollback()
        log.status, log.error_details = "Failed", stored
        db.commit()
        raise HTTPException(status_code=status, detail=detail)

    try:
        records, errors = parse_projects(source.sheet_id)
    except Exception as e:
        fail(502, f"Could not read the Google Sheet: {_db_message(e)}", _db_message(e, 4000))

    if not records:
        msg = "\n".join(errors) or "No project rows found."
        fail(422, msg, msg)

    try:
        stamp = {"sheet_source_id": str(source.id), "sync_log_id": str(log.id),
                 "created_by": str(user_id), "updated_by": str(user_id)}
        added = _insert_new(db, [{**r, **stamp, "id": str(uuid.uuid4()),
                                  "import_key": f"{source.sheet_id}:{r['client']}:{r['sheet_row']}"[:300]}
                                 for r in records])
        _register_clients(db, {r["client"] for r in records}, user_id)
        db.commit()
    except Exception as e:
        fail(500, f"Could not store imported rows: {_db_message(e)}", _db_message(e, 4000))

    log.rows_total = len(records)
    log.rows_inserted = added
    log.rows_updated = log.rows_failed = log.rows_deleted = 0
    log.status = "Done"
    log.error_details = "\n".join(errors) if errors else None
    db.commit()
    return {"sync_id": str(log.id), "rows_total": len(records), "rows_inserted": added,
            "rows_skipped": len(records) - added,
            "clients": len({r["client"] for r in records}), "warnings": errors[:50], "status": "Done"}


@router.post("/sync")
def sync(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_manager(db, current_user)
    source = _source(db)
    if not source:
        raise HTTPException(status_code=400, detail="No projects sheet registered yet")
    return run_sync(db, source, current_user.id)


@router.get("/sync-history")
def sync_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """The last few runs with their warnings — the warnings are the list of
    things to fix in the sheet, so they are shown, not just logged."""
    _require_manager(db, current_user)
    logs = (db.query(SyncLog).filter(SyncLog.module == MODULE)
            .order_by(SyncLog.synced_at.desc()).limit(SYNC_LOG_RETENTION).all())
    return [{"id": str(l.id), "status": l.status,
             "synced_at": l.synced_at.isoformat() if l.synced_at else None,
             "rows_total": l.rows_total, "rows_inserted": l.rows_inserted,
             "warnings": l.error_details.split("\n") if l.error_details else []} for l in logs]


# ── Read side ─────────────────────────────────────────────────────────────────

_SELECT = """
    SELECT p.id, p.client, p.project, p.activity, p.type, p.status, p.timeline, p.owner, p.remarks,
           p.closure_deadline AS closure, p.final_status AS final,
           (p.import_key IS NOT NULL AND p.import_key NOT LIKE 'sample:%') AS imported,
           (p.import_key LIKE 'sample:%') AS sample, p.updated_at, u.name AS updated_by_name
    FROM project_items p
    LEFT JOIN users u ON u.id = p.updated_by
"""


def _row_out(r) -> dict:
    d = dict(r)
    d["id"] = str(d["id"])
    # updated_at is still a timestamp; timeline/closure are now VARCHAR after phase-40
    if d.get("updated_at"):
        d["updated_at"] = d["updated_at"].isoformat()
    # timeline and closure may still be date objects on old rows (pre-migration) — normalise
    for k in ("timeline", "closure"):
        v = d.get(k)
        if v is None:
            pass
        elif hasattr(v, "isoformat"):
            d[k] = v.isoformat()
        else:
            d[k] = str(v)
    return d


@router.get("/items")
def items(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Every live project line plus sheet metadata. Filtering and health are
    done by the page: a few hundred rows at most, and doing it there keeps every
    figure consistent with the rows shown."""
    a = _access(db, current_user)
    rows = db.execute(text(_SELECT + " WHERE p.deleted_at IS NULL"
                           " ORDER BY p.client, p.sheet_row NULLS LAST, p.created_at")).mappings().all()
    s = _source(db) if a.manager else None
    log = _last_log(db, s) if s else None
    return {
        "rows": [{**_row_out(r), "can_edit": a.can_edit(r["client"], r["owner"]), "can_delete": a.runs(r["client"])}
                 for r in rows if a.can_see(r["client"], r["owner"])],
        "scope": {
            "all": a.sees_all,
            "viewer": a.viewer,
            "manager": a.manager,
            "can_manage": a.can_manage,
            "company_admin": bool(a.companies),
            "companies": sorted(a.companies),
            "person": a.people[0].name if a.people else None,
            "clients": None if a.sees_all else sorted(a.clients()),
        },
        "statuses": list(STATUSES),
        "sync": {"registered": s is not None,
                 "last_synced_at": log.synced_at.isoformat() if log and log.synced_at else None,
                 "last_sync_status": log.status if log else None},
    }


# ── Create / edit / delete ────────────────────────────────────────────────────

def _blank_to_none(v):
    if isinstance(v, str):
        v = " ".join(v.split())
        return v or None
    return v


class ProjectIn(BaseModel):
    client: Optional[str] = None        # required, but checked in _params for a plain message
    project: Optional[str] = None
    activity: Optional[str] = None
    type: Optional[str] = None
    status: Optional[str] = None
    timeline: Optional[str] = None      # free text: "Dec First Week", "Jan End" etc.
    owner: Optional[str] = None
    remarks: Optional[str] = None
    closure: Optional[str] = None       # free text: "Feb Third Week" etc.
    final: Optional[str] = None

    @field_validator("client", "project", "activity", "type", "status", "timeline",
                     "owner", "remarks", "closure", "final", mode="before")
    @classmethod
    def _clean(cls, v):
        return _blank_to_none(v)

    @field_validator("status")
    @classmethod
    def _cap_status(cls, v):
        # status is free text — just enforce the column length (200)
        return v[:200] if v else v


_LIMITS = {"client": 80, "project": 200, "type": 60, "owner": 100, "status": 200, "timeline": 100, "closure_deadline": 100, "final_status": 100}


def _canonical_client(db: Session, name: Optional[str]) -> Optional[str]:
    """The master list's spelling of a name typed in any case ('m&m' -> 'M&M')."""
    if not name:
        return name
    found = db.execute(text("SELECT name FROM project_clients WHERE LOWER(name) = LOWER(:n)"), {"n": name}).scalar()
    return found or name


def _params(db: Session, body: ProjectIn) -> dict:
    if not body.client or not body.project:
        raise HTTPException(status_code=422, detail="Client and Project / Model are required")
    body.client = _canonical_client(db, body.client)
    p = {"client": body.client, "project": body.project, "activity": body.activity, "type": body.type,
         "status": body.status, "timeline": body.timeline, "owner": body.owner, "remarks": body.remarks,
         "closure_deadline": body.closure, "final_status": body.final}
    for field, n in _LIMITS.items():
        if p[field] and len(p[field]) > n:
            raise HTTPException(status_code=422,
                                detail=f"{field.replace('_', ' ').capitalize()} must be at most {n} characters")
    return p


def _check_save(a: Access, p: dict, is_new: bool) -> None:
    """May this login save this project? A responsible person's own name is added to a
    new project, and has to stay on an existing one or they would lose sight of it."""
    if a.runs(p["client"]):
        return
    person = a.person_for(p["client"])
    if not person:
        raise HTTPException(status_code=403, detail=f"You are not assigned to client '{p['client']}'")
    if name_key(person.name) in names_in(p["owner"]):
        return
    if not is_new:
        raise HTTPException(status_code=422, detail=f"Keep your name ({person.name}) in Responsibility — "
                                                    "your company head can hand the project to someone else")
    p["owner"] = f"{p['owner']}/{person.name}" if p["owner"] else person.name
    if len(p["owner"]) > _LIMITS["owner"]:
        raise HTTPException(status_code=422, detail=f"Responsibility must be at most {_LIMITS['owner']} characters")


def _get_live(db: Session, item_id: str):
    try:
        uuid.UUID(item_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Project not found")
    row = db.execute(text(_SELECT + " WHERE p.id = :id AND p.deleted_at IS NULL"), {"id": item_id}).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found")
    return row


@router.post("/items")
def create_item(body: ProjectIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _require_writer(db, current_user)
    p = _params(db, body)
    _check_save(a, p, is_new=True)
    _register_clients(db, {p["client"]}, current_user.id)
    # Derive company_id from the client master
    co_id = db.execute(text(
        "SELECT company_id FROM project_clients WHERE LOWER(name) = LOWER(:n)"
    ), {"n": p["client"]}).scalar()
    new_id = str(uuid.uuid4())
    db.execute(text("""
        INSERT INTO project_items (id, client, project, activity, type, status, timeline, owner, remarks,
                                   closure_deadline, final_status, company_id, created_by, updated_by, updated_at)
        VALUES (:id, :client, :project, :activity, :type, :status, :timeline, :owner, :remarks,
                :closure_deadline, :final_status, :co_id, :uid, :uid, NOW())
    """), {**p, "id": new_id, "co_id": str(co_id) if co_id else None, "uid": str(current_user.id)})
    db.commit()
    row = _row_out(_get_live(db, new_id))

    # Best-effort write-back: append to the company's sheet if one is registered
    sheet_warning: Optional[str] = None
    source = _source_for_client(db, p["client"])
    if source:
        new_row_num = sheet_append_row(source.sheet_id, p["client"], p)
        if new_row_num:
            # Store import_key so future edits can find this row
            new_key = f"{source.sheet_id}:{p['client']}:{new_row_num}"[:300]
            db.execute(text(
                "UPDATE project_items SET import_key = :k, sheet_row = :r WHERE id = :id"
            ), {"k": new_key, "r": new_row_num, "id": new_id})
            db.commit()
        else:
            sheet_warning = "Project saved. Sheet write-back failed — check the service account has Editor access."

    if sheet_warning:
        row["_warning"] = sheet_warning
    return row


@router.put("/items/{item_id}")
def update_item(item_id: str, body: ProjectIn, db: Session = Depends(get_db),
                current_user: User = Depends(get_current_user)):
    a = _require_writer(db, current_user)
    existing = _get_live(db, item_id)
    if not a.can_edit(existing["client"], existing["owner"]):
        raise HTTPException(status_code=403, detail="This is not one of your projects")
    p = _params(db, body)
    _check_save(a, p, is_new=False)
    _register_clients(db, {p["client"]}, current_user.id)
    # Derive company_id if client changed
    co_id = db.execute(text(
        "SELECT company_id FROM project_clients WHERE LOWER(name) = LOWER(:n)"
    ), {"n": p["client"]}).scalar()
    db.execute(text("""
        UPDATE project_items SET client = :client, project = :project, activity = :activity, type = :type,
               status = :status, timeline = :timeline, owner = :owner, remarks = :remarks,
               closure_deadline = :closure_deadline, final_status = :final_status,
               company_id = :co_id, updated_by = :uid, updated_at = NOW()
        WHERE id = :id AND deleted_at IS NULL
    """), {**p, "id": item_id, "co_id": str(co_id) if co_id else None, "uid": str(current_user.id)})
    db.commit()
    row = _row_out(_get_live(db, item_id))

    # Best-effort write-back
    sheet_warning: Optional[str] = None
    import_key = existing.get("import_key") if hasattr(existing, "get") else None
    if not import_key:
        import_key = db.execute(text(
            "SELECT import_key FROM project_items WHERE id = :id"
        ), {"id": item_id}).scalar()
    if import_key and not str(import_key).startswith("sample:"):
        ok = sheet_update_row(import_key, p)
        if not ok:
            sheet_warning = "Project saved. Sheet write-back failed — check the service account has Editor access."
    elif not import_key:
        # Portal-created row: append it to the sheet now
        source = _source_for_client(db, p["client"])
        if source:
            new_row_num = sheet_append_row(source.sheet_id, p["client"], p)
            if new_row_num:
                new_key = f"{source.sheet_id}:{p['client']}:{new_row_num}"[:300]
                db.execute(text(
                    "UPDATE project_items SET import_key = :k, sheet_row = :r WHERE id = :id"
                ), {"k": new_key, "r": new_row_num, "id": item_id})
                db.commit()
            else:
                sheet_warning = "Project saved. Sheet write-back failed — check the service account has Editor access."

    if sheet_warning:
        row["_warning"] = sheet_warning
    return row


@router.delete("/items/{item_id}")
def delete_item(item_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Soft delete: an imported row keeps its import key, so the next import
    does not bring it back."""
    a = _require_writer(db, current_user)
    if not a.runs(_get_live(db, item_id)["client"]):
        raise HTTPException(status_code=403, detail="Only your company's management can delete a project")
    db.execute(text("UPDATE project_items SET deleted_at = NOW(), updated_by = :uid, updated_at = NOW() "
                    "WHERE id = :id"), {"id": item_id, "uid": str(current_user.id)})
    db.commit()
    return {"deleted": True}


# ── Masters: clients and responsible persons ─────────────────────────────────
#
# project_items stores client / owner as text (as the workbook does). Renaming a
# client or a person renames it on their projects. A client still used by a live
# project cannot be deleted; a person can, because Responsibility is free text and
# the list only decides who gets to log in and see what.

def _register_clients(db: Session, clients: set, user_id) -> None:
    """Add client names not yet on the list (case-insensitive). Part of the caller's transaction."""
    for n in clients:
        if n:
            db.execute(text("INSERT INTO project_clients (name, created_by) VALUES (:n, :u) ON CONFLICT DO NOTHING"),
                       {"n": n, "u": str(user_id) if user_id else None})


def _clean_name(v: Optional[str], limit: int, what: str) -> str:
    v = " ".join((v or "").split())
    if not v:
        raise HTTPException(status_code=422, detail=f"{what} name is required")
    if len(v) > limit:
        raise HTTPException(status_code=422, detail=f"{what} name must be at most {limit} characters")
    return v


def _uuid_or_404(v: str, what: str) -> str:
    try:
        return str(uuid.UUID(v))
    except ValueError:
        raise HTTPException(status_code=404, detail=f"{what} not found")


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


class ClientIn(BaseModel):
    name: str
    sort_order: Optional[int] = None
    company_id: Optional[str] = None


@router.get("/clients")
def list_clients(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _access(db, current_user)
    rows = db.execute(text("""
        SELECT c.id, c.name, c.sort_order, c.company_id, co.name AS company_name
        FROM project_clients c
        LEFT JOIN project_companies co ON co.id = c.company_id
        ORDER BY c.sort_order, LOWER(c.name)
    """)).mappings().all()
    seen = Counter(r[0] for r in db.execute(text(
        "SELECT client, owner FROM project_items WHERE deleted_at IS NULL")).all() if a.can_see(r[0], r[1]))
    allowed = a.clients()
    return [{**dict(r), "id": str(r["id"]), "projects": seen[r["name"]],
             "company_id": str(r["company_id"]) if r["company_id"] else None}
            for r in rows if r["name"] in allowed]


def _client_for(db: Session, a: Access, client_id: str):
    """The client, if this login runs it."""
    cid = _uuid_or_404(client_id, "Client")
    row = db.execute(text("SELECT id, name, sort_order, company_id FROM project_clients WHERE id = :id"),
                     {"id": cid}).mappings().first()
    if not row or not a.runs(row["name"]):
        raise HTTPException(status_code=404, detail="Client not found")
    return cid, row


def _client_taken(a: Access, name: str) -> HTTPException:
    mine = name.lower() in {c.lower() for c in a.clients()}
    return HTTPException(status_code=400, detail=f"A client called '{name}' already exists" + (
        "" if mine else " outside your company — ask management to move it"))


@router.post("/clients")
def create_client(body: ClientIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _require_lead(db, current_user)
    name = _clean_name(body.name, 80, "Client")
    order = body.sort_order if body.sort_order is not None else (
        db.execute(text("SELECT COALESCE(MAX(sort_order), 0) + 10 FROM project_clients")).scalar())
    co_id = _pick_company(db, a, body.company_id, required=False)
    try:
        new_id = db.execute(text(
            "INSERT INTO project_clients (name, sort_order, company_id, created_by) "
            "VALUES (:n, :o, :co, :u) RETURNING id"
        ), {"n": name, "o": order, "co": co_id, "u": str(current_user.id)}).scalar()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _client_taken(a, name)
    return {"id": str(new_id), "name": name, "sort_order": order, "company_id": co_id, "projects": 0}


@router.put("/clients/{client_id}")
def update_client(client_id: str, body: ClientIn, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    a = _require_lead(db, current_user)
    cid, old = _client_for(db, a, client_id)
    name = _clean_name(body.name, 80, "Client")
    order = body.sort_order if body.sort_order is not None else old["sort_order"]
    # Left out = keep the current company
    co_id = (_pick_company(db, a, body.company_id, required=False) if "company_id" in body.model_fields_set
             else str(old["company_id"]) if old["company_id"] else None)
    try:
        db.execute(text("UPDATE project_clients SET name = :n, sort_order = :o, company_id = :co WHERE id = :id"),
                   {"n": name, "o": order, "co": co_id, "id": cid})
        moved = 0
        if name != old["name"]:
            moved = db.execute(text("UPDATE project_items SET client = :new WHERE client = :old"),
                               {"new": name, "old": old["name"]}).rowcount
        db.execute(text("UPDATE project_items SET company_id = CAST(:co AS uuid) WHERE client = :n"),
                   {"co": co_id, "n": name})
        # A client that changes company is no longer ticked for the old company's people
        db.execute(text("DELETE FROM project_owner_clients oc USING project_owners o WHERE o.id = oc.owner_id "
                        "AND oc.client_id = :id AND o.company_id IS NOT NULL "
                        "AND o.company_id IS DISTINCT FROM CAST(:co AS uuid)"), {"id": cid, "co": co_id})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _client_taken(a, name)
    return {"id": cid, "name": name, "sort_order": order, "company_id": co_id, "projects_renamed": moved}


@router.delete("/clients/{client_id}")
def delete_client(client_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _require_lead(db, current_user)
    cid, row = _client_for(db, a, client_id)
    name = row["name"]
    used = db.execute(text("SELECT COUNT(*) FROM project_items WHERE client = :n AND deleted_at IS NULL"),
                      {"n": name}).scalar()
    if used:
        raise HTTPException(status_code=409,
                            detail=f"'{name}' still has {_plural(used, 'project')} — move or delete them first")
    db.execute(text("DELETE FROM project_clients WHERE id = :id"), {"id": cid})
    db.commit()
    return {"deleted": True}


class OwnerIn(BaseModel):
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    company_id: Optional[str] = None         # left out = unchanged (a head's own company on a new person)
    user_id: Optional[str] = None            # the MIS login this person uses; left out = unchanged
    client_ids: Optional[list[str]] = None   # None = leave the assignment as it is


def _people(db: Session, a: Access) -> list:
    """The responsible persons this login manages, with their login and clients."""
    rows = db.execute(text("""
        SELECT o.id, o.name, o.phone, o.email, o.company_id, o.user_id, u.name AS user_name, u.email AS user_email,
               COALESCE((SELECT array_agg(oc.client_id::text) FROM project_owner_clients oc WHERE oc.owner_id = o.id),
                        '{}') AS client_ids,
               COALESCE((SELECT array_agg(c.name::text) FROM project_owner_clients oc
                         JOIN project_clients c ON c.id = oc.client_id WHERE oc.owner_id = o.id), '{}') AS client_names
        FROM project_owners o
        LEFT JOIN users u ON u.id = o.user_id
        ORDER BY LOWER(o.name)
    """)).mappings().all()
    return [r for r in rows if a.manager or (r["company_id"] and str(r["company_id"]) in a.companies)]


def _as_person(r) -> Person:
    return Person(str(r["id"]), r["name"], str(r["company_id"]) if r["company_id"] else None,
                  frozenset(r["client_names"]))


@router.get("/owners")
def list_owners(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _access(db, current_user)
    if not a.can_manage:
        return []
    live = db.execute(text("SELECT client, owner FROM project_items WHERE deleted_at IS NULL")).all()
    out = []
    for r in _people(db, a):
        person = _as_person(r)
        d = {k: v for k, v in dict(r).items() if k != "client_names"}
        out.append({**d, "id": person.id, "company_id": person.company_id,
                    "user_id": str(r["user_id"]) if r["user_id"] else None,
                    "projects": sum(person.is_on(c, o, a.company_of) for c, o in live)})
    return out


@router.get("/users")
def list_users(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Logins a responsible person can be linked to. Managers pick from every active
    login; a company head only from those already linked to their own people, and
    brings in anyone else by email (create_login)."""
    a = _access(db, current_user)
    if not a.can_manage:
        return []
    rows = db.execute(text("SELECT id, name, email, role FROM users WHERE is_active ORDER BY LOWER(name)")).mappings().all()
    if not a.manager:
        linked = {str(p["user_id"]) for p in _people(db, a) if p["user_id"]}
        rows = [r for r in rows if str(r["id"]) in linked]
    return [{**dict(r), "id": str(r["id"])} for r in rows]


def _owner_for(db: Session, a: Access, owner_id: str):
    """The person, if this login manages them."""
    oid = _uuid_or_404(owner_id, "Person")
    row = next((r for r in _people(db, a) if str(r["id"]) == oid), None)
    if not row:
        raise HTTPException(status_code=404, detail="Person not found")
    return oid, row


def _link(db: Session, owner_id: str, company_id: Optional[str], user: User, by: User) -> None:
    other = db.execute(text("SELECT name FROM project_owners WHERE user_id = :u AND id <> :id "
                            "AND company_id IS NOT DISTINCT FROM CAST(:co AS uuid)"),
                       {"u": str(user.id), "id": owner_id, "co": company_id}).scalar()
    if other:
        raise HTTPException(status_code=400, detail=f"That login is already linked to '{other}'")
    _grant_module(db, user, by)
    db.execute(text("UPDATE project_owners SET user_id = :u, email = COALESCE(email, :e) WHERE id = :id"),
               {"u": str(user.id), "e": user.email, "id": owner_id})


def _save_link(db: Session, a: Access, owner_id: str, company_id: Optional[str], body: OwnerIn, by: User,
               current: Optional[str] = None) -> None:
    """Login link + client assignment, in the caller's transaction."""
    if "user_id" in body.model_fields_set:       # left out = keep the current link
        uid = _uuid_or_404(body.user_id, "User") if body.user_id else None
        if not uid:
            db.execute(text("UPDATE project_owners SET user_id = NULL WHERE id = :id"), {"id": owner_id})
        elif uid != current:
            user = db.get(User, uuid.UUID(uid))
            if not user or not (a.manager or uid in {str(p["user_id"]) for p in _people(db, a)}):
                raise HTTPException(status_code=404, detail="User not found")
            _link(db, owner_id, company_id, user, by)
    if body.client_ids is not None:
        ids = {_uuid_or_404(c, "Client") for c in body.client_ids}
        found = {str(r[0]): str(r[1]) if r[1] else None for r in db.execute(
            text("SELECT id, company_id FROM project_clients WHERE id = ANY(CAST(:ids AS uuid[]))"),
            {"ids": list(ids)}).all()}
        if len(found) != len(ids):
            raise HTTPException(status_code=404, detail="Client not found")
        if company_id and any(co != company_id for co in found.values()):
            raise HTTPException(status_code=400, detail="Pick clients from the person's own company")
        db.execute(text("DELETE FROM project_owner_clients WHERE owner_id = :id"), {"id": owner_id})
        for cid in ids:
            db.execute(text("INSERT INTO project_owner_clients (owner_id, client_id) VALUES (:o, :c)"),
                       {"o": owner_id, "c": cid})


def _owner_fields(body: OwnerIn) -> dict:
    phone = " ".join((body.phone or "").split()) or None
    email = (body.email or "").strip() or None
    if phone and len(phone) > 50:
        raise HTTPException(status_code=422, detail="Phone must be at most 50 characters")
    if email and (len(email) > 200 or "@" not in email):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    return {"n": _clean_name(body.name, 100, "Person's"), "p": phone, "e": email}


def _one_name(name: str) -> None:
    if len(names_in(name)) != 1:
        raise HTTPException(status_code=422, detail="Add one person at a time, without / , or &")


@router.post("/owners")
def create_owner(body: OwnerIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    a = _require_lead(db, current_user)
    f = _owner_fields(body)
    _one_name(f["n"])
    co_id = _pick_company(db, a, body.company_id, required=True)
    try:
        new_id = db.execute(text("INSERT INTO project_owners (name, phone, email, company_id, created_by) "
                                 "VALUES (:n, :p, :e, :co, :u) RETURNING id"),
                            {**f, "co": co_id, "u": str(current_user.id)}).scalar()
        _save_link(db, a, str(new_id), co_id, body, current_user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"'{f['n']}' is already on the list")
    return {"id": str(new_id), "name": f["n"], "phone": f["p"], "email": f["e"], "company_id": co_id}


def _rename_person(db: Session, a: Access, person: Person, new: str) -> int:
    """Rename them in Responsibility on their own projects, leaving co-owners alone."""
    n = 0
    for r in db.execute(text("SELECT id, client, owner FROM project_items WHERE owner IS NOT NULL")).all():
        if not person.is_on(r[1], r[2], a.company_of):
            continue
        owner = rename_in(r[2], person.name, new)
        if len(owner) > _LIMITS["owner"]:
            raise HTTPException(status_code=422, detail=f"That name is too long for '{r[2]}'")
        if owner != r[2]:
            db.execute(text("UPDATE project_items SET owner = :o WHERE id = :id"), {"o": owner, "id": str(r[0])})
            n += 1
    return n


@router.put("/owners/{owner_id}")
def update_owner(owner_id: str, body: OwnerIn, db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user)):
    a = _require_lead(db, current_user)
    oid, old = _owner_for(db, a, owner_id)
    f = _owner_fields(body)
    person = _as_person(old)
    if f["n"] != person.name:
        _one_name(f["n"])
    co_id = _pick_company(db, a, body.company_id, required=True) if body.company_id else person.company_id
    try:
        moved = _rename_person(db, a, person, f["n"]) if f["n"] != person.name else 0
        db.execute(text("UPDATE project_owners SET name = :n, phone = :p, email = :e, company_id = :co WHERE id = :id"),
                   {**f, "co": co_id, "id": oid})
        if co_id != person.company_id:
            db.execute(text("DELETE FROM project_owner_clients oc USING project_clients c WHERE c.id = oc.client_id "
                            "AND oc.owner_id = :id AND c.company_id IS DISTINCT FROM CAST(:co AS uuid)"),
                       {"id": oid, "co": co_id})
        _save_link(db, a, oid, co_id, body, current_user, str(old["user_id"]) if old["user_id"] else None)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"'{f['n']}' is already on the list")
    return {"id": oid, "name": f["n"], "phone": f["p"], "email": f["e"], "company_id": co_id,
            "projects_renamed": moved}


@router.delete("/owners/{owner_id}")
def delete_owner(owner_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Takes the person off the list, so their login no longer shows this company's
    projects. The projects keep the name in Responsibility."""
    a = _require_lead(db, current_user)
    oid, _ = _owner_for(db, a, owner_id)
    db.execute(text("DELETE FROM project_owners WHERE id = :id"), {"id": oid})
    db.commit()
    return {"deleted": True}


class LoginIn(BaseModel):
    email: str


@router.post("/owners/{owner_id}/login")
def create_login(owner_id: str, body: LoginIn, db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user)):
    """Give a responsible person a login: link the MIS account with this email, or
    create one if there is none.

    A new account is deliberately narrow: role 'staff', the OEM Dashboard module only,
    a one-time password it must change at first login. An existing account keeps its
    password and its other modules, and gains the OEM Dashboard."""
    a = _require_lead(db, current_user)
    oid, owner = _owner_for(db, a, owner_id)
    if owner["user_id"]:
        raise HTTPException(status_code=400, detail=f"'{owner['name']}' already has a login linked")
    co_id = str(owner["company_id"]) if owner["company_id"] else None
    email = body.email.strip().lower()
    if not email or "@" not in email or len(email) > 150 or " " in email:
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    user = db.query(User).filter(func.lower(User.email) == email).first()
    password = None
    if not user:
        password = secrets.token_urlsafe(9)          # 12 characters, shown once
        user = User(id=uuid.uuid4(), name=owner["name"], email=email, password_hash=get_password_hash(password),
                    role="staff", department="OEM", is_active=True, must_change_password=True,
                    created_by=current_user.id)
        db.add(user)
        db.flush()
    _link(db, oid, co_id, user, current_user)
    db.commit()
    return {"user_id": str(user.id), "name": owner["name"], "email": user.email, "temp_password": password}
