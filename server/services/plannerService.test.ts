import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../db.ts";
import { NotFoundError, ValidationError } from "../validation.ts";
import { createPlannerEvents } from "./plannerService.ts";

// Quick Setup (user story 1.1, issue #2): the whole week is saved in one request, all or nothing.

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OWN_GOAL_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_GOAL_ID = "33333333-3333-4333-8333-333333333333";

type Row = Record<string, unknown>;

/**
 * In-memory stand-in for the Prisma calls Quick Setup makes. Like Prisma, `plannerEvent.create`
 * does nothing until it runs inside `$transaction`, and the transaction keeps its rows only if
 * every create succeeds.
 */
function createFakeDb(options: { failOnCreate?: number } = {}) {
  const state = { events: [] as Row[], transactions: 0 };
  let createCount = 0;

  const db = {
    user: {
      async findUnique({ where }: { where: { id: string } }) {
        return where.id === USER_ID ? { id: USER_ID } : null;
      },
    },
    goal: {
      async findFirst({ where }: { where: { id: string; userId: string } }) {
        return where.id === OWN_GOAL_ID && where.userId === USER_ID ? { id: OWN_GOAL_ID } : null;
      },
    },
    plannerEvent: {
      create({ data }: { data: Row }) {
        return () => {
          createCount += 1;
          if (options.failOnCreate === createCount) throw new Error("database went away");
          return {
            id: `event-${createCount}`,
            goalId: null,
            linkedEventId: null,
            sourceTaskId: null,
            description: null,
            notes: null,
            remindersPerDay: null,
            originalEventDate: null,
            seriesId: null,
            ...data,
          };
        };
      },
    },
    async $transaction(operations: (() => Row)[]) {
      state.transactions += 1;
      const created = operations.map((run) => run());
      state.events.push(...created);
      return created;
    },
  };
  return { db: db as unknown as Db, state };
}

/** One Quick Setup row as the browser sends it (src/api.ts eventBody). */
function row(fields: Row = {}): Row {
  return { title: "Review lecture notes", eventDate: "2026-12-07", startHour: 9, durationHours: 1, taskType: "TASK", priority: "NONE", ...fields };
}

describe("createPlannerEvents (Quick Setup)", () => {
  it("saves every task in one transaction and returns them in order", async () => {
    const { db, state } = createFakeDb();
    const created = await createPlannerEvents(db, USER_ID, {
      events: [
        row({ title: "Read chapter 4" }),
        row({ title: "Lab report", eventDate: "2026-12-09", startHour: 14, durationHours: 3, priority: "HIGH" }),
      ],
    });

    assert.equal(state.transactions, 1);
    assert.equal(state.events.length, 2);
    assert.deepEqual(
      created.map(({ title, eventDate, startHour, durationHours, priority }) => ({ title, eventDate, startHour, durationHours, priority })),
      [
        { title: "Read chapter 4", eventDate: "2026-12-07", startHour: 9, durationHours: 1, priority: "NONE" },
        { title: "Lab report", eventDate: "2026-12-09", startHour: 14, durationHours: 3, priority: "HIGH" },
      ],
    );
  });

  it("fills in the defaults Quick Setup doesn't ask for", async () => {
    const { db } = createFakeDb();
    const [event] = await createPlannerEvents(db, USER_ID, { events: [{ title: "Gym", eventDate: "2026-12-08", startHour: 7 }] });
    assert.equal(event.category, "WORK");
    assert.equal(event.status, "NOT_STARTED");
    assert.equal(event.priority, "NONE");
    assert.equal(event.durationHours, 1);
  });

  it("saves nothing when any row is invalid, and says which row", async () => {
    const invalidRows: [string, Row][] = [
      ["a missing title", row({ title: "" })],
      ["a missing date", row({ eventDate: undefined })],
      ["a start hour past 23", row({ startHour: 24 })],
      ["a task running past midnight", row({ startHour: 22, durationHours: 3 })],
      ["an unknown priority", row({ priority: "URGENT" })],
      ["a repeat", row({ repeat: { frequency: "WEEKLY" } })],
      ["a connected event", row({ linkedEventId: OWN_GOAL_ID })],
    ];
    for (const [description, invalid] of invalidRows) {
      const { db, state } = createFakeDb();
      await assert.rejects(
        createPlannerEvents(db, USER_ID, { events: [row(), invalid, row()] }),
        (error: unknown) => error instanceof ValidationError && error.message.includes("events[1]"),
        description,
      );
      assert.equal(state.events.length, 0, description);
      assert.equal(state.transactions, 0, description);
    }
  });

  it("rejects an empty, missing or oversized list", async () => {
    for (const body of [{}, { events: [] }, { events: "not a list" }, { events: Array.from({ length: 51 }, () => row()) }]) {
      const { db, state } = createFakeDb();
      await assert.rejects(createPlannerEvents(db, USER_ID, body), ValidationError);
      assert.equal(state.events.length, 0);
    }
  });

  it("accepts a full week of 50 tasks", async () => {
    const { db, state } = createFakeDb();
    await createPlannerEvents(db, USER_ID, { events: Array.from({ length: 50 }, () => row()) });
    assert.equal(state.events.length, 50);
  });

  it("links tasks to the student's own goals only", async () => {
    const { db, state } = createFakeDb();
    const [event] = await createPlannerEvents(db, USER_ID, { events: [row({ goalId: OWN_GOAL_ID })] });
    assert.equal(event.goalId, OWN_GOAL_ID);

    await assert.rejects(
      createPlannerEvents(db, USER_ID, { events: [row(), row({ goalId: OTHER_GOAL_ID })] }),
      ValidationError,
    );
    assert.equal(state.events.length, 1, "only the first, valid request saved anything");
  });

  it("saves none of the week if the database fails partway through", async () => {
    const { db, state } = createFakeDb({ failOnCreate: 2 });
    await assert.rejects(createPlannerEvents(db, USER_ID, { events: [row(), row(), row()] }), /database went away/);
    assert.equal(state.events.length, 0);
  });

  it("rejects an unknown user", async () => {
    const { db } = createFakeDb();
    await assert.rejects(
      createPlannerEvents(db, "44444444-4444-4444-8444-444444444444", { events: [row()] }),
      NotFoundError,
    );
  });
});
