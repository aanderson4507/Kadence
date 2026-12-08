// The planner's priority filter (user story: show only the priority levels I choose). Kept free of
// React and the browser so the rules are unit-tested directly (priorityFilter.test.ts).

import { PRIORITY_LEVELS, type Priority } from "./taskPriority";

/**
 * Reads the filter this browser saved. Anything missing or unreadable shows every priority, the
 * default. Levels come back in priority order, each once.
 */
export function parseSavedFilter(saved: string | null): Priority[] {
  try {
    const value: unknown = JSON.parse(saved ?? "null");
    if (Array.isArray(value) && value.every((item) => PRIORITY_LEVELS.includes(item as Priority))) {
      return PRIORITY_LEVELS.filter((level) => value.includes(level));
    }
  } catch {
    // Corrupt: fall through to the default.
  }
  return [...PRIORITY_LEVELS];
}

/** Checks or unchecks one level. */
export function togglePriority(visible: Priority[], priority: Priority): Priority[] {
  return visible.includes(priority)
    ? visible.filter((item) => item !== priority)
    : PRIORITY_LEVELS.filter((level) => level === priority || visible.includes(level));
}

/** The items on the shown dates, split into those the filter shows and how many it hides. */
export function applyPriorityFilter<Item extends { date: string; priority: Priority }>(
  items: Item[],
  visible: Priority[],
  dates: ReadonlySet<string>,
): { shown: Item[]; hiddenCount: number } {
  const onDates = items.filter((item) => dates.has(item.date));
  const shown = onDates.filter((item) => visible.includes(item.priority));
  return { shown, hiddenCount: onDates.length - shown.length };
}

/** The dropdown button's text. */
export function filterLabel(visible: Priority[]): string {
  if (visible.length === PRIORITY_LEVELS.length) return "All priorities";
  if (visible.length === 0) return "No priorities";
  if (visible.length === 1) return `${visible[0]} only`;
  return `${visible.length} priorities`;
}
