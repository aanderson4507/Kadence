import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sortGoalsByPriority, type OrderableGoal } from "./goalOrder.ts";
import type { Priority } from "./taskPriority.ts";

// Goal lists show the most important goals first, so changing a priority moves the goal (issue #12).

const goal = (title: string, priority: Priority, progress = 0, status = "ACTIVE"): OrderableGoal => ({
  title,
  priority,
  progress,
  status,
});
const titles = (goals: OrderableGoal[]) => sortGoalsByPriority(goals).map((item) => item.title);

describe("sortGoalsByPriority", () => {
  it("lists goals from Very High down to None", () => {
    const goals = [goal("Gym", "Low"), goal("Internship", "Very High"), goal("Reading", "None"), goal("GPA", "High")];
    assert.deepEqual(titles(goals), ["Internship", "GPA", "Gym", "Reading"]);
  });

  it("moves a goal as soon as its priority changes", () => {
    const goals = [goal("Internship", "High"), goal("Portfolio", "Medium"), goal("Gym", "Low")];
    assert.deepEqual(titles(goals), ["Internship", "Portfolio", "Gym"]);
    goals[2].priority = "Very High";
    assert.deepEqual(titles(goals), ["Gym", "Internship", "Portfolio"]);
  });

  it("puts the least-progressed goal first within a priority, then sorts by title", () => {
    const goals = [goal("Résumé", "High", 80), goal("Cover letters", "High", 10), goal("Applications", "High", 10)];
    assert.deepEqual(titles(goals), ["Applications", "Cover letters", "Résumé"]);
  });

  it("puts completed and archived goals last, whatever their priority", () => {
    const goals = [
      goal("Done big thing", "Very High", 100, "COMPLETED"),
      goal("Low but open", "Low"),
      goal("Dropped", "High", 0, "ARCHIVED"),
    ];
    assert.deepEqual(titles(goals), ["Low but open", "Done big thing", "Dropped"]);
  });

  it("doesn't change the list it was given", () => {
    const goals = [goal("B", "Low"), goal("A", "High")];
    sortGoalsByPriority(goals);
    assert.deepEqual(goals.map((item) => item.title), ["B", "A"]);
  });
});
