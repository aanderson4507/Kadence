// Missed tasks (user story 1.2, issue #3): which missed tasks Kadence handles on its own, which
// it offers to move in the dashboard banner, and when that banner may show. Kept free of React
// and the browser so the rules are unit-tested directly (missedTasks.test.ts).

import type { Priority } from "./taskPriority";

export type MissedAction = "RESCHEDULE" | "MOVE_TO_TODAY" | "BACKLOG";

export type MissedPreferences = {
  unfinishedBehavior: "ASK" | "MOVE_TO_NEXT_DAY" | "KEEP_ORIGINAL_DATE" | "MOVE_TO_BACKLOG";
  unfinishedReviewTime: "END_OF_DAY" | "START_OF_NEXT_DAY" | "WEEKLY_REVIEW" | "NEVER";
  autoReschedule: boolean;
  /** "Only reschedule high-priority tasks": limits automatic rescheduling only. */
  rescheduleHighOnly: boolean;
};

export type MissedCandidate = {
  id: string;
  priority: Priority;
  completed: boolean;
  inBacklog: boolean;
  /** "YYYY-MM-DD" */
  dueDate?: string;
};

const HIGH_PRIORITIES: Priority[] = ["Very High", "High"];

/** Unfinished tasks, not in the backlog, whose date has passed. */
export function findMissedTasks<Task extends MissedCandidate>(tasks: Task[], today: string): Task[] {
  return tasks.filter((task) => !task.completed && !task.inBacklog && task.dueDate !== undefined && task.dueDate < today);
}

export type MissedPlan = {
  /** Handled without asking, in this order. */
  automatic: { action: MissedAction; taskIds: string[] }[];
  /** Offered in the banner. */
  prompt: string[];
};

/**
 * Splits missed tasks by the student's settings:
 *   - Automatic rescheduling takes every missed task, or only the high-priority ones when
 *     "Only reschedule high-priority tasks" is on.
 *   - Everything it doesn't take follows "Unfinished task behavior": moved to today, moved to
 *     the backlog, offered in the banner ("Ask me"), or left where it is ("Keep on the original
 *     date"). So no missed task is silently skipped.
 */
export function planMissedTasks(missed: MissedCandidate[], prefs: MissedPreferences): MissedPlan {
  const automatic: MissedPlan["automatic"] = [];
  let rest = missed;
  if (prefs.autoReschedule) {
    const rescheduled = prefs.rescheduleHighOnly
      ? missed.filter((task) => HIGH_PRIORITIES.includes(task.priority))
      : missed;
    if (rescheduled.length > 0) automatic.push({ action: "RESCHEDULE", taskIds: rescheduled.map((task) => task.id) });
    rest = missed.filter((task) => !rescheduled.includes(task));
  }

  const restIds = rest.map((task) => task.id);
  if (restIds.length === 0) return { automatic, prompt: [] };
  switch (prefs.unfinishedBehavior) {
    case "MOVE_TO_NEXT_DAY":
      return { automatic: [...automatic, { action: "MOVE_TO_TODAY", taskIds: restIds }], prompt: [] };
    case "MOVE_TO_BACKLOG":
      return { automatic: [...automatic, { action: "BACKLOG", taskIds: restIds }], prompt: [] };
    case "ASK":
      return { automatic, prompt: restIds };
    default:
      return { automatic, prompt: [] };
  }
}

/** Whether the banner may show now, following "Review time" in Settings. */
export function missedPromptAllowed(prefs: MissedPreferences, currentHour: number): boolean {
  if (prefs.unfinishedReviewTime === "NEVER") return false;
  if (prefs.unfinishedReviewTime === "END_OF_DAY") return currentHour >= 17;
  return true;
}

/**
 * The missed tasks to offer in the banner: those the plan offers that the student hasn't
 * dismissed ("Not now") or already handled. A task missed later, such as after midnight while
 * Kadence is open, isn't in `dismissed`, so the banner comes back for it.
 */
export function tasksToOffer<Task extends { id: string }>(
  missed: Task[],
  plan: MissedPlan,
  dismissed: ReadonlySet<string>,
): Task[] {
  const offered = new Set(plan.prompt);
  return missed.filter((task) => offered.has(task.id) && !dismissed.has(task.id));
}
