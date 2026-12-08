// How reminders reach the student (user story 2.6, issue #13): always in Kadence's notification
// list, and optionally as desktop notifications from the browser while Kadence is open. These
// rules are free of the browser so they are unit-tested directly (reminderAlerts.test.ts).

import { addDaysToKey } from "./taskPriority";

export type ReminderLike = {
  id: string;
  type: string;
  readAt: string | null;
  task: { title: string; dueDate: string | null } | null;
  plannerEvent: { title: string; startHour: number } | null;
};

/** Where the "Desktop notifications" choice is kept: it belongs to this browser, not the account. */
export const DESKTOP_NOTIFICATIONS_KEY = "kadence-desktop-notifications";

/** At most this many pop-ups at once; the rest are summed up in one more. */
export const MAX_DESKTOP_ALERTS = 3;

/** The words shown for a reminder, in the notification list and in desktop pop-ups. */
export function describeReminder(notification: ReminderLike, today: string): { title: string; detail: string } {
  const { task, plannerEvent } = notification;
  switch (notification.type) {
    case "DAILY_PLANNING":
      return { title: "Plan your day", detail: "Take a minute to look over today's tasks and planner." };
    case "WEEKLY_REVIEW":
      return { title: "Weekly review", detail: "It's time to review what you finished this week." };
    case "DEADLINE":
    case "UPCOMING_TASK":
      if (task) {
        const due = task.dueDate ?? "";
        const when =
          due === today
            ? "is due today"
            : due < today
              ? "was due earlier"
              : due === addDaysToKey(today, 1)
                ? "is due tomorrow"
                : `is due ${new Date(`${due}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}`;
        return { title: task.title, detail: `${notification.type === "DEADLINE" ? "Deadline: " : ""}${task.title} ${when}.` };
      }
      if (plannerEvent) {
        const hour = plannerEvent.startHour;
        return {
          title: plannerEvent.title,
          detail: `Starts at ${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"} today.`,
        };
      }
      return { title: "Reminder", detail: "Something on your list needs attention." };
    default:
      return { title: "Reminder", detail: "Something on your list needs attention." };
  }
}

/**
 * Reminders that just arrived: unread and not seen before. `seen` is null until the first check,
 * which only records what is already there, so opening Kadence doesn't replay old reminders.
 */
export function newReminders<Reminder extends ReminderLike>(
  notifications: Reminder[],
  seen: ReadonlySet<string> | null,
): Reminder[] {
  if (seen === null) return [];
  return notifications.filter((item) => !item.readAt && !seen.has(item.id));
}

export type DesktopAlert = { tag: string; title: string; body: string; reminder: ReminderLike | null };

/** The pop-ups to show for newly arrived reminders, oldest first, capped at MAX_DESKTOP_ALERTS. */
export function desktopAlerts(fresh: ReminderLike[], today: string): DesktopAlert[] {
  // The feed lists newest first; show them in the order they happened.
  const ordered = [...fresh].reverse();
  const shown: DesktopAlert[] = ordered.slice(0, MAX_DESKTOP_ALERTS).map((reminder) => {
    const text = describeReminder(reminder, today);
    return { tag: reminder.id, title: text.title, body: text.detail, reminder };
  });
  const extra = ordered.length - shown.length;
  if (extra > 0) {
    shown.push({
      tag: "kadence-more-reminders",
      title: "Kadence",
      body: `${extra} more ${extra === 1 ? "reminder" : "reminders"} in Kadence.`,
      reminder: null,
    });
  }
  return shown;
}

export type DesktopPermission = "default" | "granted" | "denied" | "unsupported";

/** What the Settings page says about desktop notifications on this browser. */
export function desktopStatus(enabled: boolean, permission: DesktopPermission): string {
  if (permission === "unsupported") return "This browser can't show desktop notifications. Reminders still appear in Kadence.";
  if (permission === "denied") {
    return "Your browser is blocking notifications from Kadence. Allow them in the browser's site settings, then turn this on.";
  }
  if (!enabled) return "Reminders appear in Kadence's notification list.";
  if (permission === "granted") return "Reminders also pop up on your desktop while Kadence is open in a tab.";
  return "Your browser will ask for permission first.";
}

// --- Per-task reminder choices (issue #4) ----------------------------------------------------

/** Reminders-per-day a student can pick for one task; null means "use the priority's rule". */
export const TASK_REMINDER_LEVELS = [0, 1, 2, 3, 4, 6, 8] as const;

export function taskReminderLabel(count: number | null): string {
  if (count === null) return "Priority default";
  return count === 0 ? "No reminders" : `${count} ${count === 1 ? "reminder" : "reminders"} a day`;
}

/** The value of a reminders <select>: "" for the priority default, otherwise the number. */
export function parseReminderChoice(value: string): number | null {
  if (value === "") return null;
  const count = Number(value);
  return Number.isInteger(count) && count >= 0 && count <= 24 ? count : null;
}

// --- When to check for reminders next (issue #4) ---------------------------------------------

/** Fallback check interval, also the longest the app waits between checks. */
export const REMINDER_CHECK_MS = 5 * 60 * 1000;
/** Check slightly after a reminder's time so the server already counts it as due. */
export const REMINDER_CHECK_SLACK_MS = 1000;

/**
 * Milliseconds until the app should next ask the server for reminders: right when the next one is
 * due (plus a second), but never later than the regular 5-minute check and never in a tight loop.
 */
export function nextReminderCheckDelay(nextReminderAt: string | null | undefined, now: number): number {
  if (!nextReminderAt) return REMINDER_CHECK_MS;
  const due = Date.parse(nextReminderAt);
  if (Number.isNaN(due)) return REMINDER_CHECK_MS;
  return Math.min(REMINDER_CHECK_MS, Math.max(REMINDER_CHECK_SLACK_MS, due - now + REMINDER_CHECK_SLACK_MS));
}
