import { describe, it, expect } from "vitest";
import { judge, countBy, judgeAll, type ProjectRow } from "./model";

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
  it("writes the worst project first", () => {
    expect(takeaways(rows)[0]).toMatch(/A needs attention first/);
  });
});
