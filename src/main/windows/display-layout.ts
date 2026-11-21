import type { DisplayInfo, WindowBounds } from '@shared/domain/window';

export interface BarLayoutConfig {
  width: number;
  compactHeight: number;
  expandedHeight: number;
  minExpandedHeight: number;
  topOffset: number;
}

export const DEFAULT_BAR_LAYOUT: BarLayoutConfig = {
  width: 460,
  compactHeight: 56,
  expandedHeight: 584,
  minExpandedHeight: 264,
  topOffset: 20,
};

export const SETTINGS_GAP_DIP = 8;

export function computeBarBounds(
  display: DisplayInfo,
  expanded: boolean,
  config: BarLayoutConfig = DEFAULT_BAR_LAYOUT,
): WindowBounds {
  const { workArea } = display;
  const width = Math.max(1, Math.min(config.width, workArea.width));
  const x = workArea.x + Math.floor((workArea.width - width) / 2);
  const y = workArea.y + config.topOffset;
  const maxHeight = Math.max(1, workArea.height - config.topOffset);

  let height: number;
  if (!expanded) {
    height = Math.min(config.compactHeight, maxHeight);
  } else if (maxHeight < config.minExpandedHeight + config.topOffset) {
    height = maxHeight;
  } else {
    height = Math.min(Math.max(config.expandedHeight, config.minExpandedHeight), maxHeight);
  }

  return { x, y, width, height };
}

export function computeSettingsBounds(
  display: DisplayInfo,
  settingsWidth: number,
  settingsHeight: number,
  config: BarLayoutConfig = DEFAULT_BAR_LAYOUT,
): WindowBounds {
  const { workArea } = display;
  const width = Math.max(1, Math.min(settingsWidth, workArea.width));
  const height = Math.max(1, Math.min(settingsHeight, workArea.height));
  const bar = computeBarBounds(display, false, config);
  const maxX = workArea.x + workArea.width - width;
  const x = Math.min(
    Math.max(workArea.x + Math.floor((workArea.width - width) / 2), workArea.x),
    Math.max(workArea.x, maxX),
  );
  const maxY = workArea.y + workArea.height - height;
  const belowBar = bar.y + bar.height + SETTINGS_GAP_DIP;
  const y = Math.min(Math.max(belowBar, workArea.y), Math.max(workArea.y, maxY));

  return { x, y, width, height };
}

export function sortDisplays(displays: readonly DisplayInfo[]): DisplayInfo[] {
  return [...displays].sort((left, right) => {
    if (left.primary !== right.primary) {
      return left.primary ? -1 : 1;
    }
    if (left.workArea.y !== right.workArea.y) {
      return left.workArea.y - right.workArea.y;
    }
    if (left.workArea.x !== right.workArea.x) {
      return left.workArea.x - right.workArea.x;
    }
    return left.id.localeCompare(right.id);
  });
}

export interface DisplayDiff {
  added: DisplayInfo[];
  removed: DisplayInfo[];
  changed: DisplayInfo[];
}

export function diffDisplays(
  current: readonly DisplayInfo[],
  next: readonly DisplayInfo[],
): DisplayDiff {
  const currentById = new Map(current.map((display) => [display.id, display]));
  const nextById = new Map(next.map((display) => [display.id, display]));

  return {
    added: next.filter((display) => !currentById.has(display.id)),
    removed: current.filter((display) => !nextById.has(display.id)),
    changed: next.filter((display) => {
      const previous = currentById.get(display.id);
      return previous !== undefined && !sameDisplay(previous, display);
    }),
  };
}

function sameDisplay(left: DisplayInfo, right: DisplayInfo): boolean {
  return (
    left.primary === right.primary &&
    left.scaleFactor === right.scaleFactor &&
    left.workArea.x === right.workArea.x &&
    left.workArea.y === right.workArea.y &&
    left.workArea.width === right.workArea.width &&
    left.workArea.height === right.workArea.height
  );
}
