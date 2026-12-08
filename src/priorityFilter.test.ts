import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyPriorityFilter, filterLabel, parseSavedFilter, togglePriority } from "./priorityFilter.ts";
import { PRIORITY_LEVELS, showPriorities, type Priority } from "./taskPriority.ts";

// The planner's priority filter: show only the priority levels the student picks.

const WEEK = new Set(["2026-11-16", "2026-11-17", "2026-11-18"]);
const item = (title: string, priority: Priority, date = "2026-11-16") => ({ title, priority, date });
const plannerWeek = [
  item("Exam review", "Very High"),
  item("Lab report", "High", "2026-11-17"),
  item("Reading", "Medium", "2026-11-18"),
  item("Laundry", "Low"),
  item("Gym", "None", "2026-11-17"),
  item("Next week's essay", "High", "2026-11-24"), // outside the shown week
];
const titles = (items: { title: string }[]) => items.map((entry) => entry.title);

describe("parseSavedFilter", () => {
  it("shows every priority by default", () => {
    assert.deepEqual(parseSavedFilter(null), PRIORITY_LEVELS);
  });

  it("restores the levels this browser saved, in priority order", () => {
    assert.deepEqual(parseSavedFilter(JSON.stringify(["Low", "Very High", "Low"])), ["Very High", "Low"]);
  });

  it("keeps a saved choice of nothing", () => {
    assert.deepEqual(parseSavedFilter("[]"), []);
  });

  it("falls back to everything for anything it can't read", () => {
    for (const saved of ["not json", "{}", '"High"', '["High", "Urgent"]', "null"]) {
      assert.deepEqual(parseSavedFilter(saved), PRIORITY_LEVELS, saved);
    }
  });
});

describe("applyPriorityFilter", () => {
  it("shows everything on the shown dates by default", () => {
    const { shown, hiddenCount } = applyPriorityFilter(plannerWeek, [...PRIORITY_LEVELS], WEEK);
    assert.deepEqual(titles(shown), ["Exam review", "Lab report", "Reading", "Laundry", "Gym"]);
    assert.equal(hiddenCount, 0);
  });

  it("shows only the selected levels and counts what it hides", () => {
    const { shown, hiddenCount } = applyPriorityFilter(plannerWeek, ["Very High", "High"], WEEK);
    assert.deepEqual(titles(shown), ["Exam review", "Lab report"]);
    // "Next week's essay" isn't on a shown date, so it isn't counted as hidden by the filter.
    assert.equal(hiddenCount, 3);
  });

  it("shows nothing when every level is unchecked", () => {
    const { shown, hiddenCount } = applyPriorityFilter(plannerWeek, [], WEEK);
    assert.deepEqual(shown, []);
    assert.equal(hiddenCount, 5);
  });
});

describe("togglePriority", () => {
  it("unchecks and re-checks a level, keeping priority order", () => {
    const withoutHigh = togglePriority([...PRIORITY_LEVELS], "High");
    assert.deepEqual(withoutHigh, ["Very High", "Medium", "Low", "Very Low", "None"]);
    assert.deepEqual(togglePriority(withoutHigh, "High"), PRIORITY_LEVELS);
  });

  it("updates what the calendar shows right away", () => {
    let visible = [...PRIORITY_LEVELS];
    visible = togglePriority(visible, "None");
    visible = togglePriority(visible, "Low");
    assert.deepEqual(titles(applyPriorityFilter(plannerWeek, visible, WEEK).shown), ["Exam review", "Lab report", "Reading"]);
  });
});

describe("jumping to a hidden item", () => {
  it("turns the item's priority back on so it can be seen", () => {
    // The student shows only Very High; a reminder opens the Low-priority laundry block.
    const visible = showPriorities(["Very High"], ["Low"]);
    assert.ok(titles(applyPriorityFilter(plannerWeek, visible, WEEK).shown).includes("Laundry"));
  });
});

describe("filterLabel", () => {
  it("sums up the selection on the dropdown button", () => {
    assert.equal(filterLabel([...PRIORITY_LEVELS]), "All priorities");
    assert.equal(filterLabel([]), "No priorities");
    assert.equal(filterLabel(["High"]), "High only");
    assert.equal(filterLabel(["Very High", "High"]), "2 priorities");
  });
});
