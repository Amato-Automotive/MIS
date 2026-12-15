"""
Who sees and changes what in the OEM Dashboard (services/oem_access.py and every
endpoint in routers/projects.py that depends on it).

The name rules run anywhere. The rest needs a SCRATCH Postgres with the migrations
up to phase 41 applied, because it EMPTIES the project tables:

    OEM_TEST_DSN="postgresql+psycopg://mis_user@localhost:55439/t4" pytest tests/test_oem_access.py
"""
import os
import sys
import uuid

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi import HTTPException  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from models import User, UserModuleAccess  # noqa: E402
from routers import projects as api  # noqa: E402
from services.oem_access import names_in, rename_in  # noqa: E402

DSN = os.getenv("OEM_TEST_DSN")
needs_db = pytest.mark.skipif(not DSN, reason="OEM_TEST_DSN not set (scratch DB only)")


# ── names ─────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("cell, names", [
    ("Lave/Kartik/Naresh", {"lave", "kartik", "naresh"}),
    ("Kartik / Raghav Mittal", {"kartik", "raghav mittal"}),
    ("Kartik/ Vin Enterprise/ Naresh", {"kartik", "vin enterprise", "naresh"}),
    ("Mr. Aman  Singh", {"aman singh"}),
    (None, set()), ("", set()), (" / ", set()),
])
def test_names_in(cell, names):
    assert names_in(cell) == names


def test_a_name_is_matched_whole():
    assert "kartik" not in names_in("Kartikeya/Ankit")


def test_rename_keeps_everyone_else_as_typed():
    assert rename_in("Lave/Kartik / Naresh", "kartik", "Kartik Sharma") == "Lave/Kartik Sharma / Naresh"
    assert rename_in("Kartikeya/Lave", "Kartik", "X") == "Kartikeya/Lave"


# ── the endpoints ─────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    assert ":5433" not in DSN and "autoform_mis" not in DSN, "never run this against the live database"
    session = sessionmaker(bind=create_engine(DSN))()
    session.execute(text("TRUNCATE project_items, project_owner_clients, project_owners, project_clients, "
                         "project_company_admins CASCADE"))
    session.execute(text("DELETE FROM users"))
    session.commit()
    yield session
    session.rollback()
    session.close()


class World:
    """Super admin, Lave heading RP, Ankit heading SRN, and a few projects."""

    def __init__(self, db):
        self.db = db
        self.co = {r[0]: str(r[1]) for r in db.execute(text("SELECT name, id FROM project_companies"))}
        self.boss = self.user("Boss", role="superadmin")
        self.lave, self.ankit = self.user("Lave"), self.user("Ankit")
        for co, head in (("RP", self.lave), ("SRN", self.ankit)):
            api.add_company_admin(self.co[co], api.CompanyAdminIn(user_id=str(head.id)), db, self.boss)
        self.client = {}
        for name, co in (("M&M", "RP"), ("MOBIS", "RP"), ("TATA", "SRN")):
            self.client[name] = api.create_client(api.ClientIn(name=name, company_id=self.co[co]), db, self.boss)["id"]
        self.item = {}
        for client, project, owner in (("M&M", "Z115", "Lave/Ayush"), ("M&M", "W610", "Lave/Parth"),
                                       ("MOBIS", "HE1", "Karan"), ("TATA", "Sierra", "Ayush")):
            self.item[project] = self.add(self.boss, client, project, owner)["id"]

    def user(self, name, role="staff", modules=()):
        u = User(id=uuid.uuid4(), name=name, email=f"{name.lower()}@x.in", password_hash="x", role=role, is_active=True)
        self.db.add(u)
        self.db.flush()
        for m in modules:
            self.db.add(UserModuleAccess(id=uuid.uuid4(), user_id=u.id, module=m))
        self.db.commit()
        return u

    def add(self, who, client, project, owner=None):
        return api.create_item(api.ProjectIn(client=client, project=project, owner=owner), self.db, who)

    def sees(self, who):
        return {r["project"] for r in api.items(self.db, who)["rows"]}

    def person(self, by, name, email=None, **kw):
        """Add a responsible person and give them a login; returns (person id, user)."""
        pid = api.create_owner(api.OwnerIn(name=name, **kw), self.db, by)["id"]
        got = api.create_login(pid, api.LoginIn(email=email or f"{name.lower()}@x.in"), self.db, by)
        return pid, self.db.get(User, uuid.UUID(got["user_id"]))


@pytest.fixture
def w(db):
    return World(db)


def refused(status, fn, *args):
    """The call is refused; like get_db closing the session, nothing it did survives."""
    with pytest.raises(HTTPException) as e:
        fn(*args)
    for a in args:
        if hasattr(a, "rollback"):
            a.rollback()
    assert e.value.status_code == status, e.value.detail
    return e.value.detail


@needs_db
def test_head_sees_their_whole_company_and_nothing_else(w):
    assert w.sees(w.boss) == {"Z115", "W610", "HE1", "Sierra"}
    assert w.sees(w.lave) == {"Z115", "W610", "HE1"}
    assert w.sees(w.ankit) == {"Sierra"}
    assert {c["name"] for c in api.list_clients(w.db, w.lave)} == {"M&M", "MOBIS"}
    assert [c["name"] for c in api.list_companies(w.db, w.lave)] == ["RP"]


@needs_db
def test_head_adds_a_person_who_sees_only_their_own_projects(w):
    _, ayush = w.person(w.lave, "Ayush")
    # His SRN namesake's project stays hidden, and so do other people's M&M projects
    assert w.sees(ayush) == {"Z115"}
    assert [(c["name"], c["projects"]) for c in api.list_clients(w.db, ayush)] == [("M&M", 1)]
    assert api.list_owners(w.db, ayush) == [] and api.list_users(w.db, ayush) == []
    scope = api.items(w.db, ayush)["scope"]
    assert not scope["can_manage"] and scope["person"] == "Ayush"


@needs_db
def test_person_works_on_their_projects_but_cannot_delete(w):
    _, ayush = w.person(w.lave, "Ayush")
    edit = lambda **kw: api.ProjectIn(**{"client": "M&M", "project": "Z115", "owner": "Lave/Ayush", **kw})  # noqa: E731
    assert api.update_item(w.item["Z115"], edit(status="Sample sent"), w.db, ayush)["status"] == "Sample sent"
    refused(403, api.update_item, w.item["W610"], edit(project="W610"), w.db, ayush)
    refused(403, api.update_item, w.item["Sierra"], edit(), w.db, ayush)
    assert "Keep your name" in refused(422, api.update_item, w.item["Z115"], edit(owner="Parth"), w.db, ayush)
    refused(403, api.update_item, w.item["Z115"], edit(client="TATA"), w.db, ayush)
    refused(403, api.delete_item, w.item["Z115"], w.db, ayush)
    assert api.delete_item(w.item["Z115"], w.db, w.lave) == {"deleted": True}


@needs_db
def test_person_adds_projects_under_their_own_name(w):
    pid, ayush = w.person(w.lave, "Ayush")
    assert w.add(ayush, "M&M", "New")["owner"] == "Ayush"
    assert w.add(ayush, "M&M", "Shared", "Parth")["owner"] == "Parth/Ayush"
    refused(403, w.add, ayush, "MOBIS", "Nope")
    api.update_owner(pid, api.OwnerIn(name="Ayush", client_ids=[w.client["MOBIS"]]), w.db, w.lave)
    w.add(ayush, "MOBIS", "Now fine")
    assert w.sees(ayush) == {"Z115", "New", "Shared", "Now fine"}


@needs_db
def test_head_cannot_touch_another_company(w):
    pid, _ = w.person(w.ankit, "Prince")
    tata, srn = w.client["TATA"], w.co["SRN"]
    refused(403, w.add, w.lave, "TATA", "X")
    refused(403, api.delete_item, w.item["Sierra"], w.db, w.lave)
    refused(404, api.update_client, tata, api.ClientIn(name="Mine"), w.db, w.lave)
    refused(404, api.delete_client, tata, w.db, w.lave)
    refused(403, api.create_client, api.ClientIn(name="New", company_id=srn), w.db, w.lave)
    refused(403, api.update_client, w.client["M&M"], api.ClientIn(name="M&M", company_id=srn), w.db, w.lave)
    assert "outside your company" in refused(400, api.create_client, api.ClientIn(name="tata"), w.db, w.lave)
    refused(404, api.update_owner, pid, api.OwnerIn(name="Prince"), w.db, w.lave)
    refused(404, api.delete_owner, pid, w.db, w.lave)
    refused(404, api.create_login, pid, api.LoginIn(email="a@b.in"), w.db, w.lave)
    refused(403, api.create_owner, api.OwnerIn(name="New", company_id=srn), w.db, w.lave)
    refused(400, api.create_owner, api.OwnerIn(name="New", client_ids=[tata]), w.db, w.lave)
    assert api.list_owners(w.db, w.lave) == []


@needs_db
def test_head_cannot_appoint_heads_or_reach_the_sheet(w):
    for fn, args in ((api.add_company_admin, (w.co["SRN"], api.CompanyAdminIn(user_id=str(w.lave.id)))),
                     (api.remove_company_admin, (w.co["SRN"], str(w.ankit.id))),
                     (api.create_company, (api.CompanyIn(name="ZZ"),)),
                     (api.add_sheet_source, (api.SheetSourceIn(sheet_url_or_id="x"),)),
                     (api.list_sheet_sources, ()), (api.sync, ()), (api.sync_history, ())):
        refused(403, fn, *args, w.db, w.lave)


@needs_db
def test_head_cannot_browse_mis_logins(w):
    w.user("Outsider")
    assert api.list_users(w.db, w.lave) == []
    pid, ayush = w.person(w.lave, "Ayush")
    assert [u["name"] for u in api.list_users(w.db, w.lave)] == ["Ayush"]
    refused(404, api.update_owner, pid, api.OwnerIn(name="Ayush", user_id=str(w.ankit.id)), w.db, w.lave)


@needs_db
def test_what_a_head_adds_goes_to_their_company(w):
    assert api.create_client(api.ClientIn(name="KIA"), w.db, w.lave)["company_id"] == w.co["RP"]
    assert api.create_owner(api.OwnerIn(name="Parth"), w.db, w.lave)["company_id"] == w.co["RP"]
    refused(422, api.create_owner, api.OwnerIn(name="Nobody's"), w.db, w.boss)
    refused(422, api.create_owner, api.OwnerIn(name="Lave/Parth"), w.db, w.lave)


@needs_db
def test_a_head_can_also_be_a_person_elsewhere(w):
    """Ayush heads YS and is responsible for a project in RP."""
    ayush = w.user("Ayush")
    api.add_company_admin(w.co["YS"], api.CompanyAdminIn(user_id=str(ayush.id)), w.db, w.boss)
    api.create_client(api.ClientIn(name="KIA"), w.db, ayush)
    w.add(ayush, "KIA", "Seltos", "Someone")
    pid = api.create_owner(api.OwnerIn(name="Ayush"), w.db, w.lave)["id"]
    got = api.create_login(pid, api.LoginIn(email="AYUSH@x.in"), w.db, w.lave)
    assert got["temp_password"] is None and got["user_id"] == str(ayush.id)      # linked, not a second account
    assert w.sees(ayush) == {"Seltos", "Z115"}
    can_delete = {r["project"]: r["can_delete"] for r in api.items(w.db, ayush)["rows"]}
    assert can_delete == {"Seltos": True, "Z115": False}


@needs_db
def test_the_same_name_in_two_companies_is_two_people(w):
    _, rp = w.person(w.lave, "Ayush", "ayush.rp@x.in")
    _, srn = w.person(w.ankit, "Ayush", "ayush.srn@x.in")
    assert w.sees(rp) == {"Z115"} and w.sees(srn) == {"Sierra"}


@needs_db
def test_losing_the_head_role_never_widens_access(w):
    lead = w.user("Lead", modules=("projects_admin",))
    assert len(w.sees(lead)) == 4                              # OEM admin with no company: everything
    api.add_company_admin(w.co["RP"], api.CompanyAdminIn(user_id=str(lead.id)), w.db, w.boss)
    assert "Sierra" not in w.sees(lead)
    # Someone ticks OEM Admin on the Users page again; being a head still wins
    w.db.add(UserModuleAccess(id=uuid.uuid4(), user_id=lead.id, module="projects_admin"))
    w.db.commit()
    assert "Sierra" not in w.sees(lead)
    api.remove_company_admin(w.co["RP"], str(lead.id), w.db, w.boss)
    assert w.sees(lead) == set()


@needs_db
def test_management_login_put_on_one_company_sees_only_that_company(w):
    md = w.user("Md", role="management", modules=("projects",))
    assert len(w.sees(md)) == 4                                # management on no company: everything
    api.add_company_admin(w.co["RP"], api.CompanyAdminIn(user_id=str(md.id)), w.db, w.boss)
    assert w.sees(md) == {"Z115", "W610", "HE1"}
    assert [c["name"] for c in api.list_companies(w.db, md)] == ["RP"]
    refused(403, api.add_company_admin, w.co["SRN"], api.CompanyAdminIn(user_id=str(md.id)), w.db, md)
    api.remove_company_admin(w.co["RP"], str(md.id), w.db, w.boss)
    assert len(w.sees(md)) == 4                                # back to what the role gives


@needs_db
def test_a_super_admin_cannot_be_put_on_one_company(w):
    refused(400, api.add_company_admin, w.co["RP"], api.CompanyAdminIn(user_id=str(w.boss.id)), w.db, w.boss)


@needs_db
def test_viewer_reads_everything_and_changes_nothing(w):
    viewer = w.user("Reenu", modules=("projects_viewer",))
    assert len(w.sees(viewer)) == 4
    refused(403, w.add, viewer, "M&M", "X")
    refused(403, api.delete_item, w.item["Z115"], w.db, viewer)
    assert "view-only" in refused(400, api.add_company_admin, w.co["RP"],
                                  api.CompanyAdminIn(user_id=str(viewer.id)), w.db, w.boss)


@needs_db
def test_a_login_that_is_nobody_sees_nothing(w):
    assert w.sees(w.user("Stray", modules=("projects",))) == set()
    refused(403, api.items, w.db, w.user("Other"))


@needs_db
def test_renaming_and_removing_a_person(w):
    pid, ayush = w.person(w.lave, "Ayush")
    assert api.update_owner(pid, api.OwnerIn(name="Ayush Verma"), w.db, w.lave)["projects_renamed"] == 1
    owners = {r["project"]: r["owner"] for r in api.items(w.db, w.boss)["rows"]}
    assert owners["Z115"] == "Lave/Ayush Verma" and owners["Sierra"] == "Ayush"
    assert w.sees(ayush) == {"Z115"}
    api.delete_owner(pid, w.db, w.lave)
    assert w.sees(ayush) == set() and "Z115" in w.sees(w.lave)


@needs_db
def test_moving_a_client_moves_its_projects_and_people(w):
    _, ayush = w.person(w.lave, "Ayush", client_ids=[w.client["M&M"]])
    api.update_client(w.client["M&M"], api.ClientIn(name="M&M", company_id=w.co["SRN"]), w.db, w.boss)
    assert w.sees(ayush) == set() and w.sees(w.lave) == {"HE1"}
    assert w.sees(w.ankit) == {"Sierra", "Z115", "W610"}
    assert {c["name"]: c["projects"] for c in api.list_companies(w.db, w.boss)} == {"RP": 1, "SRN": 3, "YS": 0}
