import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../db.ts";
import { ValidationError } from "../validation.ts";
import { handleMissedTasks, planReschedule, type MissedTask, type Window } from "./rescheduleService.ts";

// Rescheduling missed tasks into open time slots (user story 1.2, issue #3).

// 2026-11-16 is a Monday (weekday 1).
const evenings: Window[] = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 18 * 60, endMinute: 21 * 60 }));
const missed = (id: string, priority: MissedTask["priority"] = "MEDIUM"): MissedTask => ({
  id,
  title: id,
  priority,
  dueDate: "2026-11-13",
  isExam: false,
});
const options = { today: "2026-11-16", currentHour: 9, dailyLimit: 3 };

describe("planReschedule", () => {
  it("moves missed tasks into the earliest open slots, most important first", () => {
    const { assignments, unplaced } = planReschedule([missed("low", "LOW"), missed("high", "HIGH")], evenings, [], options);
    assert.deepEqual(assignments, [
      { taskId: "high", date: "2026-11-16", startHour: 18 },
      { taskId: "low", date: "2026-11-16", startHour: 19 },
    ]);
    assert.deepEqual(unplaced, []);
  });

  it("never overlaps events already in the planner", () => {
    const busy = [{ date: "2026-11-16", startHour: 18, durationHours: 2 }];
    const { assignments } = planReschedule([missed("a")], evenings, busy, options);
    assert.deepEqual(assignments, [{ taskId: "a", date: "2026-11-16", startHour: 20 }]);
  });

  it("skips hours that have already passed today", () => {
    const { assignments } = planReschedule([missed("a")], evenings, [], { ...options, currentHour: 19.5 });
    assert.deepEqual(assignments, [{ taskId: "a", date: "2026-11-16", startHour: 20 }]);
  });

  it("moves at most dailyLimit tasks onto one day", () => {
    const { assignments } = planReschedule(
      [missed("a"), missed("b"), missed("c")],
      evenings,
      [],
      { ...options, dailyLimit: 2 },
    );
    assert.deepEqual(
      assignments.map((item) => item.date),
      ["2026-11-16", "2026-11-16", "2026-11-17"],
    );
  });

  it("only uses days that have a window, and reports tasks that don't fit", () => {
    const saturdayOnly: Window[] = [{ weekday: 6, startMinute: 10 * 60, endMinute: 11 * 60 }];
    const { assignments, unplaced } = planReschedule(
      [missed("a"), missed("b"), missed("c")],
      saturdayOnly,
      [],
      options,
    );
    // One one-hour slot per Saturday, two Saturdays in the two-week search.
    assert.deepEqual(assignments.map((item) => item.date), ["2026-11-21", "2026-11-28"]);
    assert.equal(unplaced.length, 1);
  });
});

// --- handleMissedTasks: applying the plan --------------------------------------------------------

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ESSAY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LAUNDRY_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
// Monday 2026-11-16, 9 AM local time.
const NOW = new Date(2026, 10, 16, 9, 0);

type Row = Record<string, unknown>;

/** In-memory stand-in for the Prisma calls handleMissedTasks makes. */
function createMissedDb(options: { rescheduleHighOnly?: boolean; busy?: Row[] } = {}) {
  const missedDate = new Date("2026-11-13T00:00:00.000Z");
  const state = {
    tasks: [
      { id: ESSAY_ID, userId: USER_ID, goalId: null, title: "Essay", priority: "HIGH", dueDate: missedDate, originalDueDate: null, completed: false, inBacklog: false },
      { id: LAUNDRY_ID, userId: USER_ID, goalId: null, title: "Laundry", priority: "LOW", dueDate: missedDate, originalDueDate: null, completed: false, inBacklog: false },
    ] as Row[],
    events: [] as Row[],
  };
  const db = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === USER_ID ? { id: USER_ID } : null) },
    userSettings: {
      upsert: async () => ({ rescheduleHighOnly: options.rescheduleHighOnly ?? false, deadlineHandling: "KEEP_ORIGINAL", dailyLimit: 3 }),
    },
    task: {
      findMany: async ({ where }: { where: { id?: { in: string[] }; dueDate: { lt: Date } } }) =>
        state.tasks.filter(
          (task) =>
            !task.completed &&
            !task.inBacklog &&
            (task.dueDate as Date) < where.dueDate.lt &&
            (!where.id || where.id.in.includes(task.id as string)),
        ),
      update: ({ where, data }: { where: { id: string }; data: Row }) => () => {
        const task = state.tasks.find((item) => item.id === where.id)!;
        Object.assign(task, data);
        return task;
      },
    },
    availabilityWindow: {
      // Weekday evenings, 6-9 PM.
      findMany: async () => [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 18 * 60, endMinute: 21 * 60 })),
    },
    plannerEvent: {
      findMany: async () => options.busy ?? [],
      create: ({ data }: { data: Row }) => () => {
        state.events.push(data);
        return data;
      },
    },
    $transaction: async (operations: (() => Row)[]) => operations.map((run) => run()),
  };
  return { db: db as unknown as Db, state };
}

describe("handleMissedTasks", () => {
  it("moves every task the student picks in the banner, even with 'Only reschedule high-priority tasks' on", async () => {
    const { db, state } = createMissedDb({ rescheduleHighOnly: true });
    const result = await handleMissedTasks(db, USER_ID, { action: "RESCHEDULE", taskIds: [LAUNDRY_ID] }, NOW);
    assert.equal(result.moved, 1);
    assert.deepEqual(state.events.map((event) => event.title), ["Laundry"]);
  });

  it("only moves high-priority tasks on an automatic run with that setting on", async () => {
    const { db, state } = createMissedDb({ rescheduleHighOnly: true });
    const result = await handleMissedTasks(
      db,
      USER_ID,
      { action: "RESCHEDULE", taskIds: [ESSAY_ID, LAUNDRY_ID], automatic: true },
      NOW,
    );
    assert.equal(result.moved, 1);
    assert.deepEqual(state.events.map((event) => event.title), ["Essay"]);
    assert.equal(toKey(state.tasks.find((task) => task.id === LAUNDRY_ID)!.dueDate), "2026-11-13");
  });

  it("moves every task on an automatic run when the setting is off", async () => {
    const { db, state } = createMissedDb();
    await handleMissedTasks(db, USER_ID, { action: "RESCHEDULE", taskIds: [ESSAY_ID, LAUNDRY_ID], automatic: true }, NOW);
    assert.equal(state.events.length, 2);
  });

  it("works around existing planner events and keeps the original date visible", async () => {
    const busy = [{ eventDate: new Date("2026-11-16T00:00:00.000Z"), startHour: 18, durationHours: 2 }];
    const { db, state } = createMissedDb({ busy });
    await handleMissedTasks(db, USER_ID, { action: "RESCHEDULE", taskIds: [ESSAY_ID] }, NOW);
    assert.deepEqual(
      state.events.map((event) => [toKey(event.eventDate), event.startHour]),
      [["2026-11-16", 20]],
    );
    const essay = state.tasks.find((task) => task.id === ESSAY_ID)!;
    assert.equal(toKey(essay.dueDate), "2026-11-16");
    assert.equal(toKey(essay.originalDueDate), "2026-11-13");
  });

  it("rejects an automatic flag that isn't true or false", async () => {
    const { db } = createMissedDb();
    await assert.rejects(
      handleMissedTasks(db, USER_ID, { action: "RESCHEDULE", automatic: "yes" }, NOW),
      ValidationError,
    );
  });
});

function toKey(value: unknown) {
  return (value as Date).toISOString().slice(0, 10);
}
