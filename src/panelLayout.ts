// Pure sizing math for the split-view panels. Sizes are flex weights (grid `fr` units), not pixels.

export const MINIMUM_PANEL_WIDTH = 320;
export const PANEL_RESIZER_WIDTH = 12;
export const KEYBOARD_RESIZE_STEP = 0.05;

export type PanelSizes = Record<string, number>;

export function panelSize(sizes: PanelSizes, label: string): number {
  const size = sizes[label];
  return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 1;
}

/** Smallest weight one of two neighbouring panels may have so it stays at least MINIMUM_PANEL_WIDTH wide. */
export function minimumPanelSize(totalSize: number, containerWidth: number): number {
  const width = Math.max(containerWidth, MINIMUM_PANEL_WIDTH * 2);
  return Math.min(totalSize / 2, (MINIMUM_PANEL_WIDTH / width) * totalSize);
}

/** Moves the divider between two panels; the pair keeps its combined weight and both stay above the minimum. */
export function resizePanelPair(
  leftSize: number,
  rightSize: number,
  leftChange: number,
  containerWidth: number,
): { left: number; right: number } {
  const totalSize = leftSize + rightSize;
  const minimumSize = minimumPanelSize(totalSize, containerWidth);
  const left = Math.min(totalSize - minimumSize, Math.max(minimumSize, leftSize + leftChange));
  return { left, right: totalSize - left };
}

/** Weight change for a pointer that moved `pixels` across a container `containerWidth` wide. */
export function pointerResizeChange(pixels: number, totalSize: number, containerWidth: number): number {
  return containerWidth > 0 ? (pixels / containerWidth) * totalSize : 0;
}

/** Weight change for an arrow key press, or null for any other key. */
export function keyboardResizeChange(key: string, totalSize: number): number | null {
  if (key === "ArrowRight") return totalSize * KEYBOARD_RESIZE_STEP;
  if (key === "ArrowLeft") return -totalSize * KEYBOARD_RESIZE_STEP;
  return null;
}

/** Gives every open panel the same weight again. */
export function equalPanelSizes(labels: string[]): PanelSizes {
  return Object.fromEntries(labels.map((label) => [label, 1]));
}

/** Drops the weight of a closed panel so the remaining panels share its space. */
export function removePanelSize(sizes: PanelSizes, label: string): PanelSizes {
  const { [label]: _removed, ...rest } = sizes;
  return rest;
}

export function panelGridColumns(labels: string[], sizes: PanelSizes, split: boolean): string {
  return labels
    .flatMap((label, index) => [
      `minmax(${split ? `${MINIMUM_PANEL_WIDTH}px` : "0"}, ${panelSize(sizes, label)}fr)`,
      ...(index < labels.length - 1 ? [`${PANEL_RESIZER_WIDTH}px`] : []),
    ])
    .join(" ");
}

export function panelGridWidth(panelCount: number, split: boolean): string {
  if (!split) return "100%";
  const minimum = MINIMUM_PANEL_WIDTH * panelCount + PANEL_RESIZER_WIDTH * Math.max(0, panelCount - 1);
  return `max(100%, calc(${minimum}px + 15vw))`;
}

/** Share of the pair the left panel takes, as a whole percentage for aria-valuenow. */
export function panelSharePercent(leftSize: number, rightSize: number): number {
  const total = leftSize + rightSize;
  return total > 0 ? Math.round((leftSize / total) * 100) : 50;
}
