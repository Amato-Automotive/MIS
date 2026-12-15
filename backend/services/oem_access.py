"""
AutoForm MIS — OEM Dashboard: who may see and change which projects.

  manager   superadmin, management, or the 'projects_admin' module with no company
            attached: everything, and the only one who appoints company heads.
  head      has a row in project_company_admins: everything inside those companies
            (projects, clients, people), nothing outside them.
  person    a responsible person linked to the login: only the projects that name
            them in Responsibility, inside the person's own company.
  viewer    the 'projects_viewer' module alone: reads everything, changes nothing.

Head and person add up: the head of YS who is also a person in RP gets all of YS
plus their own RP projects. Anyone who is none of these sees nothing.

Responsibility is free text that often names several people ("Lave/Kartik/Naresh"),
so a person matches when any one of the names is theirs.
"""
import re
from dataclasses import dataclass, field
from typing import Optional

from sqlalchemy import text
from sqlalchemy.orm import Session

from models import User
from services.permissions import user_has_module

MODULE_KEY = "projects"
ADMIN_MODULE = "projects_admin"
VIEWER_MODULE = "projects_viewer"
MANAGER_ROLES = {"superadmin", "management"}

_SEPARATORS = re.compile(r"([/,&])")
_TITLE = re.compile(r"^(mr|mrs|ms|dr)\.?\s+")


def name_key(name: Optional[str]) -> str:
    """'  Mr. Aman  Singh ' -> 'aman singh'."""
    return _TITLE.sub("", " ".join((name or "").lower().split()))


def names_in(owner: Optional[str]) -> set:
    """The people named in a Responsibility cell, as comparable keys."""
    return {k for k in (name_key(p) for p in _SEPARATORS.split(owner or "")[::2]) if k}


def rename_in(owner: str, old: str, new: str) -> str:
    """Replace one person's name inside a Responsibility cell, leaving the rest as typed."""
    parts = _SEPARATORS.split(owner)
    for i in range(0, len(parts), 2):
        if name_key(parts[i]) == name_key(old):
            lead = parts[i][:len(parts[i]) - len(parts[i].lstrip())]
            trail = parts[i][len(parts[i].rstrip()):]
            parts[i] = f"{lead}{new}{trail}"
    return "".join(parts)


@dataclass(frozen=True)
class Person:
    id: str
    name: str
    company_id: Optional[str]
    clients: frozenset            # ticked for them: where they may add projects

    def is_on(self, client: str, owner: Optional[str], company_of: dict) -> bool:
        """Does this project name this person? Names only count inside their company,
        because the same first name turns up in more than one."""
        if name_key(self.name) not in names_in(owner):
            return False
        if self.company_id:
            return company_of.get(client) == self.company_id
        return client in self.clients      # listed before people had companies


@dataclass(frozen=True)
class Access:
    manager: bool = False
    viewer: bool = False
    companies: frozenset = frozenset()               # ids of the companies this login heads
    people: tuple = ()
    company_of: dict = field(default_factory=dict)   # client name -> company id
    own_clients: frozenset = frozenset()             # clients of the projects that name them

    @property
    def sees_all(self) -> bool:
        return self.manager or self.viewer

    @property
    def can_manage(self) -> bool:
        return self.manager or bool(self.companies)

    def runs(self, client: str) -> bool:
        """Full control of this client's projects, including deleting them."""
        return self.manager or self.company_of.get(client) in self.companies

    def can_edit(self, client: str, owner: Optional[str]) -> bool:
        return self.runs(client) or any(p.is_on(client, owner, self.company_of) for p in self.people)

    def can_see(self, client: str, owner: Optional[str]) -> bool:
        return self.viewer or self.can_edit(client, owner)

    def person_for(self, client: str) -> Optional[Person]:
        """The person this login is when saving a project for this client, if allowed."""
        for p in self.people:
            in_company = self.company_of.get(client) == p.company_id if p.company_id else client in p.clients
            if in_company and (client in p.clients or client in self.own_clients):
                return p
        return None

    def clients(self) -> set:
        """Clients this login can open or add projects for."""
        return {c for c in self.company_of if self.sees_all or self.runs(c) or self.person_for(c)}


def load_access(db: Session, user: User) -> Access:
    company_of = {r[0]: (str(r[1]) if r[1] else None) for r in
                  db.execute(text("SELECT name, company_id FROM project_clients")).all()}
    if user.role == "superadmin":
        return Access(manager=True, company_of=company_of)

    uid = {"u": str(user.id)}
    companies = frozenset(str(c) for c in db.execute(text(
        "SELECT company_id FROM project_company_admins WHERE user_id = :u"), uid).scalars())
    # A management login sees every company until it is put on one company's
    # management; from then on it sees that company only, like anyone else there.
    if not companies and (user.role in MANAGER_ROLES or user_has_module(db, user, ADMIN_MODULE)):
        return Access(manager=True, company_of=company_of)

    people = tuple(
        Person(str(r["id"]), r["name"], str(r["company_id"]) if r["company_id"] else None, frozenset(r["clients"]))
        for r in db.execute(text("""
            SELECT o.id, o.name, o.company_id,
                   COALESCE((SELECT array_agg(c.name::text) FROM project_owner_clients oc
                             JOIN project_clients c ON c.id = oc.client_id WHERE oc.owner_id = o.id), '{}') AS clients
            FROM project_owners o WHERE o.user_id = :u ORDER BY o.created_at
        """), uid).mappings())
    own: frozenset = frozenset()
    if people:
        own = frozenset(r[0] for r in db.execute(text(
            "SELECT DISTINCT client, owner FROM project_items WHERE deleted_at IS NULL")).all()
            if any(p.is_on(r[0], r[1], company_of) for p in people))
    viewer = (not companies and user_has_module(db, user, VIEWER_MODULE)
              and not user_has_module(db, user, MODULE_KEY))
    return Access(viewer=viewer, companies=companies, people=people, company_of=company_of, own_clients=own)
