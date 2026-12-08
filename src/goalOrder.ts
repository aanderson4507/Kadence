// Goal lists show what matters most first (user story 2.4, issue #12: "change a goal's priority
// so that my goal list reflects what is most important right now"). Kept free of React so the
// order is unit-tested directly (goalOrder.test.ts).

import { PRIORITY_WEIGHTS, type Priority } from "./taskPriority";

export type OrderableGoal = { title: string; priority: Priority; progress: number; status: string };

/**
 * Returns a new array: open goals by priority (Very High first); within a priority, the least
 * progressed first, since it needs the most attention; then by title. Completed and archived
 * goals go last, in the same order.
 */
export function sortGoalsByPriority<Goal extends OrderableGoal>(goals: Goal[]): Goal[] {
  const finished = (goal: OrderableGoal) => goal.status !== "ACTIVE";
  return [...goals].sort(
    (a, b) =>
      Number(finished(a)) - Number(finished(b)) ||
      PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority] ||
      a.progress - b.progress ||
      a.title.localeCompare(b.title),
  );
}
