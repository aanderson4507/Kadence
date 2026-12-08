// Weekly review (issue #5): the "week at a glance" bar and which visuals each setting shows.

export type Visualization = "CHARTS" | "PROGRESS_BARS" | "PERCENTAGES";

export type WeekSegment = {
  key: "completed" | "pending" | "overdue";
  label: string;
  count: number;
  /** Whole percent of the week's tasks. All segments add up to exactly 100 (or 0 for an empty week). */
  percent: number;
};

/**
 * Splits the week's tasks into completed / still to do / overdue shares for the stacked bar.
 * Uses largest-remainder rounding, so the segments always add to 100% and fill the bar.
 */
export function weekSegments(completed: number, pending: number, overdue: number): WeekSegment[] {
  const segments: Omit<WeekSegment, "percent">[] = [
    { key: "completed", label: "Completed", count: Math.max(0, completed) },
    { key: "pending", label: "Still to do", count: Math.max(0, pending) },
    { key: "overdue", label: "Overdue", count: Math.max(0, overdue) },
  ];
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  if (total === 0) return segments.map((segment) => ({ ...segment, percent: 0 }));

  const exact = segments.map((segment) => (segment.count / total) * 100);
  const percents = exact.map(Math.floor);
  let remaining = 100 - percents.reduce((sum, value) => sum + value, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (remaining === 0) break;
    percents[index] += 1;
    remaining -= 1;
  }
  return segments.map((segment, index) => ({ ...segment, percent: percents[index] }));
}

/** Plain-language summary of the stacked bar for screen readers. */
export function weekSegmentsSummary(segments: WeekSegment[]): string {
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  if (total === 0) return "No tasks this week.";
  return `${total} ${total === 1 ? "task" : "tasks"} this week: ${segments
    .map((segment) => `${segment.count} ${segment.label.toLowerCase()}`)
    .join(", ")}.`;
}

/**
 * Which visuals the review shows for Settings -> Progress visualization:
 *  - Charts: the week-at-a-glance bar, the completion bar and the daily chart.
 *  - Progress bars: the two bars, no daily chart.
 *  - Percentages: numbers only, with a percentage line instead of bars.
 */
export function reviewVisuals(visualization: Visualization) {
  return {
    weekBar: visualization !== "PERCENTAGES",
    progressBar: visualization !== "PERCENTAGES",
    dailyChart: visualization === "CHARTS",
    percentages: visualization === "PERCENTAGES",
  };
}
