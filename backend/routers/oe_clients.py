"""
OE Network — Client + Contact CRUD
Manages OEM brand accounts and their key contacts.
Management/superadmin only.
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import text
from database import get_db
from routers.auth import get_current_user

router = APIRouter(prefix="/oe-network/clients", tags=["OE Clients"])

ALLOWED_ROLES = {"superadmin", "management"}

def _require_management(current_user=Depends(get_current_user)):
    if current_user.role not in ALLOWED_ROLES:
        raise HTTPException(status_code=403, detail="Management access required")
    return current_user


# ── Pydantic models ────────────────────────────────────────────────────────────

class ClientIn(BaseModel):
    oem_brand: str
    name: str
    region: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    status: str = "active"
    notes: Optional[str] = None
    responsible_user_id: Optional[str] = None

class ContactIn(BaseModel):
    name: str
    designation: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    is_primary: bool = False
    notes: Optional[str] = None


# ── Helpers ────────────────────────────────────────────────────────────────────

def _row_to_dict(row):
    return dict(row._mapping)


# ── Client endpoints ───────────────────────────────────────────────────────────

@router.get("")
def list_clients(db: Session = Depends(get_db), _=Depends(_require_management)):
    rows = db.execute(text("""
        SELECT
            c.id, c.oem_brand, c.name, c.region, c.city, c.state,
            c.phone, c.email, c.status, c.notes,
            c.responsible_user_id,
            u.name AS responsible_name,
            c.created_at, c.updated_at
        FROM oem_clients c
        LEFT JOIN users u ON u.id = c.responsible_user_id
        ORDER BY c.oem_brand, c.name
    """)).fetchall()

    # Attach contacts
    client_ids = [r.id for r in rows]
    contacts_map: dict[int, list] = {r.id: [] for r in rows}
    if client_ids:
        contacts = db.execute(text("""
            SELECT id, client_id, name, designation, phone, email, is_primary, notes, created_at
            FROM oem_client_contacts
            WHERE client_id = ANY(:ids)
            ORDER BY is_primary DESC, name
        """), {"ids": client_ids}).fetchall()
        for c in contacts:
            contacts_map[c.client_id].append(_row_to_dict(c))

    result = []
    for r in rows:
        d = _row_to_dict(r)
        d["contacts"] = contacts_map[r.id]
        result.append(d)
    return result


@router.post("")
def create_client(body: ClientIn, db: Session = Depends(get_db), _=Depends(_require_management)):
    row = db.execute(text("""
        INSERT INTO oem_clients (oem_brand, name, region, city, state, phone, email, status, notes, responsible_user_id)
        VALUES (:oem_brand, :name, :region, :city, :state, :phone, :email, :status, :notes,
                :responsible_user_id::uuid)
        RETURNING id, oem_brand, name, region, city, state, phone, email, status, notes,
                  responsible_user_id, created_at, updated_at
    """), {**body.model_dump(), "responsible_user_id": body.responsible_user_id or None}).fetchone()
    db.commit()
    result = _row_to_dict(row)
    result["contacts"] = []
    result["responsible_name"] = None
    if body.responsible_user_id:
        u = db.execute(text("SELECT name FROM users WHERE id = :id::uuid"),
                       {"id": body.responsible_user_id}).fetchone()
        if u:
            result["responsible_name"] = u.name
    return result


@router.patch("/{client_id}")
def update_client(client_id: int, body: ClientIn, db: Session = Depends(get_db), _=Depends(_require_management)):
    row = db.execute(text("""
        UPDATE oem_clients
        SET oem_brand = :oem_brand, name = :name, region = :region, city = :city,
            state = :state, phone = :phone, email = :email, status = :status,
            notes = :notes, responsible_user_id = :responsible_user_id::uuid,
            updated_at = NOW()
        WHERE id = :id
        RETURNING id, oem_brand, name, region, city, state, phone, email, status, notes,
                  responsible_user_id, created_at, updated_at
    """), {**body.model_dump(), "id": client_id,
           "responsible_user_id": body.responsible_user_id or None}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Client not found")
    db.commit()
    result = _row_to_dict(row)
    result["responsible_name"] = None
    if body.responsible_user_id:
        u = db.execute(text("SELECT name FROM users WHERE id = :id::uuid"),
                       {"id": body.responsible_user_id}).fetchone()
        if u:
            result["responsible_name"] = u.name
    return result


@router.delete("/{client_id}")
def delete_client(client_id: int, db: Session = Depends(get_db), _=Depends(_require_management)):
    r = db.execute(text("DELETE FROM oem_clients WHERE id = :id RETURNING id"), {"id": client_id}).fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Client not found")
    db.commit()
    return {"deleted": client_id}


# ── Contact endpoints ──────────────────────────────────────────────────────────

@router.post("/{client_id}/contacts")
def add_contact(client_id: int, body: ContactIn, db: Session = Depends(get_db), _=Depends(_require_management)):
    # Verify client exists
    if not db.execute(text("SELECT 1 FROM oem_clients WHERE id = :id"), {"id": client_id}).fetchone():
        raise HTTPException(status_code=404, detail="Client not found")
    row = db.execute(text("""
        INSERT INTO oem_client_contacts (client_id, name, designation, phone, email, is_primary, notes)
        VALUES (:client_id, :name, :designation, :phone, :email, :is_primary, :notes)
        RETURNING id, client_id, name, designation, phone, email, is_primary, notes, created_at
    """), {**body.model_dump(), "client_id": client_id}).fetchone()
    db.commit()
    return _row_to_dict(row)


@router.patch("/contacts/{contact_id}")
def update_contact(contact_id: int, body: ContactIn, db: Session = Depends(get_db), _=Depends(_require_management)):
    row = db.execute(text("""
        UPDATE oem_client_contacts
        SET name = :name, designation = :designation, phone = :phone,
            email = :email, is_primary = :is_primary, notes = :notes
        WHERE id = :id
        RETURNING id, client_id, name, designation, phone, email, is_primary, notes, created_at
    """), {**body.model_dump(), "id": contact_id}).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Contact not found")
    db.commit()
    return _row_to_dict(row)


@router.delete("/contacts/{contact_id}")
def delete_contact(contact_id: int, db: Session = Depends(get_db), _=Depends(_require_management)):
    r = db.execute(text("DELETE FROM oem_client_contacts WHERE id = :id RETURNING id"), {"id": contact_id}).fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Contact not found")
    db.commit()
    return {"deleted": contact_id}


# ── Users list (for responsible person picker) ─────────────────────────────────

@router.get("/users-list")
def list_users(db: Session = Depends(get_db), _=Depends(_require_management)):
    rows = db.execute(text("""
        SELECT id, name, role FROM users
        WHERE is_active = true
        ORDER BY name
    """)).fetchall()
    return [_row_to_dict(r) for r in rows]
