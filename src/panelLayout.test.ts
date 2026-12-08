import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  equalPanelSizes,
  keyboardResizeChange,
  minimumPanelSize,
  MINIMUM_PANEL_WIDTH,
  panelGridColumns,
  panelGridWidth,
  panelSharePercent,
  panelSize,
  pointerResizeChange,
  removePanelSize,
  resizePanelPair,
} from "./panelLayout";

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);

describe("panelSize", () => {
  it("defaults missing or invalid sizes to an equal share", () => {
    assert.equal(panelSize({}, "To do"), 1);
    assert.equal(panelSize({ "To do": 0 }, "To do"), 1);
    assert.equal(panelSize({ "To do": -2 }, "To do"), 1);
    assert.equal(panelSize({ "To do": Number.NaN }, "To do"), 1);
    assert.equal(panelSize({ "To do": 1.4 }, "To do"), 1.4);
  });
});

describe("minimumPanelSize", () => {
  it("keeps a panel at least the minimum width in pixels", () => {
    // 1600px container, pair weight 2 → 320px is a fifth of the container → 0.4 of the weight.
    close(minimumPanelSize(2, 1600), 0.4);
  });

  it("never asks for more than half the pair when the container is narrow", () => {
    assert.equal(minimumPanelSize(2, 400), 1);
    assert.equal(minimumPanelSize(2, MINIMUM_PANEL_WIDTH * 2), 1);
  });
});

describe("resizePanelPair", () => {
  it("moves weight from one panel to its neighbour and keeps the total", () => {
    const sizes = resizePanelPair(1, 1, 0.3, 1600);
    close(sizes.left, 1.3);
    close(sizes.right, 0.7);
  });

  it("stops each panel at the minimum width", () => {
    const grown = resizePanelPair(1, 1, 5, 1600);
    close(grown.right, 0.4);
    close(grown.left, 1.6);
    const shrunk = resizePanelPair(1, 1, -5, 1600);
    close(shrunk.left, 0.4);
    close(shrunk.right, 1.6);
  });

  it("does not move the divider when there is no room to spare", () => {
    assert.deepEqual(resizePanelPair(1, 1, 0.5, 500), { left: 1, right: 1 });
  });
});

describe("resize input", () => {
  it("converts pointer movement into weight", () => {
    close(pointerResizeChange(160, 2, 1600), 0.2);
    assert.equal(pointerResizeChange(160, 2, 0), 0);
  });

  it("moves 5% of the pair per arrow key and ignores other keys", () => {
    close(keyboardResizeChange("ArrowRight", 2)!, 0.1);
    close(keyboardResizeChange("ArrowLeft", 2)!, -0.1);
    assert.equal(keyboardResizeChange("ArrowUp", 2), null);
    assert.equal(keyboardResizeChange("Enter", 2), null);
  });
});

describe("equalPanelSizes and removePanelSize", () => {
  it("resets every open panel to the same width", () => {
    assert.deepEqual(equalPanelSizes(["To do", "Goals"]), { "To do": 1, Goals: 1 });
  });

  it("forgets a closed panel's size so the rest share its space", () => {
    const sizes = { "To do": 1.6, Goals: 0.4, Planner: 1 };
    assert.deepEqual(removePanelSize(sizes, "Goals"), { "To do": 1.6, Planner: 1 });
    assert.deepEqual(sizes, { "To do": 1.6, Goals: 0.4, Planner: 1 });
    assert.deepEqual(removePanelSize(sizes, "Missing"), sizes);
  });
});

describe("panel grid", () => {
  it("gives split panels a minimum width with resizers between them", () => {
    assert.equal(
      panelGridColumns(["To do", "Goals", "Planner"], { "To do": 1.5 }, true),
      "minmax(320px, 1.5fr) 12px minmax(320px, 1fr) 12px minmax(320px, 1fr)",
    );
  });

  it("lets a single view fill the space with no minimum", () => {
    assert.equal(panelGridColumns(["To do"], {}, false), "minmax(0, 1fr)");
  });

  it("makes the grid wide enough for every panel's minimum, scrolling if needed", () => {
    assert.equal(panelGridWidth(3, true), "max(100%, calc(984px + 15vw))");
    assert.equal(panelGridWidth(1, false), "100%");
  });

  it("reports the divider position as a percentage", () => {
    assert.equal(panelSharePercent(1, 1), 50);
    assert.equal(panelSharePercent(1.5, 0.5), 75);
    assert.equal(panelSharePercent(0, 0), 50);
  });
});
