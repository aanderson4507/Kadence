// Open menus and popovers on the main screen (More, Notifications, Profile) close when the
// student presses Escape or clicks anywhere outside them (issue #6: keep the main screen simple,
// with advanced options out of the way until they're needed).
//
// A menu's toggle button and its popup are marked with this attribute. Clicks inside a marked
// element are left to the menu itself, so clicking the toggle still closes it (instead of the
// outside-click closing it and the toggle reopening it) and choosing an item still works.
export const MENU_ROOT_ATTRIBUTE = "data-menu-root";

type ClosestTarget = { closest?: (selector: string) => unknown };

export type DismissEvent = {
  type: string;
  key?: string;
  target: unknown;
};

/** True when the event should close the open menu: Escape, or a press outside every menu root. */
export function shouldDismissMenu(event: DismissEvent): boolean {
  if (event.type === "keydown") return event.key === "Escape";
  if (event.type !== "pointerdown") return false;
  const target = event.target as ClosestTarget | null;
  // Anything that isn't an element (the document itself, a removed node) counts as outside.
  if (!target || typeof target.closest !== "function") return true;
  return !target.closest(`[${MENU_ROOT_ATTRIBUTE}]`);
}
