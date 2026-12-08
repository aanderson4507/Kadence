import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { planGoalCompletion, type CompletionGoal } from "./goalCompletion.ts";

// Goals complete when their last step is done and reopen when a step is undone (issue #7).

type Status = CompletionGoal["status"];
const done = { completedAt: new Date("2026-11-10T00:00:00.000Z") };
const open = { completedAt: null };

function goal(
  id: string,
  parentGoalId: string | null,
  fields: { status?: Status; milestones?: CompletionGoal["milestones"]; tasks?: CompletionGoal["tasks"] } = {},
): CompletionGoal {
  return { id, parentGoalId, status: fields.status ?? "ACTIVE", milestones: fields.milestones ?? [], tasks: fields.tasks ?? [] };
}

// Internship hunt (big) → Résumé, Applications (medium) → Cover letters (small).
function internshipTree(overrides: Record<string, Partial<Parameters<typeof goal>[2]>> = {}) {
  return [
    goal("internship", null, overrides.internship),
    goal("resume", "internship", { milestones: [done, done], ...overrides.resume }),
    goal("applications", "internship", { milestones: [done], ...overrides.applications }),
    goal("letters", "applications", { milestones: [done, open], tasks: [{ completed: true }], ...overrides.letters }),
  ];
}

describe("planGoalCompletion: completing", () => {
  it("completes a goal once its last step is done", () => {
    const goals = internshipTree({ letters: { milestones: [done, done] }, applications: { milestones: [open] } });
    assert.deepEqual(planGoalCompletion(goals, "letters", "complete"), ["letters"]);
  });

  it("carries completion up the tree when every step above is done too", () => {
    const goals = internshipTree({ letters: { milestones: [done, done] }, resume: { status: "COMPLETED" } });
    assert.deepEqual(planGoalCompletion(goals, "letters", "complete"), ["letters", "applications", "internship"]);
  });

  it("stops at the first goal with unfinished steps", () => {
    const goals = internshipTree({ letters: { milestones: [done, done] } });
    // Applications completes; the internship hunt still waits on the résumé goal.
    assert.deepEqual(planGoalCompletion(goals, "letters", "complete"), ["letters", "applications"]);
  });

  it("leaves a goal with unfinished steps alone", () => {
    assert.deepEqual(planGoalCompletion(internshipTree(), "letters", "complete"), []);
  });

  it("counts linked tasks as steps", () => {
    const goals = [goal("g", null, { milestones: [done], tasks: [{ completed: true }, { completed: false }] })];
    assert.deepEqual(planGoalCompletion(goals, "g", "complete"), []);
    goals[0].tasks[1].completed = true;
    assert.deepEqual(planGoalCompletion(goals, "g", "complete"), ["g"]);
  });

  it("never completes a goal that has no steps", () => {
    assert.deepEqual(planGoalCompletion([goal("empty", null)], "empty", "complete"), []);
  });

  it("ignores archived child goals", () => {
    const goals = [
      goal("parent", null, { milestones: [done] }),
      goal("dropped", "parent", { status: "ARCHIVED" }),
    ];
    assert.deepEqual(planGoalCompletion(goals, "parent", "complete"), ["parent"]);
  });

  it("checks the parent when started from a goal the student completed by hand", () => {
    const goals = [goal("parent", null), goal("child", "parent", { status: "COMPLETED", milestones: [open] })];
    assert.deepEqual(planGoalCompletion(goals, "parent", "complete"), ["parent"]);
  });
});

describe("planGoalCompletion: reopening", () => {
  it("reopens a completed goal and every completed goal above it", () => {
    const goals = internshipTree({
      internship: { status: "COMPLETED" },
      applications: { status: "COMPLETED" },
      letters: { status: "COMPLETED" },
    });
    assert.deepEqual(planGoalCompletion(goals, "letters", "reopen"), ["letters", "applications", "internship"]);
  });

  it("stops at the first goal that was still open", () => {
    const goals = internshipTree({ internship: { status: "COMPLETED" } });
    // Letters was already in progress, so nothing above it depended on it being done.
    assert.deepEqual(planGoalCompletion(goals, "letters", "reopen"), []);
  });

  it("doesn't touch archived goals", () => {
    const goals = [goal("archived", null, { status: "ARCHIVED" })];
    assert.deepEqual(planGoalCompletion(goals, "archived", "reopen"), []);
  });
});

describe("planGoalCompletion: safety", () => {
  it("does nothing for a missing start goal", () => {
    assert.deepEqual(planGoalCompletion(internshipTree(), null, "complete"), []);
    assert.deepEqual(planGoalCompletion(internshipTree(), "nope", "complete"), []);
  });

  it("stops on a parent loop instead of running forever", () => {
    const goals = [goal("a", "b", { status: "COMPLETED" }), goal("b", "a", { status: "COMPLETED" })];
    assert.deepEqual(planGoalCompletion(goals, "a", "reopen"), ["a", "b"]);
  });
});
