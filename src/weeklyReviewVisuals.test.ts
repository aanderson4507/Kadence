import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reviewVisuals, weekSegments, weekSegmentsSummary } from "./weeklyReviewVisuals";

// Weekly review visuals (user story 1.4, issue #5).

const percents = (completed: number, pending: number, overdue: number) =>
  weekSegments(completed, pending, overdue).map((segment) => segment.percent);

describe("weekSegments", () => {
  it("splits the week into completed, still to do and overdue in that order", () => {
    assert.deepEqual(
      weekSegments(2, 1, 1).map(({ key, label, count, percent }) => [key, label, count, percent]),
      [
        ["completed", "Completed", 2, 50],
        ["pending", "Still to do", 1, 25],
        ["overdue", "Overdue", 1, 25],
      ],
    );
  });

  it("always adds up to exactly 100% when rounding", () => {
    assert.deepEqual(percents(1, 1, 1), [34, 33, 33]);
    assert.deepEqual(percents(1, 2, 4), [14, 29, 57]);
    for (const [c, p, o] of [[1, 1, 1], [2, 3, 7], [5, 0, 1], [1, 6, 0], [13, 7, 11]]) {
      assert.equal(percents(c, p, o).reduce((sum, value) => sum + value, 0), 100, `${c}/${p}/${o}`);
    }
  });

  it("gives an empty week 0% everywhere instead of dividing by zero", () => {
    assert.deepEqual(percents(0, 0, 0), [0, 0, 0]);
  });

  it("shows a fully finished week as 100% completed", () => {
    assert.deepEqual(percents(4, 0, 0), [100, 0, 0]);
  });

  it("treats negative counts as zero", () => {
    assert.deepEqual(percents(-1, 2, 2), [0, 50, 50]);
  });
});

describe("weekSegmentsSummary", () => {
  it("describes the bar in words for screen readers", () => {
    assert.equal(weekSegmentsSummary(weekSegments(2, 1, 1)), "4 tasks this week: 2 completed, 1 still to do, 1 overdue.");
    assert.equal(weekSegmentsSummary(weekSegments(1, 0, 0)), "1 task this week: 1 completed, 0 still to do, 0 overdue.");
    assert.equal(weekSegmentsSummary(weekSegments(0, 0, 0)), "No tasks this week.");
  });
});

describe("reviewVisuals", () => {
  it("shows every graphic for Charts", () => {
    assert.deepEqual(reviewVisuals("CHARTS"), { weekBar: true, progressBar: true, dailyChart: true, percentages: false });
  });

  it("shows the bars but not the daily chart for Progress bars", () => {
    assert.deepEqual(reviewVisuals("PROGRESS_BARS"), { weekBar: true, progressBar: true, dailyChart: false, percentages: false });
  });

  it("shows numbers instead of bars for Percentages", () => {
    assert.deepEqual(reviewVisuals("PERCENTAGES"), { weekBar: false, progressBar: false, dailyChart: false, percentages: true });
  });

  it("makes each setting look different", () => {
    const shown = (["CHARTS", "PROGRESS_BARS", "PERCENTAGES"] as const).map((value) => JSON.stringify(reviewVisuals(value)));
    assert.equal(new Set(shown).size, 3);
  });
});
