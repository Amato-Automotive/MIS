"""
AutoForm MIS — Projects (client project tracker) Router

The portal is the master copy (migrate_phase36_projects_crud.sql). Projects are
created, edited and deleted here; the registered workbook is an IMPORT that only
adds rows it has never added before, so nothing typed in the portal is ever
overwritten by the sheet.

The read side returns the live rows; the page works out each project's traffic
light for today (src/pages/projects/model.ts). Health is not stored, because it
changes with the date, not with the data.

Who can do what (migrate_phase38_projects_scope.sql):
  • OEM admins — superadmin, management, and anyone holding the
    'projects_admin' module — everything: every client's rows, the Clients &
    People lists, linking people to logins, creating a login for a responsible
    person, importing, the sheet registry.
  • anyone else holding the 'projects' module — reads, adds, edits and deletes
    rows ONLY for the clients assigned to the responsible person linked to their
    login. A login not linked to a person sees nothing. Enforced here, on every
    endpoint; the page only mirrors it.
"""
import secrets
import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from database import get_db
from models import SheetSource, SyncLog, User, UserModuleAccess
from routers.auth import get_current_user
from routers.oe_network import _db_message
from services.google_sheets import extract_sheet_id
from routers.auth import get_password_hash
from services.permissions import user_has_module
from services.projects_sync import STATUSES, parse_projects
from services.projects_sheets_write import update_row as sheet_update_row, append_row as sheet_append_row
from services.sync_logs import SYNC_LOG_RETENTION, prune_sync_logs

router = APIRouter(prefix="/projects", tags=["Projects"])

MODULE_KEY = "projects"
MODULE = "projects"
LABEL = "OEM Dashboard"

_IMPORT_COLS = ("id", "sheet_source_id", "client", "sheet_row", "project", "activity", "type",
                "status", "timeline", "owner", "remarks", "closure_deadline", "final_status",
                "sync_log_id", "import_key", "created_by", "updated_by")
_INSERT_CHUNK = 200


ADMIN_MODULE = "projects_admin"
VIEWER_MODULE = "projects_viewer"
MANAGER_ROLES = {"superadmin", "management"}


def _require_access(db: Session, user: User) -> None:
    if not (user_has_module(db, user, MODULE_KEY) or user_has_module(db, user, ADMIN_MODULE)
            or user_has_module(db, user, VIEWER_MODULE)):
        raise HTTPException(status_code=403, detail="Not authorized to access the OEM Dashboard")


def _is_viewer(db: Session, user: User) -> bool:
    """True when the user holds only the viewer module — read all, no write."""
    if user.role in MANAGER_ROLES:
        return False
    if user_has_module(db, user, ADMIN_MODULE) or user_has_module(db, user, MODULE_KEY):
        return False
    return user_has_module(db, user, VIEWER_MODULE)


def _is_manager(db: Session, user: User) -> bool:
    """Full manager: sees and changes everything, manages sheets and masters.
    projects_admin users with company assignments are company admins, not full
    managers — they still see only their company's data."""
    if user.role in MANAGER_ROLES:
        return True
    if not user_has_module(db, user, ADMIN_MODULE):
        return False
    # projects_admin + company assignments = company admin, NOT full manager
    has_co = db.execute(text(
        "SELECT 1 FROM project_company_admins WHERE user_id = :u LIMIT 1"
    ), {"u": str(user.id)}).scalar()
    return not bool(has_co)


def _require_admin(db: Session, user: User) -> None:
    _require_access(db, user)
    if not _is_manager(db, user):
        # Company admins count as admins for most management operations
        if user_has_module(db, user, ADMIN_MODULE):
            return
        raise HTTPException(status_code=403, detail="Only an OEM Dashboard admin can do this")


def _require_write(db: Session, user: User) -> None:
    """Raise 403 when the user has view-only access."""
    if _is_viewer(db, user):
        raise HTTPException(status_code=403,
                            detail="View-only access — this account cannot make changes")


def _scope(db: Session, user: User) -> Optional[set]:
    """Returns:
      None — see all clients (manager or viewer — writes are blocked separately for viewers)
      set  — only the client names this user may read and edit
    """
    if _is_manager(db, user) or _is_viewer(db, user):
        return None
    # Company admin: all clients in their assigned companies
    if user_has_module(db, user, ADMIN_MODULE):
        co_ids = db.execute(text(
            "SELECT company_id FROM project_company_admins WHERE user_id = :u"
        ), {"u": str(user.id)}).scalars().all()
        if co_ids:
            names = db.execute(text(
                "SELECT name FROM project_clients WHERE company_id = ANY(CAST(:ids AS uuid[]))"
            ), {"ids": [str(c) for c in co_ids]}).scalars().all()
            return set(names)
        return None   # admin with no company = full access (backward compat)
    # Per-owner scope (projects module)
    rows = db.execute(text("""
        SELECT c.name FROM project_owners o
        JOIN project_owner_clients oc ON oc.owner_id = o.id
        JOIN project_clients c ON c.id = oc.client_id
        WHERE o.user_id = :u
    """), {"u": str(user.id)}).scalars().all()
    return set(rows)


def _check_client(scope: Optional[set], client: str) -> None:
    if scope is not None and client not in scope:
        raise HTTPException(status_code=403, detail=f"You are not assigned to client '{client}'")


def _source(db: Session, company_id: Optional[str] = None) -> Optional[SheetSource]:
    q = db.query(SheetSource).filter(SheetSource.module == MODULE)
    if company_id:
        q = q.filter(SheetSource.company_id == company_id)
    return q.first()


def _source_for_client(db: Session, client_name: str) -> Optional[SheetSource]:
    """Find the sheet registered for the company that owns this client, if any."""
    return db.execute(text("""
        SELECT s.* FROM sheet_sources s
        JOIN project_clients c ON c.company_id = s.company_id
        WHERE s.module = 'projects' AND LOWER(c.name) = LOWER(:n)
        LIMIT 1
    """), {"n": client_name}).mappings().first()


# ── Companies ─────────────────────────────────────────────────────────────────

@router.get("/companies")
def list_companies(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_access(db, current_user)
    rows = db.execute(text("""
        SELECT co.id, co.name, co.sort_order,
               COUNT(DISTINCT c.id) AS clients,
               COUNT(p.id) FILTER (WHERE p.deleted_at IS NULL) AS projects,
               s.sheet_id IS NOT NULL AS has_sheet,
               s.id AS source_id
        FROM project_companies co
        LEFT JOIN project_clients c ON c.company_id = co.id
        LEFT JOIN project_items p ON p.company_id = co.id
        LEFT JOIN sheet_sources s ON s.company_id = co.id AND s.module = 'projects'
        GROUP BY co.id, co.name, co.sort_order, s.sheet_id, s.id
        ORDER BY co.sort_order, LOWER(co.name)
    """)).mappings().all()
    # For company admins, return only their companies
    if user_has_module(db, current_user, ADMIN_MODULE) and not _is_manager(db, current_user):
        my_co = set(str(c) for c in db.execute(text(
            "SELECT company_id FROM project_company_admins WHERE user_id = :u"
        ), {"u": str(current_user.id)}).scalars().all())
        rows = [r for r in rows if str(r["id"]) in my_co]
    return [{**dict(r), "id": str(r["id"]),
             "source_id": str(r["source_id"]) if r["source_id"] else None} for r in rows]


class CompanyIn(BaseModel):
    name: str
    sort_order: Optional[int] = None


@router.post("/companies")
def create_company(body: CompanyIn, db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    if not _is_manager(db, current_user):
        raise HTTPException(403, "Only a full manager can create companies")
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
    _require_admin(db, current_user)
    if not _is_manager(db, current_user):
        raise HTTPException(403, "Only a full manager can rename companies")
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


@router.get("/companies/{company_id}/admins")
def list_company_admins(company_id: str, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    cid = _uuid_or_404(company_id, "Company")
    rows = db.execute(text("""
        SELECT u.id, u.name, u.email FROM project_company_admins pca
        JOIN users u ON u.id = pca.user_id
        WHERE pca.company_id = :cid ORDER BY LOWER(u.name)
    """), {"cid": cid}).mappings().all()
    return [{"id": str(r["id"]), "name": r["name"], "email": r["email"]} for r in rows]


class CompanyAdminIn(BaseModel):
    user_id: str


@router.post("/companies/{company_id}/admins")
def add_company_admin(company_id: str, body: CompanyAdminIn, db: Session = Depends(get_db),
                      current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    if not _is_manager(db, current_user):
        raise HTTPException(403, "Only a full manager can assign company admins")
    cid = _uuid_or_404(company_id, "Company")
    uid = _uuid_or_404(body.user_id, "User")
    if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": cid}).scalar():
        raise HTTPException(404, "Company not found")
    if not db.execute(text("SELECT 1 FROM users WHERE id = :id"), {"id": uid}).scalar():
        raise HTTPException(404, "User not found")
    try:
        db.execute(text(
            "INSERT INTO project_company_admins (company_id, user_id) VALUES (:c, :u) ON CONFLICT DO NOTHING"
        ), {"c": cid, "u": uid})
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(400, str(e))
    return {"assigned": True}


@router.delete("/companies/{company_id}/admins/{user_id}")
def remove_company_admin(company_id: str, user_id: str, db: Session = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    if not _is_manager(db, current_user):
        raise HTTPException(403, "Only a full manager can remove company admins")
    cid = _uuid_or_404(company_id, "Company")
    uid = _uuid_or_404(user_id, "User")
    db.execute(text(
        "DELETE FROM project_company_admins WHERE company_id = :c AND user_id = :u"
    ), {"c": cid, "u": uid})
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
    _require_admin(db, current_user)
    co_id: Optional[str] = None
    if body.company_id:
        co_id = _uuid_or_404(body.company_id, "Company")
        if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": co_id}).scalar():
            raise HTTPException(404, "Company not found")
        # Company admins can only register their own company's sheet
        if not _is_manager(db, current_user):
            mine = db.execute(text(
                "SELECT 1 FROM project_company_admins WHERE user_id = :u AND company_id = :c"
            ), {"u": str(current_user.id), "c": co_id}).scalar()
            if not mine:
                raise HTTPException(403, "You can only register a sheet for your own company")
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
    _require_access(db, current_user)
    sources = db.query(SheetSource).filter(SheetSource.module == MODULE).all()
    # Company admins see only their company's sheets
    if user_has_module(db, current_user, ADMIN_MODULE) and not _is_manager(db, current_user):
        my_co = set(str(c) for c in db.execute(text(
            "SELECT company_id FROM project_company_admins WHERE user_id = :u"
        ), {"u": str(current_user.id)}).scalars().all())
        sources = [s for s in sources if s.company_id and str(s.company_id) in my_co]
    return [_source_out(db, s) for s in sources]


@router.delete("/sheet-sources/{source_id}")
def delete_sheet_source(source_id: str, db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    """Unregisters the workbook. The projects stay (ON DELETE SET NULL)."""
    _require_admin(db, current_user)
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
        _register_names(db, {r["client"] for r in records}, {r["owner"] for r in records if r.get("owner")}, user_id)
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
    _require_admin(db, current_user)
    source = _source(db)
    if not source:
        raise HTTPException(status_code=400, detail="No projects sheet registered yet")
    return run_sync(db, source, current_user.id)


@router.get("/sync-history")
def sync_history(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """The last few runs with their warnings — the warnings are the list of
    things to fix in the sheet, so they are shown, not just logged."""
    _require_admin(db, current_user)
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
    _require_access(db, current_user)
    scope = _scope(db, current_user)
    s = _source(db)
    rows = db.execute(text(_SELECT + " WHERE p.deleted_at IS NULL"
                           + ("" if scope is None else " AND p.client = ANY(:allowed)")
                           + " ORDER BY p.client, p.sheet_row NULLS LAST, p.created_at"),
                      {} if scope is None else {"allowed": list(scope)}).mappings().all()
    log = _last_log(db, s) if s else None
    person = None if scope is None else db.execute(
        text("SELECT name FROM project_owners WHERE user_id = :u"), {"u": str(current_user.id)}).scalar()
    is_co_admin = user_has_module(db, current_user, ADMIN_MODULE) and not _is_manager(db, current_user)
    co_ids = []
    if is_co_admin:
        co_ids = [str(c) for c in db.execute(text(
            "SELECT company_id FROM project_company_admins WHERE user_id = :u"
        ), {"u": str(current_user.id)}).scalars().all()]
    return {
        "rows": [_row_out(r) for r in rows],
        "scope": {
            "all": scope is None,
            "viewer": _is_viewer(db, current_user),
            "company_admin": is_co_admin,
            "companies": co_ids,
            "person": person,
            "clients": None if scope is None else sorted(scope),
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


def _canonical(db: Session, table: str, name: Optional[str]) -> Optional[str]:
    """The master list's spelling of a name typed in any case ('m&m' -> 'M&M')."""
    if not name:
        return name
    found = db.execute(text(f"SELECT name FROM {table} WHERE LOWER(name) = LOWER(:n)"), {"n": name}).scalar()
    return found or name


def _params(db: Session, body: ProjectIn) -> dict:
    if not body.client or not body.project:
        raise HTTPException(status_code=422, detail="Client and Project / Model are required")
    body.client = _canonical(db, "project_clients", body.client)
    body.owner = _canonical(db, "project_owners", body.owner)
    for field, n in _LIMITS.items():
        v = getattr(body, field)
        if v and len(v) > n:
            raise HTTPException(status_code=422, detail=f"{field.title()} must be at most {n} characters")
    return {"client": body.client, "project": body.project, "activity": body.activity, "type": body.type,
            "status": body.status, "timeline": body.timeline, "owner": body.owner, "remarks": body.remarks,
            "closure_deadline": body.closure, "final_status": body.final}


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
    _require_access(db, current_user)
    _require_write(db, current_user)
    scope = _scope(db, current_user)
    p = _params(db, body)
    _check_client(scope, p["client"])
    _register_names(db, {p["client"]}, {p["owner"]} if p["owner"] else set(), current_user.id)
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
    _require_access(db, current_user)
    _require_write(db, current_user)
    scope = _scope(db, current_user)
    existing = _get_live(db, item_id)
    _check_client(scope, existing["client"])
    p = _params(db, body)
    _check_client(scope, p["client"])
    _register_names(db, {p["client"]}, {p["owner"]} if p["owner"] else set(), current_user.id)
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
    _require_access(db, current_user)
    _require_write(db, current_user)
    _check_client(_scope(db, current_user), _get_live(db, item_id)["client"])
    db.execute(text("UPDATE project_items SET deleted_at = NOW(), updated_by = :uid, updated_at = NOW() "
                    "WHERE id = :id"), {"id": item_id, "uid": str(current_user.id)})
    db.commit()
    return {"deleted": True}


# ── Masters: clients and responsible persons ─────────────────────────────────
#
# project_items stores client / owner as text (as the workbook does). These
# lists are what the portal offers; renaming one renames it on every project,
# and one still used by a live project cannot be deleted.

def _register_names(db: Session, clients: set, owners: set, user_id) -> None:
    """Add names not yet on the lists (case-insensitive). Part of the caller's transaction."""
    uid = str(user_id) if user_id else None
    for n in clients:
        if n:
            db.execute(text("INSERT INTO project_clients (name, created_by) VALUES (:n, :u) ON CONFLICT DO NOTHING"),
                       {"n": n, "u": uid})
    for n in owners:
        if n:
            db.execute(text("INSERT INTO project_owners (name, created_by) VALUES (:n, :u) ON CONFLICT DO NOTHING"),
                       {"n": n, "u": uid})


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


def _rename_everywhere(db: Session, column: str, old: str, new: str) -> int:
    """column is 'client' or 'owner' — fixed by the callers, never user input."""
    if old == new:
        return 0
    return db.execute(text(f"UPDATE project_items SET {column} = :new, updated_at = NOW() WHERE {column} = :old"),
                      {"new": new, "old": old}).rowcount


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


class ClientIn(BaseModel):
    name: str
    sort_order: Optional[int] = None
    company_id: Optional[str] = None


@router.get("/clients")
def list_clients(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_access(db, current_user)
    scope = _scope(db, current_user)
    rows = db.execute(text("""
        SELECT c.id, c.name, c.sort_order, c.company_id,
               co.name AS company_name,
               COUNT(p.id) FILTER (WHERE p.deleted_at IS NULL) AS projects
        FROM project_clients c
        LEFT JOIN project_companies co ON co.id = c.company_id
        LEFT JOIN project_items p ON p.client = c.name
        GROUP BY c.id, c.name, c.sort_order, c.company_id, co.name
        ORDER BY c.sort_order, LOWER(c.name)
    """)).mappings().all()
    return [{**dict(r), "id": str(r["id"]),
             "company_id": str(r["company_id"]) if r["company_id"] else None}
            for r in rows if scope is None or r["name"] in scope]


@router.post("/clients")
def create_client(body: ClientIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    name = _clean_name(body.name, 80, "Client")
    order = body.sort_order if body.sort_order is not None else (
        db.execute(text("SELECT COALESCE(MAX(sort_order), 0) + 10 FROM project_clients")).scalar())
    co_id: Optional[str] = None
    if body.company_id:
        co_id = _uuid_or_404(body.company_id, "Company")
        if not db.execute(text("SELECT 1 FROM project_companies WHERE id = :id"), {"id": co_id}).scalar():
            raise HTTPException(404, "Company not found")
    try:
        new_id = db.execute(text(
            "INSERT INTO project_clients (name, sort_order, company_id, created_by) "
            "VALUES (:n, :o, :co, :u) RETURNING id"
        ), {"n": name, "o": order, "co": co_id, "u": str(current_user.id)}).scalar()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"A client called '{name}' already exists")
    return {"id": str(new_id), "name": name, "sort_order": order, "company_id": co_id, "projects": 0}


@router.put("/clients/{client_id}")
def update_client(client_id: str, body: ClientIn, db: Session = Depends(get_db),
                  current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    cid = _uuid_or_404(client_id, "Client")
    old = db.execute(text("SELECT name, sort_order, company_id FROM project_clients WHERE id = :id"), {"id": cid}).mappings().first()
    if not old:
        raise HTTPException(status_code=404, detail="Client not found")
    name = _clean_name(body.name, 80, "Client")
    order = body.sort_order if body.sort_order is not None else old["sort_order"]
    co_id: Optional[str] = None
    if body.company_id:
        co_id = _uuid_or_404(body.company_id, "Company")
    elif "company_id" not in body.model_fields_set:
        # Keep existing company_id if not explicitly sent
        co_id = old.get("company_id")
    try:
        db.execute(text("UPDATE project_clients SET name = :n, sort_order = :o, company_id = :co WHERE id = :id"),
                   {"n": name, "o": order, "co": co_id, "id": cid})
        moved = _rename_everywhere(db, "client", old["name"], name)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"A client called '{name}' already exists")
    return {"id": cid, "name": name, "sort_order": order, "company_id": co_id, "projects_renamed": moved}


@router.delete("/clients/{client_id}")
def delete_client(client_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    cid = _uuid_or_404(client_id, "Client")
    name = db.execute(text("SELECT name FROM project_clients WHERE id = :id"), {"id": cid}).scalar()
    if not name:
        raise HTTPException(status_code=404, detail="Client not found")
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
    user_id: Optional[str] = None            # the MIS login this person uses; left out = unchanged
    client_ids: Optional[list[str]] = None   # None = leave the assignment as it is


@router.get("/owners")
def list_owners(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_access(db, current_user)
    rows = db.execute(text("""
        SELECT o.id, o.name, o.phone, o.email, o.user_id, u.name AS user_name, u.email AS user_email,
               (SELECT COUNT(*) FROM project_items p WHERE p.owner = o.name AND p.deleted_at IS NULL) AS projects,
               COALESCE((SELECT array_agg(oc.client_id::text) FROM project_owner_clients oc WHERE oc.owner_id = o.id),
                        '{}') AS client_ids
        FROM project_owners o
        LEFT JOIN users u ON u.id = o.user_id
        ORDER BY LOWER(o.name)
    """)).mappings().all()
    return [{**dict(r), "id": str(r["id"]), "user_id": str(r["user_id"]) if r["user_id"] else None} for r in rows]


@router.get("/users")
def list_users(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Active logins, for linking a responsible person to the account they use."""
    _require_admin(db, current_user)
    rows = db.execute(text("SELECT id, name, email, role FROM users WHERE is_active ORDER BY LOWER(name)")).mappings().all()
    return [{**dict(r), "id": str(r["id"])} for r in rows]


def _save_link(db: Session, owner_id: str, body: OwnerIn) -> None:
    """Login link + client assignment, in the caller's transaction."""
    uid = _uuid_or_404(body.user_id, "User") if body.user_id else None
    if uid and not db.execute(text("SELECT 1 FROM users WHERE id = :u"), {"u": uid}).scalar():
        raise HTTPException(status_code=404, detail="User not found")
    if uid:
        other = db.execute(text("SELECT name FROM project_owners WHERE user_id = :u AND id <> :id"),
                           {"u": uid, "id": owner_id}).scalar()
        if other:
            raise HTTPException(status_code=400, detail=f"That login is already linked to '{other}'")
    if "user_id" in body.model_fields_set:       # left out = keep the current link
        db.execute(text("UPDATE project_owners SET user_id = :u WHERE id = :id"), {"u": uid, "id": owner_id})
    if body.client_ids is not None:
        ids = {_uuid_or_404(c, "Client") for c in body.client_ids}
        if ids:
            found = db.execute(text("SELECT COUNT(*) FROM project_clients WHERE id = ANY(CAST(:ids AS uuid[]))"),
                               {"ids": list(ids)}).scalar()
            if found != len(ids):
                raise HTTPException(status_code=404, detail="Client not found")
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


@router.post("/owners")
def create_owner(body: OwnerIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    f = _owner_fields(body)
    try:
        new_id = db.execute(text("INSERT INTO project_owners (name, phone, email, created_by) "
                                 "VALUES (:n, :p, :e, :u) RETURNING id"), {**f, "u": str(current_user.id)}).scalar()
        _save_link(db, str(new_id), body)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"'{f['n']}' is already on the list")
    return {"id": str(new_id), "name": f["n"], "phone": f["p"], "email": f["e"], "projects": 0}


@router.put("/owners/{owner_id}")
def update_owner(owner_id: str, body: OwnerIn, db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    oid = _uuid_or_404(owner_id, "Person")
    old = db.execute(text("SELECT name FROM project_owners WHERE id = :id"), {"id": oid}).scalar()
    if not old:
        raise HTTPException(status_code=404, detail="Person not found")
    f = _owner_fields(body)
    try:
        db.execute(text("UPDATE project_owners SET name = :n, phone = :p, email = :e WHERE id = :id"), {**f, "id": oid})
        moved = _rename_everywhere(db, "owner", old, f["n"])
        _save_link(db, oid, body)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"'{f['n']}' is already on the list")
    return {"id": oid, "name": f["n"], "phone": f["p"], "email": f["e"], "projects_renamed": moved}


@router.delete("/owners/{owner_id}")
def delete_owner(owner_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _require_admin(db, current_user)
    oid = _uuid_or_404(owner_id, "Person")
    name = db.execute(text("SELECT name FROM project_owners WHERE id = :id"), {"id": oid}).scalar()
    if not name:
        raise HTTPException(status_code=404, detail="Person not found")
    used = db.execute(text("SELECT COUNT(*) FROM project_items WHERE owner = :n AND deleted_at IS NULL"),
                      {"n": name}).scalar()
    if used:
        raise HTTPException(status_code=409,
                            detail=f"'{name}' is responsible for {_plural(used, 'project')} — reassign them first")
    db.execute(text("DELETE FROM project_owners WHERE id = :id"), {"id": oid})
    db.commit()
    return {"deleted": True}


class LoginIn(BaseModel):
    email: str


@router.post("/owners/{owner_id}/login")
def create_login(owner_id: str, body: LoginIn, db: Session = Depends(get_db),
                 current_user: User = Depends(get_current_user)):
    """Create an MIS login for a responsible person and link it.

    The account is deliberately narrow: role 'staff', the OEM Dashboard module
    only, a one-time password it must change at first login. What it sees is
    then decided by the clients ticked for the person."""
    _require_admin(db, current_user)
    oid = _uuid_or_404(owner_id, "Person")
    owner = db.execute(text("SELECT name, user_id, email FROM project_owners WHERE id = :id"), {"id": oid}).mappings().first()
    if not owner:
        raise HTTPException(status_code=404, detail="Person not found")
    if owner["user_id"]:
        raise HTTPException(status_code=400, detail=f"'{owner['name']}' already has a login linked")
    email = body.email.strip().lower()
    if not email or "@" not in email or len(email) > 200 or " " in email:
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409,
                            detail="That email already has an MIS login — link it with the key button instead")

    password = secrets.token_urlsafe(9)          # 12 characters, shown once
    user = User(id=uuid.uuid4(), name=owner["name"], email=email, password_hash=get_password_hash(password),
                role="staff", department="OEM", is_active=True, must_change_password=True,
                created_by=current_user.id)
    db.add(user)
    db.flush()
    db.add(UserModuleAccess(id=uuid.uuid4(), user_id=user.id, module=MODULE_KEY, granted_by=current_user.id))
    db.execute(text("UPDATE project_owners SET user_id = :u, email = COALESCE(email, :e) WHERE id = :id"),
               {"u": str(user.id), "e": email, "id": oid})
    db.commit()
    return {"user_id": str(user.id), "name": user.name, "email": email, "temp_password": password}
