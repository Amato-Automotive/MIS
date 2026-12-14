import { describe, it, expect } from "vitest";
import { judge, countBy, judgeAll, readDay, namesIn, namesNotListed, type ProjectRow } from "./model";
import { fmtDay } from "../export/shared";

const today = new Date(2026, 10, 26); // 26 Nov 2026
const base: ProjectRow = { client: "M&M", project: "X", activity: null, type: null, status: "In Progress",
  timeline: null, owner: null, remarks: null, closure: null, final: null };
const j = (p: Partial<ProjectRow>) => judge({ ...base, ...p }, today);

describe("project health", () => {
  it("overdue next step: 1–14 days amber, 15+ red", () => {
    expect(j({ timeline: "2026-11-20", closure: "2027-06-01" }).health).toBe("at_risk");
    expect(j({ timeline: "2026-11-11", closure: "2027-06-01" }).health).toBe("critical");
  });
  it("due within 7 days is yellow, further out is green", () => {
    expect(j({ timeline: "2026-12-03", closure: "2027-06-01" }).health).toBe("watch");
    expect(j({ timeline: "2026-12-04", closure: "2027-06-01" }).health).toBe("on_track");
  });
  it("a closure deadline in the past is red", () => {
    expect(j({ timeline: "2027-01-01", closure: "2026-11-25" }).health).toBe("critical");
  });
  it("takes the worst clock and keeps every reason", () => {
    const r = j({ timeline: "2026-12-01", closure: "2026-11-01" });
    expect(r.health).toBe("critical");
    expect(r.reasons).toHaveLength(2);
  });
  it("no dates is unknown, not green", () => {
    expect(j({}).health).toBe("unknown");
  });
  it("On Hold is parked, Completed is done and not counted open", () => {
    expect(j({ status: "On Hold", timeline: "2026-01-01" }).health).toBe("parked");
    const done = j({ status: "Completed", timeline: "2026-01-01" });
    expect(done.done).toBe(true);
    expect(countBy([done]).critical).toBe(0);
  });
  it("a typed Delayed is honoured even when dates look fine", () => {
    expect(j({ status: "Delayed", timeline: "2027-03-01", closure: "2027-06-01" }).health).toBe("at_risk");
  });
  it("counts open projects by level", () => {
    const rows = judgeAll([{ ...base, timeline: "2026-11-01", closure: "2027-06-01" }, { ...base, status: "On Hold" }], today);
    const c = countBy(rows);
    expect(c.critical).toBe(1); expect(c.parked).toBe(1);
  });
});

import { portfolio, dueByWeek, takeaways } from "./model";
describe("portfolio figures", () => {
  const rows = judgeAll([
    { ...base, project: "A", timeline: "2026-11-10", closure: "2027-06-01" },        // red
    { ...base, project: "B", timeline: "2026-12-01", closure: "2027-06-01" },        // watch
    { ...base, project: "C", status: "Completed" },                                  // done
    { ...base, project: "D", timeline: "2027-01-20", closure: "2027-06-01" },        // later bucket
  ], today);
  it("totals and completion", () => {
    const p = portfolio(rows);
    expect(p.total).toBe(4); expect(p.open).toBe(3); expect(p.done).toBe(1); expect(p.donePct).toBe(25);
    expect(p.needAction).toBe(1); expect(p.dueSoon).toBe(1); expect(p.overdue).toBe(1);
  });
  it("buckets next steps by week; completed ones are left out", () => {
    const { buckets, later } = dueByWeek(rows, today, 8);
    expect(buckets[0].count).toBe(1);                 // overdue
    expect(buckets[1].count).toBe(1);                 // 1 Dec = 5 days out = this week
    expect(buckets.reduce((s, b) => s + b.count, 0) + later).toBe(3);
  });
  it("leaves free-text timelines out of the week buckets", () => {
    const { buckets, later } = dueByWeek(judgeAll([{ ...base, timeline: "TBC" }, { ...base, timeline: "Awaited from client" }], today), today, 8);
    expect(buckets.reduce((s, b) => s + b.count, 0) + later).toBe(0);
  });
  it("writes the worst project first", () => {
    expect(takeaways(rows)[0]).toMatch(/A needs attention first/);
  });
});

describe("names in Responsibility", () => {
  it("splits shared projects", () => {
    expect(namesIn("Kartik/ Vin Enterprise/ Naresh")).toEqual(["Kartik", "Vin Enterprise", "Naresh"]);
    expect(namesIn(null)).toEqual([]);
  });
  it("lists who still has to be added, most projects first", () => {
    const rows = ["Lave/Kartik", "kartik/Naresh", "Mr. Aman Singh", null].map((owner) => ({ ...base, owner }));
    expect(namesNotListed(rows, ["Aman Singh", "lave"])).toEqual(
      [{ name: "Kartik", projects: 2 }, { name: "Naresh", projects: 1 }]);
  });
});

describe("dates typed as text", () => {
  const read = (v: string, near = today) => {
    const d = readDay(v, near);
    return d && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  it.each([
    ["Nov Third Week", "2026-11-21"], ["Dec 3rd Week", "2026-12-21"], ["Nov'26 last week", "2026-11-30"],
    ["Nov End", "2026-11-30"], ["Jan First week", "2027-01-07"], ["FEB SECOND WEEK", "2027-02-14"],
    ["Jan'26", "2026-01-31"], ["Dec'26", "2026-12-31"], ["17-12-2026", "2026-12-17"], ["17th Dec 2026", "2026-12-17"],
    ["2027-01-01", "2027-01-01"], ["Jan-27", "2027-01-31"], ["Third week of Nov", "2026-11-21"],
  ])("%s", (typed, day) => { expect(read(typed)).toBe(day); });
  it.each(["TBC", "", "Supply to be initiated.", "Samples submitted for review.", "Maybe next week", "31 Feb 2026", "Dec 17"])(
    "%s is no date", (typed) => { expect(read(typed)).toBeNull(); });
  it("takes the missing year from when the row was saved, so it does not roll on", () => {
    const row = { ...base, timeline: "Dec End", updated_at: "2026-12-07T12:00:00+00:00" };
    expect(judge(row, new Date(2027, 8, 1)).health).toBe("critical");
  });
  it("TBC is unknown, not green; an overdue typed week is not green", () => {
    expect(j({ timeline: "TBC", closure: "TBC" }).health).toBe("unknown");
    expect(j({ timeline: "Nov Third Week" }).health).toBe("at_risk");
  });
  it("shows typed text as typed, never Invalid Date", () => {
    expect(fmtDay("TBC")).toBe("TBC");
    expect(fmtDay("2026-12-17")).toMatch(/17/);
  });
});
