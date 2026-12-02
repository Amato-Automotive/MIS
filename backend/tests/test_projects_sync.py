"""
Projects — the parser for the client tracker workbook.

The hazards are quiet ones: a renamed header blanks a column on every row, a
typed word in a date cell turns into a made-up date, a rebuilt tab vanishes
from the dashboard, and a failed read must never replace the stored data with
nothing.
"""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services.projects_sync import parse_projects_grids  # noqa: E402

HEADERS = ["Project/Model", "On going activity", "Type", "Current Status", "Timeline",
           "Responsibility", "Remarks", "Project Closure Deadline", "Final Project status"]


def tab(*rows, headers=HEADERS):
    """A tab as the Sheets API returns it: column A is empty, data starts in B."""
    return [[""] + headers, *[[""] + r for r in rows]]


def parse(grids):
    return parse_projects_grids(grids)


def test_reads_a_row_and_takes_the_client_from_the_tab_name():
    recs, errs = parse({"M&M": tab(["XUV700", "Pattern approval", "Trial", "In Progress",
                                    46361, "Rahul", "Waiting on fabric", 46423, "In Progress"])})
    assert errs == []
    r = recs[0]
    assert r["client"] == "M&M" and r["project"] == "XUV700" and r["owner"] == "Rahul"
    assert r["timeline"] == date(2026, 12, 5)            # Sheets serial 46361
    assert r["closure_deadline"] == date(2027, 2, 5)
    assert r["status"] == "In Progress" and r["sheet_row"] == 2


def test_master_summary_is_ignored():
    recs, _ = parse({"MASTER SUMMARY": tab(["X", "", "", "", "", "", "", "", ""]),
                     "LEAR": tab(["Headrest", "", "", "Not Started", "", "", "", "", ""])})
    assert [r["client"] for r in recs] == ["LEAR"]


def test_columns_are_found_by_name_so_reordering_is_fine():
    h = ["Responsibility", "Project/Model", "Current Status"]
    recs, errs = parse({"MOBIS": tab(["Amit", "Creta", "Delayed"], headers=h)})
    assert recs[0]["project"] == "Creta" and recs[0]["owner"] == "Amit" and recs[0]["status"] == "Delayed"
    assert any("no column for" in e for e in errs)       # the missing ones are reported


def test_a_retyped_header_is_reported_not_silently_blank():
    h = [x if x != "Timeline" else "Next date" for x in HEADERS]
    recs, errs = parse({"ADIENT": tab(["Frame", "", "", "In Progress", 46357, "", "", "", ""], headers=h)})
    assert recs[0]["timeline"] is None
    assert any("timeline" in e for e in errs)


def test_text_in_a_date_cell_is_left_blank_and_reported():
    recs, errs = parse({"LEAR": tab(["Bench", "", "", "In Progress", "soon", "", "", "", ""])})
    assert recs[0]["timeline"] is None
    assert any("'soon' is not a date" in e and "LEAR row 2" in e for e in errs)


def test_typed_date_strings_are_read_day_first():
    recs, _ = parse({"LEAR": tab(["Bench", "", "", "", "05-12-2026", "", "", "10/02/2027", ""])})
    assert recs[0]["timeline"] == date(2026, 12, 5) and recs[0]["closure_deadline"] == date(2027, 2, 10)


def test_status_is_matched_ignoring_case_and_unknown_words_are_kept_and_warned():
    recs, errs = parse({"MAYUR": tab(["A", "", "", "in progress", "", "", "", "", ""],
                                     ["B", "", "", "Blocked", "", "", "", "", ""])})
    assert recs[0]["status"] == "In Progress"
    assert recs[1]["status"] == "Blocked"
    assert sum("'Blocked' is not one of" in e for e in errs) == 1


def test_blank_rows_are_skipped_but_a_row_with_details_and_no_project_is_reported():
    recs, errs = parse({"STELLANTIS": tab(["", "", "", "", "", "", "", "", ""],
                                          ["", "Orphan activity", "", "In Progress", "", "", "", "", ""],
                                          ["Jeep", "", "", "", "", "", "", "", ""])})
    assert [r["project"] for r in recs] == ["Jeep"]
    assert any("STELLANTIS row 3" in e and "no Project/Model" in e for e in errs)


def test_a_tab_with_no_header_is_reported_by_name():
    recs, errs = parse({"TM SEATING": [["nothing useful"]], "LEAR": tab(["Bench", "", "", "", "", "", "", "", ""])})
    assert [r["client"] for r in recs] == ["LEAR"]
    assert any("TM SEATING" in e and "skipped" in e for e in errs)


def test_nothing_found_yields_an_error_so_the_sync_can_fail_instead_of_wiping():
    recs, errs = parse({"MASTER SUMMARY": tab(["X", "", "", "", "", "", "", "", ""]), "M&M": tab()})
    assert recs == [] and errs


def test_a_project_can_have_several_activity_rows():
    recs, _ = parse({"M&M": tab(["Thar", "Trial lot", "", "", "", "", "", "", ""],
                                ["Thar", "Cost review", "", "", "", "", "", "", ""])})
    assert [(r["project"], r["activity"], r["sheet_row"]) for r in recs] == [("Thar", "Trial lot", 2), ("Thar", "Cost review", 3)]
