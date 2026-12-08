import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_DESKTOP_ALERTS,
  describeReminder,
  desktopAlerts,
  desktopStatus,
  newReminders,
  type ReminderLike,
} from "./reminderAlerts.ts";

// How reminders reach the student: Kadence's list and, optionally, desktop pop-ups (issue #13).

const TODAY = "2026-11-16";
const reminder = (id: string, fields: Partial<ReminderLike> = {}): ReminderLike => ({
  id,
  type: "DEADLINE",
  readAt: null,
  task: { title: `Task ${id}`, dueDate: "2026-11-17" },
  plannerEvent: null,
  ...fields,
});

describe("describeReminder", () => {
  it("words deadlines, upcoming tasks, events and routine reminders", () => {
    assert.deepEqual(describeReminder(reminder("a"), TODAY), { title: "Task a", detail: "Deadline: Task a is due tomorrow." });
    assert.equal(
      describeReminder(reminder("b", { type: "UPCOMING_TASK", task: { title: "Essay", dueDate: TODAY } }), TODAY).detail,
      "Essay is due today.",
    );
    assert.deepEqual(
      describeReminder(reminder("c", { type: "UPCOMING_TASK", task: null, plannerEvent: { title: "Chem lecture", startHour: 14 } }), TODAY),
      { title: "Chem lecture", detail: "Starts at 2:00 PM today." },
    );
    assert.equal(describeReminder(reminder("d", { type: "DAILY_PLANNING", task: null }), TODAY).title, "Plan your day");
    assert.equal(describeReminder(reminder("e", { type: "WEEKLY_REVIEW", task: null }), TODAY).title, "Weekly review");
  });
});

describe("newReminders", () => {
  it("doesn't replay reminders that were already there when Kadence opened", () => {
    assert.deepEqual(newReminders([reminder("a"), reminder("b")], null), []);
  });

  it("finds unread reminders that arrived since the last check", () => {
    const feed = [reminder("c"), reminder("b"), reminder("a")];
    assert.deepEqual(newReminders(feed, new Set(["a", "b"])).map((item) => item.id), ["c"]);
  });

  it("skips reminders the student already read", () => {
    assert.deepEqual(newReminders([reminder("c", { readAt: "2026-11-16T10:00:00.000Z" })], new Set()), []);
  });
});

describe("desktopAlerts", () => {
  it("shows one pop-up per new reminder, oldest first", () => {
    // The feed is newest first.
    const alerts = desktopAlerts([reminder("late"), reminder("early")], TODAY);
    assert.deepEqual(alerts.map((alert) => alert.tag), ["early", "late"]);
    assert.equal(alerts[0].body, "Deadline: Task early is due tomorrow.");
  });

  it("caps the pop-ups and sums up the rest in one", () => {
    const fresh = ["f", "e", "d", "c", "b", "a"].map((id) => reminder(id));
    const alerts = desktopAlerts(fresh, TODAY);
    assert.equal(alerts.length, MAX_DESKTOP_ALERTS + 1);
    assert.deepEqual(alerts.slice(0, MAX_DESKTOP_ALERTS).map((alert) => alert.tag), ["a", "b", "c"]);
    assert.equal(alerts[MAX_DESKTOP_ALERTS].body, "3 more reminders in Kadence.");
    assert.equal(alerts[MAX_DESKTOP_ALERTS].reminder, null);
  });

  it("shows nothing when nothing is new", () => {
    assert.deepEqual(desktopAlerts([], TODAY), []);
  });
});

describe("desktopStatus", () => {
  it("explains each state of the browser's permission", () => {
    assert.match(desktopStatus(false, "default"), /notification list/);
    assert.match(desktopStatus(true, "default"), /ask for permission/);
    assert.match(desktopStatus(true, "granted"), /pop up on your desktop/);
    assert.match(desktopStatus(true, "denied"), /blocking/);
    assert.match(desktopStatus(false, "unsupported"), /can't show desktop notifications/);
  });
});
