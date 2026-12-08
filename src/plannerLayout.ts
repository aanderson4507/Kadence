// How tasks are drawn on the Visual Planner's calendar grid (user story: add and manage tasks
// visually). Kept free of React and the browser so the rules are unit-tested directly
// (plannerLayout.test.ts).
//
//   - A block's top is its start time and its height is its duration, so long tasks look long.
//   - Tasks whose times overlap share the day's width side by side, so none is hidden behind
//     another and every one can be clicked.

/** Pixels per hour on the grid; the component passes it to the CSS as --planner-hour-height. */
export const HOUR_HEIGHT = 40;

/** Where the grid scrolls to when nothing is planned earlier. */
export const DEFAULT_SCROLL_HOUR = 7;

export type Timed = { id: string; startHour: number; duration: number };

export type PlacedBlock<Item extends Timed> = {
  item: Item;
  /** 0-based column inside its group of overlapping tasks. */
  column: number;
  /** How many columns that group needs. */
  columns: number;
};

const endOf = (item: Timed) => Math.min(24, item.startHour + Math.max(1, item.duration));

/**
 * Places one day's tasks. Tasks are grouped with everything they overlap, directly or through
 * another task; each group is split into just enough columns that no two tasks in a column
 * overlap, and each task takes the leftmost column free at its start time.
 */
export function layoutDay<Item extends Timed>(items: Item[]): PlacedBlock<Item>[] {
  const ordered = [...items].sort(
    (a, b) => a.startHour - b.startHour || endOf(b) - endOf(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const placed: PlacedBlock<Item>[] = [];
  let group: PlacedBlock<Item>[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -1;

  const closeGroup = () => {
    for (const block of group) block.columns = columnEnds.length;
    group = [];
    columnEnds = [];
  };

  for (const item of ordered) {
    if (item.startHour >= groupEnd) closeGroup();
    let column = columnEnds.findIndex((end) => end <= item.startHour);
    if (column === -1) column = columnEnds.length;
    columnEnds[column] = endOf(item);
    const block = { item, column, columns: 1 };
    group.push(block);
    placed.push(block);
    groupEnd = Math.max(groupEnd, endOf(item));
  }
  closeGroup();
  return placed;
}

/** The hour the grid opens at: the morning, or earlier if something is planned before then. */
export function initialScrollHour(items: Pick<Timed, "startHour">[]): number {
  const earliest = Math.min(DEFAULT_SCROLL_HOUR, ...items.map((item) => item.startHour));
  return Math.max(0, earliest);
}

/** "12 AM", "9 AM", "12 PM", "6 PM". */
export function hourLabel(hour: number): string {
  return `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
}
