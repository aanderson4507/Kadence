import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../db.ts";
import { NotFoundError, ValidationError } from "../validation.ts";
import {
  computeGoalProgress,
  createGoal,
  createMilestone,
  deleteGoal,
  listGoals,
  updateGoal,
  updateGoalPriority,
  updateMilestone,
} from "./goalService.ts";
import { createTask, deleteTask, updateTask } from "./taskService.ts";

// Goal breakdown, progress and completion (user story 2.1, issue #7).

const USER_ID = "11111111-1111-4111-8111-111111111111";
let nextId = 1;
const uuid = () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;

type Row = Record<string, any>;

/**
 * In-memory stand-in for the Prisma calls the goal and task services make. Reads return whole
 * rows (a superset of any `select`), with milestones and tasks attached to goals.
 */
function createFakeDb() {
  const state = { goals: [] as Row[], milestones: [] as Row[], tasks: [] as Row[] };
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === "goal") return state.goals.some((goal) => goal.id === row.goalId && matches(goal, value));
      if (value && typeof value === "object" && "in" in value) return value.in.includes(row[key]);
      return row[key] === value;
    });
  // Like Prisma, reads return copies, so a service's "before" row doesn't change under it.
  const copy = (row: Row | undefined) => (row ? { ...row } : null);
  const withWork = (goal: Row) => ({
    ...goal,
    milestones: state.milestones.filter((m) => m.goalId === goal.id).sort((a, b) => a.sortOrder - b.sortOrder),
    tasks: state.tasks.filter((task) => task.goalId === goal.id),
  });
  const newGoal = (data: Row): Row => ({
    id: uuid(),
    parentGoalId: null,
    category: null,
    description: null,
    priority: "NONE",
    startDate: null,
    targetDate: null,
    status: "ACTIVE",
    completedAt: null,
    createdAt: new Date(2026, 10, nextId),
    updatedAt: new Date(2026, 10, nextId),
    ...data,
  });

  const db = {
    user: { findUnique: async ({ where }: Row) => (where.id === USER_ID ? { id: USER_ID } : null) },
    goal: {
      findMany: async ({ where }: Row) => state.goals.filter((goal) => matches(goal, where)).map(withWork),
      findFirst: async ({ where }: Row) => copy(state.goals.find((goal) => matches(goal, where))),
      create: async ({ data }: Row) => {
        const { childGoals, ...fields } = data;
        const goal = newGoal(fields);
        state.goals.push(goal);
        for (const child of childGoals?.create ?? []) state.goals.push(newGoal({ ...child, parentGoalId: goal.id }));
        return withWork(goal);
      },
      update: async ({ where, data }: Row) => {
        const goal = state.goals.find((item) => item.id === where.id)!;
        Object.assign(goal, data, { updatedAt: new Date() });
        return { ...goal };
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = state.goals.filter((goal) => matches(goal, where));
        rows.forEach((goal) => Object.assign(goal, data));
        return { count: rows.length };
      },
      delete: async ({ where }: Row) => {
        state.goals = state.goals.filter((goal) => goal.id !== where.id);
        state.goals.forEach((goal) => goal.parentGoalId === where.id && (goal.parentGoalId = null)); // SET NULL
        state.tasks.forEach((task) => task.goalId === where.id && (task.goalId = null)); // SET NULL
        state.milestones = state.milestones.filter((m) => m.goalId !== where.id); // CASCADE
      },
    },
    milestone: {
      findFirst: async ({ where, orderBy }: Row) => {
        const rows = state.milestones.filter((m) => matches(m, where));
        if (orderBy) rows.sort((a, b) => b.sortOrder - a.sortOrder);
        return copy(rows[0]);
      },
      create: async ({ data }: Row) => {
        const milestone = { id: uuid(), completedAt: null, dueDate: null, ...data };
        state.milestones.push(milestone);
        return milestone;
      },
      update: async ({ where, data }: Row) => ({ ...Object.assign(state.milestones.find((m) => m.id === where.id)!, data) }),
    },
    task: {
      findFirst: async ({ where }: Row) => copy(state.tasks.find((task) => matches(task, where))),
      create: async ({ data }: Row) => {
        const task = {
          id: uuid(),
          completed: false,
          completedDate: null,
          originalDueDate: null,
          seriesId: null,
          createdAt: new Date(),
          ...data,
        };
        state.tasks.push(task);
        return task;
      },
      update: async ({ where, data }: Row) => ({ ...Object.assign(state.tasks.find((task) => task.id === where.id)!, data) }),
      delete: async ({ where }: Row) => {
        state.tasks = state.tasks.filter((task) => task.id !== where.id);
      },
    },
  };
  return { db: db as unknown as Db, state };
}

async function statusOf(db: Db, title: string) {
  const goals = await listGoals(db, USER_ID);
  const goal = goals.find((item) => item.title === title)!;
  return { status: goal.status, progress: goal.progress };
}

/** Internship hunt (big) broken into Résumé and Applications (medium), each with milestones. */
async function internshipHunt() {
  const fake = createFakeDb();
  const { db } = fake;
  const hunt = await createGoal(db, USER_ID, { title: "Internship hunt", size: "BIG", childGoalTitles: ["Résumé", "Applications"] });
  const goals = await listGoals(db, USER_ID);
  const resume = goals.find((goal) => goal.title === "Résumé")!;
  const applications = goals.find((goal) => goal.title === "Applications")!;
  const draft = await createMilestone(db, USER_ID, resume.id, { title: "Draft résumé", dueDate: "2026-12-01" });
  await createMilestone(db, USER_ID, resume.id, { title: "Career center review", dueDate: "2026-12-05" });
  const resumeMilestones = (await listGoals(db, USER_ID)).find((goal) => goal.id === resume.id)!.milestones;
  await createMilestone(db, USER_ID, applications.id, { title: "Apply to 5 companies", dueDate: "2026-12-10" });
  const applyMilestone = (await listGoals(db, USER_ID)).find((goal) => goal.id === applications.id)!.milestones[0];
  return { ...fake, hunt, resume, applications, draft, resumeMilestones, applyMilestone };
}

describe("goal hierarchy", () => {
  it("breaks a big goal into medium steps and keeps the relation", async () => {
    const { db, hunt } = await internshipHunt();
    const goals = await listGoals(db, USER_ID);
    const children = goals.filter((goal) => goal.parentGoalId === hunt.id);
    assert.deepEqual(children.map((goal) => [goal.title, goal.size]), [
      ["Résumé", "MEDIUM"],
      ["Applications", "MEDIUM"],
    ]);
  });

  it("schedules milestones onto dates, in order", async () => {
    const { db, resume } = await internshipHunt();
    const goal = (await listGoals(db, USER_ID)).find((item) => item.id === resume.id)!;
    assert.deepEqual(goal.milestones.map((m) => [m.title, m.dueDate]), [
      ["Draft résumé", "2026-12-01"],
      ["Career center review", "2026-12-05"],
    ]);
  });

  it("only lets a goal sit under a larger one", async () => {
    const { db, resume } = await internshipHunt();
    await assert.rejects(createGoal(db, USER_ID, { title: "Too big", size: "MEDIUM", parentGoalId: resume.id }), ValidationError);
    await assert.rejects(createGoal(db, USER_ID, { title: "Tiny", size: "SMALL", childGoalTitles: ["Smaller"] }), ValidationError);
  });

  it("refuses to place a goal under itself or one of its own steps", async () => {
    const { db, hunt, resume } = await internshipHunt();
    await assert.rejects(updateGoal(db, USER_ID, hunt.id, { parentGoalId: hunt.id }), ValidationError);
    await assert.rejects(updateGoal(db, USER_ID, hunt.id, { parentGoalId: resume.id }), ValidationError);
    assert.equal((await listGoals(db, USER_ID)).find((goal) => goal.id === hunt.id)!.parentGoalId, null);
  });

  it("moves a step under a different parent", async () => {
    const { db, resume } = await internshipHunt();
    const career = await createGoal(db, USER_ID, { title: "Career plan", size: "BIG" });
    await updateGoal(db, USER_ID, resume.id, { parentGoalId: career.id });
    assert.equal((await listGoals(db, USER_ID)).find((goal) => goal.id === resume.id)!.parentGoalId, career.id);
  });

  it("keeps child goals as standalone goals when their parent is deleted", async () => {
    const { db, hunt } = await internshipHunt();
    await deleteGoal(db, USER_ID, hunt.id);
    const goals = await listGoals(db, USER_ID);
    assert.deepEqual(goals.map((goal) => [goal.title, goal.parentGoalId]), [
      ["Résumé", null],
      ["Applications", null],
    ]);
  });
});

describe("goal progress", () => {
  it("rolls progress up from milestones and child goals", async () => {
    const { db, resume, draft } = await internshipHunt();
    await updateMilestone(db, USER_ID, resume.id, draft.milestones[0].id, { completed: true });
    // Résumé: 1 of 2 milestones = 50%. Internship hunt: (0.5 + 0) / 2 = 25%.
    assert.equal((await statusOf(db, "Résumé")).progress, 50);
    assert.equal((await statusOf(db, "Internship hunt")).progress, 25);
  });

  it("counts a goal marked complete by hand as 100%", () => {
    const progress = computeGoalProgress([
      { id: "g", parentGoalId: null, status: "COMPLETED", milestones: [], tasks: [] } as never,
    ]);
    assert.equal(progress.get("g"), 100);
  });
});

describe("goal completion follows the student's work", () => {
  it("completes a goal, then its parent, as the last steps are checked off", async () => {
    const { db, resume, applications, resumeMilestones, applyMilestone } = await internshipHunt();
    for (const milestone of resumeMilestones) {
      await updateMilestone(db, USER_ID, resume.id, milestone.id, { completed: true });
    }
    assert.deepEqual(await statusOf(db, "Résumé"), { status: "COMPLETED", progress: 100 });
    assert.equal((await statusOf(db, "Internship hunt")).status, "ACTIVE");

    await updateMilestone(db, USER_ID, applications.id, applyMilestone.id, { completed: true });
    assert.deepEqual(await statusOf(db, "Applications"), { status: "COMPLETED", progress: 100 });
    assert.deepEqual(await statusOf(db, "Internship hunt"), { status: "COMPLETED", progress: 100 });
  });

  it("reopens the goal and its parent when a step is unchecked", async () => {
    const { db, resume, applications, resumeMilestones, applyMilestone } = await internshipHunt();
    for (const milestone of resumeMilestones) await updateMilestone(db, USER_ID, resume.id, milestone.id, { completed: true });
    await updateMilestone(db, USER_ID, applications.id, applyMilestone.id, { completed: true });

    await updateMilestone(db, USER_ID, resume.id, resumeMilestones[0].id, { completed: false });
    assert.equal((await statusOf(db, "Résumé")).status, "ACTIVE");
    assert.equal((await statusOf(db, "Internship hunt")).status, "ACTIVE");
    assert.equal((await statusOf(db, "Applications")).status, "COMPLETED");
  });

  it("reopens a completed goal when a new milestone is added", async () => {
    const { db, applications, applyMilestone } = await internshipHunt();
    await updateMilestone(db, USER_ID, applications.id, applyMilestone.id, { completed: true });
    assert.equal((await statusOf(db, "Applications")).status, "COMPLETED");
    await createMilestone(db, USER_ID, applications.id, { title: "Follow up", dueDate: "2026-12-15" });
    assert.equal((await statusOf(db, "Applications")).status, "ACTIVE");
  });

  it("counts To-do tasks linked to a goal as steps", async () => {
    const { db } = createFakeDb();
    const goal = await createGoal(db, USER_ID, { title: "Portfolio", size: "SMALL" });
    const { id: taskId } = await createTask(db, USER_ID, { title: "Publish site", goalId: goal.id, priority: "HIGH" });
    assert.deepEqual(await statusOf(db, "Portfolio"), { status: "ACTIVE", progress: 0 });

    await updateTask(db, USER_ID, taskId, { completed: true });
    assert.deepEqual(await statusOf(db, "Portfolio"), { status: "COMPLETED", progress: 100 });

    await updateTask(db, USER_ID, taskId, { completed: false });
    assert.deepEqual(await statusOf(db, "Portfolio"), { status: "ACTIVE", progress: 0 });
  });

  it("completes a goal when its last unfinished task is deleted", async () => {
    const { db } = createFakeDb();
    const goal = await createGoal(db, USER_ID, { title: "Portfolio", size: "SMALL" });
    const { id: doneId } = await createTask(db, USER_ID, { title: "Buy domain", goalId: goal.id, priority: "LOW" });
    const { id: dropId } = await createTask(db, USER_ID, { title: "Logo", goalId: goal.id, priority: "LOW" });
    await updateTask(db, USER_ID, doneId, { completed: true });
    await deleteTask(db, USER_ID, dropId, undefined);
    assert.equal((await statusOf(db, "Portfolio")).status, "COMPLETED");
  });

  it("never overrides a goal the student reopened by hand", async () => {
    const { db, applications, applyMilestone } = await internshipHunt();
    await updateMilestone(db, USER_ID, applications.id, applyMilestone.id, { completed: true });
    await updateGoal(db, USER_ID, applications.id, { status: "ACTIVE" });
    assert.deepEqual(await statusOf(db, "Applications"), { status: "ACTIVE", progress: 100 });
  });

  it("completes the parent when the student finishes the last child goal by hand", async () => {
    const { db, resume, applications } = await internshipHunt();
    await updateGoal(db, USER_ID, resume.id, { status: "COMPLETED" });
    assert.equal((await statusOf(db, "Internship hunt")).status, "ACTIVE");
    await updateGoal(db, USER_ID, applications.id, { status: "COMPLETED" });
    assert.equal((await statusOf(db, "Internship hunt")).status, "COMPLETED");
  });

  it("never completes a goal with no steps", async () => {
    const { db } = createFakeDb();
    const goal = await createGoal(db, USER_ID, { title: "Someday", size: "BIG" });
    await updateGoal(db, USER_ID, goal.id, { title: "Someday soon" });
    assert.equal((await statusOf(db, "Someday soon")).status, "ACTIVE");
  });
});

describe("changing a goal's priority (issue #12)", () => {
  it("saves the new priority and returns it", async () => {
    const { db, resume } = await internshipHunt();
    const saved = await updateGoalPriority(db, USER_ID, resume.id, "VERY_HIGH");
    assert.equal(saved.id, resume.id);
    assert.equal(saved.priority, "VERY_HIGH");
  });

  it("keeps the priority with the goal when the goal list is read again, as every view does", async () => {
    const { db, resume, applications } = await internshipHunt();
    await updateGoalPriority(db, USER_ID, resume.id, "HIGH");
    await updateGoalPriority(db, USER_ID, applications.id, "LOW");
    const goals = await listGoals(db, USER_ID);
    assert.equal(goals.find((goal) => goal.id === resume.id)!.priority, "HIGH");
    assert.equal(goals.find((goal) => goal.id === applications.id)!.priority, "LOW");
    // Nothing else about the goals changes.
    assert.equal(goals.find((goal) => goal.id === resume.id)!.title, "Résumé");
    assert.equal(goals.find((goal) => goal.id === resume.id)!.parentGoalId, goals.find((g) => g.title === "Internship hunt")!.id);
  });

  it("can be changed again, including back to no priority", async () => {
    const { db, resume } = await internshipHunt();
    await updateGoalPriority(db, USER_ID, resume.id, "VERY_HIGH");
    await updateGoalPriority(db, USER_ID, resume.id, "NONE");
    assert.equal((await listGoals(db, USER_ID)).find((goal) => goal.id === resume.id)!.priority, "NONE");
  });

  it("rejects a level that doesn't exist and leaves the goal as it was", async () => {
    const { db, resume } = await internshipHunt();
    for (const priority of ["URGENT", "high", "", null, 3]) {
      await assert.rejects(updateGoalPriority(db, USER_ID, resume.id, priority), ValidationError, String(priority));
    }
    assert.equal((await listGoals(db, USER_ID)).find((goal) => goal.id === resume.id)!.priority, "NONE");
  });

  it("refuses to change another student's goal", async () => {
    const { db, resume } = await internshipHunt();
    await assert.rejects(
      updateGoalPriority(db, "99999999-9999-4999-8999-999999999999", resume.id, "HIGH"),
      NotFoundError,
    );
    assert.equal((await listGoals(db, USER_ID)).find((goal) => goal.id === resume.id)!.priority, "NONE");
  });
});
