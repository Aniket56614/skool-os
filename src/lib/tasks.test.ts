import { describe, expect, it } from "vitest";
import { needsViewer, taskBucket, taskDueLabel, taskStatusLabel, taskSteps, waitingOn } from "./tasks";

const nobody = { isAssignee: false, isCreator: false, canManage: false, hasAssignee: true };

describe("task workflow", () => {
  it("knows whose move it is", () => {
    expect(waitingOn("GENERAL", "IN_PROGRESS")).toBe("assignee");
    expect(waitingOn("GENERAL", "SUBMITTED")).toBe("reviewer");
    expect(waitingOn("APPROVAL", "PENDING")).toBe("assignee");
    expect(waitingOn("GENERAL", "DONE")).toBeNull();
  });

  it("only flags tasks that are genuinely waiting on the viewer", () => {
    expect(needsViewer("GENERAL", "PENDING", { ...nobody, isAssignee: true })).toBe(true);
    expect(needsViewer("GENERAL", "SUBMITTED", { ...nobody, isAssignee: true })).toBe(false);
    expect(needsViewer("GENERAL", "SUBMITTED", { ...nobody, isCreator: true })).toBe(true);
    // A manager isn't "needed" on someone else's assigned task…
    expect(needsViewer("APPROVAL", "PENDING", { ...nobody, canManage: true })).toBe(false);
    // …but is when nobody was assigned.
    expect(needsViewer("APPROVAL", "PENDING", { ...nobody, canManage: true, hasAssignee: false })).toBe(true);
    expect(needsViewer("APPROVAL", "APPROVED", { ...nobody, isAssignee: true })).toBe(false);
  });

  it("lays out the steps", () => {
    expect(taskSteps("GENERAL", "SUBMITTED").map((s) => s.state)).toEqual(["done", "done", "current", "upcoming", "upcoming"]);
    expect(taskSteps("GENERAL", "DONE").every((s) => s.state === "done")).toBe(true);
    expect(taskSteps("APPROVAL", "REJECTED")[1]).toEqual({ label: "Rejected", state: "rejected" });
    expect(taskStatusLabel("APPROVAL", "PENDING")).toBe("Awaiting decision");
    expect(taskStatusLabel("GENERAL", "PENDING")).toBe("Assigned");
  });

  it("buckets by due date", () => {
    expect(taskBucket(true, -2)).toBe("Overdue");
    expect(taskBucket(true, 0)).toBe("Due today");
    expect(taskBucket(true, 7)).toBe("This week");
    expect(taskBucket(true, 8)).toBe("Later");
    expect(taskBucket(true, null)).toBe("No due date");
    expect(taskBucket(false, -5)).toBe("Closed");
    expect(taskDueLabel(-1)).toBe("1 day overdue");
    expect(taskDueLabel(3)).toBe("Due in 3 days");
  });
});
