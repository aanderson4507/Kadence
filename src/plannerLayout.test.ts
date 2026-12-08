import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SCROLL_HOUR, hourLabel, initialScrollHour, layoutDay, type Timed } from "./plannerLayout.ts";

// Drawing tasks on the Visual Planner's grid: to scale, and never hidden behind each other.

const task = (id: string, startHour: number, duration = 1): Timed => ({ id, startHour, duration });

/** id -> "column/columns", easy to read in assertions. */
function columns(items: Timed[]) {
  return Object.fromEntries(layoutDay(items).map(({ item, column, columns: count }) => [item.id, `${column}/${count}`]));
}

describe("layoutDay", () => {
  it("gives tasks that don't overlap the full width", () => {
    assert.deepEqual(columns([task("lecture", 9), task("lab", 11, 2), task("gym", 18)]), {
      lecture: "0/1",
      lab: "0/1",
      gym: "0/1",
    });
  });

  it("puts two tasks at the same time side by side, so neither is hidden", () => {
    assert.deepEqual(columns([task("lecture", 9), task("office hours", 9)]), {
      lecture: "0/2",
      "office hours": "1/2",
    });
  });

  it("puts a task that starts during a longer one beside it", () => {
    assert.deepEqual(columns([task("study block", 13, 3), task("call", 14)]), {
      "study block": "0/2",
      call: "1/2",
    });
  });

  it("lets a task that starts as another ends use the full width", () => {
    assert.deepEqual(columns([task("lecture", 9, 2), task("lab", 11)]), { lecture: "0/1", lab: "0/1" });
  });

  it("reuses a column once it's free, keeping the group as narrow as possible", () => {
    // 9-12 overlaps 10-11 and 11-12; 10-11 and 11-12 can share the second column.
    assert.deepEqual(columns([task("long", 9, 3), task("a", 10), task("b", 11)]), {
      long: "0/2",
      a: "1/2",
      b: "1/2",
    });
  });

  it("sizes a group by its busiest moment", () => {
    assert.deepEqual(columns([task("a", 9, 2), task("b", 9), task("c", 10), task("d", 10)]), {
      a: "0/3",
      b: "1/3",
      c: "1/3",
      d: "2/3",
    });
  });

  it("keeps separate groups independent", () => {
    const placed = columns([task("a", 8), task("b", 8), task("c", 15)]);
    assert.deepEqual(placed, { a: "0/2", b: "1/2", c: "0/1" });
  });

  it("never lets two blocks in the same column overlap", () => {
    const day = [task("a", 8, 4), task("b", 9, 2), task("c", 10), task("d", 11, 3), task("e", 12), task("f", 12, 2), task("g", 20)];
    const placed = layoutDay(day);
    for (const first of placed) {
      for (const second of placed) {
        if (first === second || first.column !== second.column) continue;
        const overlap =
          first.item.startHour < second.item.startHour + second.item.duration &&
          second.item.startHour < first.item.startHour + first.item.duration;
        assert.ok(!overlap, `${first.item.id} and ${second.item.id} share column ${first.column}`);
      }
    }
    assert.equal(placed.length, day.length);
  });

  it("gives the same layout whatever order the tasks arrive in", () => {
    const day = [task("a", 9), task("b", 9), task("c", 9, 2)];
    assert.deepEqual(columns(day), columns([...day].reverse()));
  });

  it("handles an empty day", () => {
    assert.deepEqual(layoutDay([]), []);
  });
});

describe("initialScrollHour", () => {
  it("opens at the morning", () => {
    assert.equal(initialScrollHour([task("lecture", 9)]), DEFAULT_SCROLL_HOUR);
    assert.equal(initialScrollHour([]), DEFAULT_SCROLL_HOUR);
  });

  it("opens earlier when something is planned before the morning", () => {
    assert.equal(initialScrollHour([task("run", 5), task("lecture", 9)]), 5);
  });
});

describe("hourLabel", () => {
  it("labels the hours of the grid", () => {
    assert.deepEqual([0, 9, 12, 18].map(hourLabel), ["12 AM", "9 AM", "12 PM", "6 PM"]);
  });
});
