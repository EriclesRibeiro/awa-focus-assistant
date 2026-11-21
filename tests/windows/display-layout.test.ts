import { describe, expect, it } from 'vitest';
import {
  computeBarBounds,
  computeSettingsBounds,
  DEFAULT_BAR_LAYOUT,
  diffDisplays,
  sortDisplays,
} from '@main/windows/display-layout';
import { display } from './helpers/fakes';

describe('display layout', () => {
  it('centers the compact bar 20 DIP below the work area', () => {
    expect(computeBarBounds(display('1'), false)).toEqual({
      x: 730,
      y: 20,
      width: 460,
      height: 56,
    });
  });

  it('expands to 584 DIP and clamps at the bottom of the work area', () => {
    expect(computeBarBounds(display('1'), true)).toEqual({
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
        true,
      ).height,
    ).toBe(580);
  });

  it('uses the available height when the work area is too small', () => {
    const bounds = computeBarBounds(
      display('small', {
        workArea: { x: 100, y: 50, width: 300, height: 280 },
      }),
      true,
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
      false,
      { ...DEFAULT_BAR_LAYOUT, width: 460, compactHeight: 64, topOffset: 30 },
    );

    expect(bounds).toEqual({ x: 0, y: 30, width: 320, height: 64 });
  });

  it('keeps the bar centered 20 DIP below work areas with the taskbar on each edge', () => {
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
        computeBarBounds(display(item.label, { workArea: item.workArea }), false),
        item.label,
      ).toEqual(item.expected);
    }
  });

  it('positions Settings centered below the bar with an 8 DIP gap', () => {
    expect(computeSettingsBounds(display('1'), 520, 600)).toEqual({
      x: 700,
      y: 84,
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
