import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../db.ts";
import { ValidationError } from "../validation.ts";
import { updatePlannerEvent } from "./plannerService.ts";
import { updateTask } from "./taskService.ts";

// Changing how often a repeating class or assignment reminds you, for one occurrence or for this
// one and every later repeat (issue #13).

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SERIES = "series-1";
const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const key = (value: unknown) => (value as Date).toISOString().slice(0, 10);

type Row = Record<string, any>;

/** Stateful stand-in for the task and planner event calls the update services make. */
function createFakeDb() {
  // A weekly lab report (tasks) and a weekly chemistry lecture (planner events), four weeks each.
  const weeks = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"];
  const state = {
    tasks: weeks.map((date, index) => ({
      id: `task-${index + 1}`,
      userId: USER_ID,
      goalId: null,
      title: "Lab report",
      category: "Homework",
      priority: "MEDIUM",
      isExam: false,
      remindersPerDay: null,
      inBacklog: false,
      completed: index === 0,
      completedDate: index === 0 ? day(date) : null,
      dueDate: day(date),
      originalDueDate: null,
      seriesId: SERIES,
      createdAt: day("2026-11-01"),
    })) as Row[],
    events: weeks.map((date, index) => ({
      id: `event-${index + 1}`,
      userId: USER_ID,
      goalId: null,
      linkedEventId: null,
      sourceTaskId: null,
      title: "Chem lecture",
      category: "WORK",
      taskType: "TASK",
      goalSize: "MEDIUM",
      priority: "MEDIUM",
      status: index === 0 ? "DONE" : "NOT_STARTED",
      eventDate: day(date),
      originalEventDate: null,
      startHour: 10,
      durationHours: 1,
      description: null,
      notes: null,
      remindersPerDay: null,
      seriesId: SERIES,
    })) as Row[],
  };

  const matches = (row: Row, where: Row) =>
    Object.entries(where).every(([field, condition]) => {
      if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        if ("not" in condition) return row[field] !== condition.not;
        if ("gte" in condition) return row[field] >= condition.gte;
      }
      return row[field] === condition;
    });
  const table = (rows: Row[]) => ({
    findFirst: async ({ where }: Row) => {
      const row = rows.find((item) => matches(item, where));
      return row ? { ...row } : null;
    },
    update: async ({ where, data }: Row) => ({ ...Object.assign(rows.find((item) => item.id === where.id)!, data) }),
    updateMany: async ({ where, data }: Row) => {
      const hits = rows.filter((item) => matches(item, where));
      hits.forEach((item) => Object.assign(item, data));
      return { count: hits.length };
    },
  });
  const db = { task: table(state.tasks), plannerEvent: table(state.events) };
  return { db: db as unknown as Db, state };
}

describe("editing a repeating task", () => {
  it("applies reminders and priority to this occurrence and every later one", async () => {
    const { db, state } = createFakeDb();
    // Edit from the second week on.
    await updateTask(db, USER_ID, "task-2", { remindersPerDay: 4, priority: "HIGH", scope: "series" });
    assert.deepEqual(
      state.tasks.map((task) => [key(task.dueDate), task.remindersPerDay, task.priority]),
      [
        ["2026-11-02", null, "MEDIUM"], // earlier weeks are left as they were
        ["2026-11-09", 4, "HIGH"],
        ["2026-11-16", 4, "HIGH"],
        ["2026-11-23", 4, "HIGH"],
      ],
    );
  });

  it("only changes the chosen occurrence by default", async () => {
    const { db, state } = createFakeDb();
    await updateTask(db, USER_ID, "task-2", { remindersPerDay: 4 });
    assert.deepEqual(state.tasks.map((task) => task.remindersPerDay), [null, 4, null, null]);
  });

  it("never copies a due date or completion to the other occurrences", async () => {
    const { db, state } = createFakeDb();
    await updateTask(db, USER_ID, "task-2", { dueDate: "2026-11-10", completed: true, remindersPerDay: 2, scope: "series" });
    assert.deepEqual(
      state.tasks.map((task) => [key(task.dueDate), task.completed, task.remindersPerDay]),
      [
        ["2026-11-02", true, null],
        ["2026-11-10", true, 2],
        ["2026-11-16", false, 2],
        ["2026-11-23", false, 2],
      ],
    );
  });

  it("treats a series edit on a task that doesn't repeat as a normal edit", async () => {
    const { db, state } = createFakeDb();
    state.tasks[3].seriesId = null;
    await updateTask(db, USER_ID, "task-4", { remindersPerDay: 3, scope: "series" });
    assert.deepEqual(state.tasks.map((task) => task.remindersPerDay), [null, null, null, 3]);
  });

  it("rejects an unknown scope", async () => {
    const { db } = createFakeDb();
    await assert.rejects(updateTask(db, USER_ID, "task-2", { remindersPerDay: 1, scope: "all" }), ValidationError);
  });
});

describe("editing a repeating planner event", () => {
  it("moves a weekly class and changes its reminders from this week on", async () => {
    const { db, state } = createFakeDb();
    await updatePlannerEvent(db, USER_ID, "event-3", { startHour: 13, remindersPerDay: 2, scope: "series" });
    assert.deepEqual(
      state.events.map((event) => [key(event.eventDate), event.startHour, event.remindersPerDay]),
      [
        ["2026-11-02", 10, null],
        ["2026-11-09", 10, null],
        ["2026-11-16", 13, 2],
        ["2026-11-23", 13, 2],
      ],
    );
  });

  it("never copies the date or status to the other occurrences", async () => {
    const { db, state } = createFakeDb();
    await updatePlannerEvent(db, USER_ID, "event-2", { eventDate: "2026-11-10", status: "DONE", notes: "Bring goggles", scope: "series" });
    assert.deepEqual(
      state.events.map((event) => [key(event.eventDate), event.status, event.notes]),
      [
        ["2026-11-02", "DONE", null],
        ["2026-11-10", "DONE", "Bring goggles"],
        ["2026-11-16", "NOT_STARTED", "Bring goggles"],
        ["2026-11-23", "NOT_STARTED", "Bring goggles"],
      ],
    );
    assert.equal(key(state.events[1].originalEventDate), "2026-11-09");
  });

  it("only changes the chosen occurrence by default", async () => {
    const { db, state } = createFakeDb();
    await updatePlannerEvent(db, USER_ID, "event-2", { remindersPerDay: 5 });
    assert.deepEqual(state.events.map((event) => event.remindersPerDay), [null, 5, null, null]);
  });
});
