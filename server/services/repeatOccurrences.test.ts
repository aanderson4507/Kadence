import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../db.ts";
import { createPlannerEvent } from "./plannerService.ts";
import { createTask } from "./taskService.ts";

// Repeating tasks and planner events (user story 1.2, issue #3): every occurrence is a clone of
// the original except for its date, and they all share one series and repeat rule.

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GOAL_ID = "22222222-2222-4222-8222-222222222222";

type Row = Record<string, unknown>;

/** Records the rows the services write; transactions run their callback against the same fake. */
function createFakeDb() {
  const written = { tasks: [] as Row[], events: [] as Row[], rules: [] as Row[] };
  const withDefaults = (row: Row, index: number) => ({
    id: `row-${index + 1}`,
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    completed: false,
    completedDate: null,
    originalDueDate: null,
    originalEventDate: null,
    sourceTaskId: null,
    linkedEventId: null,
    description: null,
    notes: null,
    remindersPerDay: null,
    ...row,
  });
  const client = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === USER_ID ? { id: USER_ID } : null) },
    goal: {
      findFirst: async ({ where }: { where: { id: string } }) => (where.id === GOAL_ID ? { id: GOAL_ID } : null),
      // Goal completion sync (goalCompletion.ts): the goal stays active, nothing to change.
      findMany: async () => [{ id: GOAL_ID, parentGoalId: null, status: "ACTIVE", milestones: [], tasks: [] }],
      updateMany: async () => ({ count: 0 }),
    },
    recurrenceRule: {
      create: async ({ data }: { data: Row }) => {
        written.rules.push(data);
        return { id: "rule-1", ...data };
      },
    },
    task: {
      createMany: async ({ data }: { data: Row[] }) => {
        written.tasks.push(...data);
        return { count: data.length };
      },
      findFirstOrThrow: async () => withDefaults(written.tasks[0], 0),
    },
    plannerEvent: {
      createMany: async ({ data }: { data: Row[] }) => {
        written.events.push(...data);
        return { count: data.length };
      },
      findMany: async () => written.events.map(withDefaults),
    },
  };
  const db = { ...client, $transaction: async <T>(callback: (tx: typeof client) => Promise<T>) => callback(client) };
  return { db: db as unknown as Db, written };
}

/** Asserts the rows are identical apart from `dateField`, and returns those dates. */
function assertClonesExceptDate(rows: Row[], dateField: string) {
  const withoutDate = rows.map(({ [dateField]: _date, ...rest }) => rest);
  for (const [index, row] of withoutDate.entries()) {
    assert.deepEqual(row, withoutDate[0], `occurrence ${index + 1} differs from the first`);
  }
  return rows.map((row) => (row[dateField] as Date).toISOString().slice(0, 10));
}

describe("repeating tasks", () => {
  it("creates clones of the task on each repeat date", async () => {
    const { db, written } = createFakeDb();
    const first = await createTask(db, USER_ID, {
      title: "Chem problem set",
      goalId: GOAL_ID,
      category: "Homework",
      priority: "HIGH",
      isExam: false,
      remindersPerDay: 2,
      dueDate: "2026-11-16",
      repeat: { frequency: "WEEKLY", maxOccurrences: 4 },
    });

    assert.equal(first.occurrenceCount, 4);
    assert.deepEqual(assertClonesExceptDate(written.tasks, "dueDate"), [
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
    ]);
    const [occurrence] = written.tasks;
    assert.equal(occurrence.title, "Chem problem set");
    assert.equal(occurrence.goalId, GOAL_ID);
    assert.equal(occurrence.category, "Homework");
    assert.equal(occurrence.priority, "HIGH");
    assert.equal(occurrence.remindersPerDay, 2);
    assert.equal(occurrence.recurrenceRuleId, "rule-1");
    assert.equal(typeof occurrence.seriesId, "string");
    assert.equal(written.rules.length, 1);
  });
});

describe("repeating planner events", () => {
  it("creates clones of the event on each repeat date", async () => {
    const { db, written } = createFakeDb();
    const events = await createPlannerEvent(db, USER_ID, {
      title: "Study group",
      goalId: GOAL_ID,
      category: "PERSONAL",
      taskType: "TASK",
      priority: "MEDIUM",
      status: "NOT_STARTED",
      eventDate: "2026-11-16",
      startHour: 18,
      durationHours: 2,
      description: "Library room 2",
      notes: "Bring notes",
      remindersPerDay: 1,
      // Mondays and Wednesdays (bits 1 and 3).
      repeat: { frequency: "WEEKLY", weekdays: 0b0001010, endsOn: "2026-11-25" },
    });

    assert.deepEqual(assertClonesExceptDate(written.events, "eventDate"), [
      "2026-11-16",
      "2026-11-18",
      "2026-11-23",
      "2026-11-25",
    ]);
    const [occurrence] = written.events;
    assert.equal(occurrence.title, "Study group");
    assert.equal(occurrence.startHour, 18);
    assert.equal(occurrence.durationHours, 2);
    assert.equal(occurrence.description, "Library room 2");
    assert.equal(occurrence.notes, "Bring notes");
    assert.equal(events.length, 4);
    assert.ok(events.every((event) => event.seriesId === occurrence.seriesId));
  });
});
