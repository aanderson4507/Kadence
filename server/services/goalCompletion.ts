import { GoalStatus } from "../generated/prisma/client.ts";
import type { Db } from "../db.ts";

// User story 2.1 (issue #7): goals complete themselves when their last step is done, and reopen
// when a step is undone, so the goal tree, step counts and the Weekly Review's "Goals completed"
// follow the student's actual work instead of waiting for a "Mark goal complete" click.
//
// A goal's steps are its milestones, its linked tasks and its child goals (archived child goals
// don't count). Changes travel up the tree only, starting from the goal whose step changed:
//   - "complete": the goal completes if every step is done; its parent is checked next.
//   - "reopen":   a completed goal reopens (a step was undone or added); so does its parent.
// A goal the student completed or reopened by hand is never overridden: the services start
// from its parent in that case.

export type CompletionMode = "complete" | "reopen";

export type CompletionGoal = {
  id: string;
  parentGoalId: string | null;
  status: GoalStatus;
  milestones: { completedAt: Date | null }[];
  tasks: { completed: boolean }[];
};

/** The goals whose status should change, nearest first. Pure, so it is unit-tested directly. */
export function planGoalCompletion(goals: CompletionGoal[], startId: string | null, mode: CompletionMode): string[] {
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const status = new Map(goals.map((goal) => [goal.id, goal.status]));
  const childrenOf = new Map<string, CompletionGoal[]>();
  for (const goal of goals) {
    if (!goal.parentGoalId) continue;
    childrenOf.set(goal.parentGoalId, [...(childrenOf.get(goal.parentGoalId) ?? []), goal]);
  }

  const allStepsDone = (goal: CompletionGoal) => {
    const children = (childrenOf.get(goal.id) ?? []).filter((child) => status.get(child.id) !== GoalStatus.ARCHIVED);
    const steps = goal.milestones.length + goal.tasks.length + children.length;
    return (
      steps > 0 &&
      goal.milestones.every((milestone) => milestone.completedAt !== null) &&
      goal.tasks.every((task) => task.completed) &&
      children.every((child) => status.get(child.id) === GoalStatus.COMPLETED)
    );
  };

  const changed: string[] = [];
  const seen = new Set<string>();
  for (let id = startId; id && !seen.has(id); id = byId.get(id)?.parentGoalId ?? null) {
    seen.add(id);
    const goal = byId.get(id);
    if (!goal || status.get(id) === GoalStatus.ARCHIVED) break;
    if (mode === "complete") {
      if (status.get(id) !== GoalStatus.COMPLETED) {
        if (!allStepsDone(goal)) break;
        status.set(id, GoalStatus.COMPLETED);
        changed.push(id);
      }
    } else {
      if (status.get(id) !== GoalStatus.COMPLETED) break;
      status.set(id, GoalStatus.ACTIVE);
      changed.push(id);
    }
  }
  return changed;
}

/** Applies planGoalCompletion for one user. Does nothing when `startId` is null. */
export async function syncGoalCompletion(db: Db, userId: string, startId: string | null, mode: CompletionMode) {
  if (!startId) return;
  const goals = await db.goal.findMany({
    where: { userId },
    select: {
      id: true,
      parentGoalId: true,
      status: true,
      milestones: { select: { completedAt: true } },
      tasks: { select: { completed: true } },
    },
  });
  const ids = planGoalCompletion(goals, startId, mode);
  if (ids.length === 0) return;
  await db.goal.updateMany({
    where: { userId, id: { in: ids } },
    data:
      mode === "complete"
        ? { status: GoalStatus.COMPLETED, completedAt: new Date() }
        : { status: GoalStatus.ACTIVE, completedAt: null },
  });
}
