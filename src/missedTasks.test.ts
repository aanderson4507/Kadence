import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findMissedTasks,
  missedPromptAllowed,
  planMissedTasks,
  tasksToOffer,
  type MissedCandidate,
  type MissedPreferences,
} from "./missedTasks.ts";
import type { Priority } from "./taskPriority.ts";

// Missed tasks: what Kadence handles on its own and what it offers in the banner (issue #3).

const TODAY = "2026-11-16";
const task = (id: string, priority: Priority = "Medium", fields: Partial<MissedCandidate> = {}): MissedCandidate => ({
  id,
  priority,
  completed: false,
  inBacklog: false,
  dueDate: "2026-11-13",
  ...fields,
});
const prefs = (fields: Partial<MissedPreferences> = {}): MissedPreferences => ({
  unfinishedBehavior: "ASK",
  unfinishedReviewTime: "START_OF_NEXT_DAY",
  autoReschedule: false,
  rescheduleHighOnly: false,
  ...fields,
});

describe("findMissedTasks", () => {
  it("finds unfinished tasks whose date has passed, outside the backlog", () => {
    const tasks = [
      task("missed"),
      task("today", "Medium", { dueDate: TODAY }),
      task("done", "Medium", { completed: true }),
      task("backlog", "Medium", { inBacklog: true }),
      task("undated", "Medium", { dueDate: undefined }),
    ];
    assert.deepEqual(findMissedTasks(tasks, TODAY).map((item) => item.id), ["missed"]);
  });
});

describe("planMissedTasks", () => {
  it("offers every missed task in the banner when set to ask", () => {
    assert.deepEqual(planMissedTasks([task("a"), task("b")], prefs()), { automatic: [], prompt: ["a", "b"] });
  });

  it("reschedules everything automatically when automatic rescheduling is on", () => {
    assert.deepEqual(planMissedTasks([task("a"), task("b", "Low")], prefs({ autoReschedule: true })), {
      automatic: [{ action: "RESCHEDULE", taskIds: ["a", "b"] }],
      prompt: [],
    });
  });

  it("offers the tasks high-priority-only rescheduling skips instead of leaving them stuck", () => {
    const missed = [task("urgent", "Very High"), task("essay", "High"), task("laundry", "Low")];
    assert.deepEqual(planMissedTasks(missed, prefs({ autoReschedule: true, rescheduleHighOnly: true })), {
      automatic: [{ action: "RESCHEDULE", taskIds: ["urgent", "essay"] }],
      prompt: ["laundry"],
    });
  });

  it("sends skipped tasks where 'Unfinished task behavior' says when that isn't 'Ask me'", () => {
    const missed = [task("essay", "High"), task("laundry", "Low")];
    const onlyHigh = { autoReschedule: true, rescheduleHighOnly: true };
    assert.deepEqual(planMissedTasks(missed, prefs({ ...onlyHigh, unfinishedBehavior: "MOVE_TO_NEXT_DAY" })).automatic, [
      { action: "RESCHEDULE", taskIds: ["essay"] },
      { action: "MOVE_TO_TODAY", taskIds: ["laundry"] },
    ]);
    assert.deepEqual(planMissedTasks(missed, prefs({ ...onlyHigh, unfinishedBehavior: "MOVE_TO_BACKLOG" })).automatic, [
      { action: "RESCHEDULE", taskIds: ["essay"] },
      { action: "BACKLOG", taskIds: ["laundry"] },
    ]);
    // "Keep on the original date" leaves them where they are, as chosen.
    assert.deepEqual(planMissedTasks(missed, prefs({ ...onlyHigh, unfinishedBehavior: "KEEP_ORIGINAL_DATE" })), {
      automatic: [{ action: "RESCHEDULE", taskIds: ["essay"] }],
      prompt: [],
    });
  });

  it("follows 'Unfinished task behavior' when automatic rescheduling is off", () => {
    assert.deepEqual(planMissedTasks([task("a")], prefs({ unfinishedBehavior: "MOVE_TO_NEXT_DAY" })).automatic, [
      { action: "MOVE_TO_TODAY", taskIds: ["a"] },
    ]);
    assert.deepEqual(planMissedTasks([task("a")], prefs({ unfinishedBehavior: "MOVE_TO_BACKLOG" })).automatic, [
      { action: "BACKLOG", taskIds: ["a"] },
    ]);
  });

  it("does nothing when nothing was missed", () => {
    assert.deepEqual(planMissedTasks([], prefs({ autoReschedule: true })), { automatic: [], prompt: [] });
  });
});

describe("missedPromptAllowed", () => {
  it("follows the review time setting", () => {
    assert.equal(missedPromptAllowed(prefs({ unfinishedReviewTime: "NEVER" }), 20), false);
    assert.equal(missedPromptAllowed(prefs({ unfinishedReviewTime: "END_OF_DAY" }), 16), false);
    assert.equal(missedPromptAllowed(prefs({ unfinishedReviewTime: "END_OF_DAY" }), 17), true);
    assert.equal(missedPromptAllowed(prefs({ unfinishedReviewTime: "START_OF_NEXT_DAY" }), 8), true);
  });
});

describe("tasksToOffer", () => {
  it("hides tasks the student dismissed", () => {
    const missed = [task("a"), task("b")];
    const plan = planMissedTasks(missed, prefs());
    assert.deepEqual(tasksToOffer(missed, plan, new Set(["a", "b"])), []);
  });

  it("brings the banner back for a task missed after the last 'Not now' (Kadence open past midnight)", () => {
    // Sunday night the student dismissed "a". After midnight, Monday's hourly check finds "b".
    const dismissed = new Set(["a"]);
    const mondayMissed = [task("a"), task("b", "Medium", { dueDate: "2026-11-15" })];
    const plan = planMissedTasks(findMissedTasks(mondayMissed, TODAY), prefs());
    assert.deepEqual(tasksToOffer(mondayMissed, plan, dismissed).map((item) => item.id), ["b"]);
  });

  it("only offers what the plan leaves for the banner", () => {
    const missed = [task("essay", "High"), task("laundry", "Low")];
    const plan = planMissedTasks(missed, prefs({ autoReschedule: true, rescheduleHighOnly: true }));
    assert.deepEqual(tasksToOffer(missed, plan, new Set()).map((item) => item.id), ["laundry"]);
  });
});
