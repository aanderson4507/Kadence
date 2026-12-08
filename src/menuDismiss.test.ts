import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MENU_ROOT_ATTRIBUTE, shouldDismissMenu } from "./menuDismiss";

/** A minimal stand-in for a DOM element: `closest` walks up the parents like the browser's. */
type FakeElement = { parent: FakeElement | null; isMenuRoot: boolean; closest: (selector: string) => FakeElement | null };

function element(parent: FakeElement | null = null, isMenuRoot = false): FakeElement {
  const self: FakeElement = {
    parent,
    isMenuRoot,
    closest(selector) {
      assert.equal(selector, `[${MENU_ROOT_ATTRIBUTE}]`);
      for (let node: FakeElement | null = self; node; node = node.parent) {
        if (node.isMenuRoot) return node;
      }
      return null;
    },
  };
  return self;
}

// <body>
//   <div data-menu-root>            (the "More" dropdown wrapper)
//     <button>More ▾</button>
//     <div role="menu"><button>Breakdown</button></div>
//   </div>
//   <main><button>A task</button></main>
// </body>
const body = element();
const moreRoot = element(body, true);
const moreToggle = element(moreRoot);
const moreItem = element(element(moreRoot));
const pageButton = element(element(body));

describe("shouldDismissMenu", () => {
  it("closes the menu on Escape", () => {
    assert.equal(shouldDismissMenu({ type: "keydown", key: "Escape", target: moreItem }), true);
  });

  it("ignores other keys", () => {
    for (const key of ["Enter", " ", "Tab", "ArrowDown", "a"]) {
      assert.equal(shouldDismissMenu({ type: "keydown", key, target: moreItem }), false, key);
    }
  });

  it("closes the menu on a press outside it", () => {
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: pageButton }), true);
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: body }), true);
  });

  it("leaves the menu open for presses inside it, so its items can be chosen", () => {
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: moreItem }), false);
  });

  it("leaves the toggle button to close the menu itself, so it doesn't close and reopen", () => {
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: moreToggle }), false);
  });

  it("treats a press on something that isn't an element as outside", () => {
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: {} }), true);
    assert.equal(shouldDismissMenu({ type: "pointerdown", target: null }), true);
  });

  it("ignores unrelated events", () => {
    assert.equal(shouldDismissMenu({ type: "pointermove", target: pageButton }), false);
    assert.equal(shouldDismissMenu({ type: "keyup", key: "Escape", target: pageButton }), false);
  });
});
