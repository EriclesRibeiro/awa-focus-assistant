import { describe, expect, it } from 'vitest';
import {
  computeBarBounds,
  computeSettingsBounds,
  DEFAULT_BAR_LAYOUT,
  diffDisplays,
  sortDisplays,
  type BarLayoutConfig,
} from '@main/windows/display-layout';
import { display } from './helpers/fakes';

const LEFT: BarLayoutConfig = { ...DEFAULT_BAR_LAYOUT, anchor: 'left' };
const RIGHT: BarLayoutConfig = { ...DEFAULT_BAR_LAYOUT, anchor: 'right' };

describe('display layout', () => {
  it('centers the signal 20 DIP below the work area', () => {
    expect(computeBarBounds(display('1'), 'signal')).toEqual({
      x: 730,
      y: 20,
      width: 460,
      height: 56,
    });
  });

  it('expands to 584 DIP and clamps at the bottom of the work area', () => {
    expect(computeBarBounds(display('1'), 'panel')).toEqual({
      x: 730,
      y: 20,
      width: 460,
      height: 584,
    });

    expect(
      computeBarBounds(
        display('1', {
          workArea: { x: 0, y: 0, width: 1920, height: 600 },
        }),
        'panel',
      ).height,
    ).toBe(580);
  });

  it('uses the available height when the work area is too small', () => {
    const bounds = computeBarBounds(
      display('small', {
        workArea: { x: 100, y: 50, width: 300, height: 280 },
      }),
      'panel',
    );

    expect(bounds).toEqual({
      x: 100,
      y: 70,
      width: 300,
      height: 260,
    });
  });

  it('respects custom layout values and a narrow work area', () => {
    const bounds = computeBarBounds(
      display('1', { workArea: { x: 0, y: 0, width: 320, height: 900 } }),
      'signal',
      { ...DEFAULT_BAR_LAYOUT, signalWidth: 460, signalHeight: 64, topOffset: 30 },
    );

    expect(bounds).toEqual({ x: 0, y: 30, width: 320, height: 64 });
  });

  it('keeps the bar centered when the taskbar is on each edge', () => {
    const cases = [
      {
        label: 'bottom',
        workArea: { x: 0, y: 0, width: 1920, height: 1040 },
        expected: { x: 730, y: 20, width: 460, height: 56 },
      },
      {
        label: 'top',
        workArea: { x: 0, y: 40, width: 1920, height: 1000 },
        expected: { x: 730, y: 60, width: 460, height: 56 },
      },
      {
        label: 'left',
        workArea: { x: 80, y: 0, width: 1840, height: 1040 },
        expected: { x: 770, y: 20, width: 460, height: 56 },
      },
      {
        label: 'right',
        workArea: { x: 0, y: 0, width: 1840, height: 1040 },
        expected: { x: 690, y: 20, width: 460, height: 56 },
      },
    ];

    for (const item of cases) {
      expect(
        computeBarBounds(display(item.label, { workArea: item.workArea }), 'signal'),
        item.label,
      ).toEqual(item.expected);
    }
  });

  it('turns the signal on its side when anchored to a side edge', () => {
    expect(computeBarBounds(display('1'), 'signal', LEFT)).toEqual({
      x: 4,
      y: 290,
      width: 56,
      height: 460,
    });

    expect(computeBarBounds(display('1'), 'panel', LEFT)).toEqual({
      x: 4,
      y: 228,
      width: 460,
      height: 584,
    });
  });

  it('keeps the panel unrotated on the right edge and clears the scrollbar', () => {
    expect(computeBarBounds(display('1'), 'signal', RIGHT)).toEqual({
      x: 1846,
      y: 290,
      width: 56,
      height: 460,
    });

    expect(computeBarBounds(display('1'), 'panel', RIGHT)).toEqual({
      x: 1442,
      y: 228,
      width: 460,
      height: 584,
    });
  });

  it('never leaves the work area when it is narrower than the panel', () => {
    const narrow = display('narrow', {
      workArea: { x: 0, y: 0, width: 300, height: 1040 },
    });

    const bounds = computeBarBounds(narrow, 'panel', RIGHT);

    expect(bounds.x).toBe(0);
    expect(bounds.width).toBe(300);
  });

  it('positions Settings centered below the bar with an 8 DIP gap', () => {
    expect(computeSettingsBounds(display('1'), 520, 600)).toEqual({
      x: 700,
      y: 84,
      width: 520,
      height: 600,
    });
  });

  it('centers Settings when the bar is anchored to a side edge', () => {
    expect(computeSettingsBounds(display('1'), 520, 600, LEFT)).toEqual({
      x: 700,
      y: 220,
      width: 520,
      height: 600,
    });
  });

  it('clamps Settings to a small work area', () => {
    expect(
      computeSettingsBounds(
        display('small', {
          workArea: { x: 100, y: 50, width: 800, height: 500 },
        }),
        520,
        600,
      ),
    ).toEqual({
      x: 240,
      y: 50,
      width: 520,
      height: 500,
    });
  });

  it('sorts primary first and then by geometry and id', () => {
    const displays = [
      display('b', {
        primary: false,
        workArea: { x: 200, y: 0, width: 1, height: 1 },
      }),
      display('a', {
        primary: false,
        workArea: { x: 100, y: 0, width: 1, height: 1 },
      }),
      display('p', {
        primary: true,
        workArea: { x: 300, y: 50, width: 1, height: 1 },
      }),
      display('top', {
        primary: false,
        workArea: { x: 0, y: -50, width: 1, height: 1 },
      }),
      display('a2', {
        primary: false,
        workArea: { x: 100, y: 0, width: 1, height: 1 },
      }),
    ];

    expect(sortDisplays(displays).map((item) => item.id)).toEqual(['p', 'top', 'a', 'a2', 'b']);
  });

  it('diffs added, removed and changed displays', () => {
    const current = [
      display('1'),
      display('2', { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }),
    ];
    const next = [
      display('1', {
        scaleFactor: 1.5,
        workArea: { x: 0, y: 0, width: 2560, height: 1400 },
      }),
      display('3'),
    ];

    const diff = diffDisplays(current, next);
    expect(diff.added.map((item) => item.id)).toEqual(['3']);
    expect(diff.removed.map((item) => item.id)).toEqual(['2']);
    expect(diff.changed.map((item) => item.id)).toEqual(['1']);
  });
});
