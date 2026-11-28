import type { DisplayInfo, WindowBounds } from '@shared/domain/window';

/** Estado geométrico da janela da barra. "Oculta" é visibilidade, não geometria. */
export type BarMode = 'signal' | 'panel';

/** Borda da tela onde a barra encosta. */
export type BarAnchor = 'top' | 'left' | 'right';

export interface BarLayoutConfig {
  anchor: BarAnchor;
  /** Sinal na âncora topo. Nas âncoras verticais, largura e altura são trocadas. */
  signalWidth: number;
  signalHeight: number;
  /** O painel não gira: mantém as mesmas dimensões em qualquer âncora. */
  panelWidth: number;
  panelHeight: number;
  minPanelHeight: number;
  /** Folga entre o topo da work area e a barra, na âncora topo. */
  topOffset: number;
  /** Folga entre a borda lateral e a barra, nas âncoras esquerda e direita. */
  edgeOffset: number;
  /** Recuo da âncora direita para não cobrir o scrollbar. */
  rightInset: number;
}

export const DEFAULT_BAR_LAYOUT: BarLayoutConfig = {
  anchor: 'top',
  signalWidth: 460,
  signalHeight: 56,
  panelWidth: 460,
  panelHeight: 584,
  minPanelHeight: 264,
  topOffset: 20,
  edgeOffset: 4,
  rightInset: 18,
};

export const SETTINGS_GAP_DIP = 8;

/**
 * Calcula os bounds da barra para um display.
 *
 * Na âncora topo o comportamento é idêntico ao anterior a esta função receber modos: mesma largura,
 * mesmo `topOffset` e mesmo clamp de altura do painel. Nas âncoras laterais a barra encosta na borda,
 * fica centralizada na vertical e o sinal gira (largura e altura trocadas); o painel mantém as
 * dimensões originais.
 */
export function computeBarBounds(
  display: DisplayInfo,
  mode: BarMode,
  config: BarLayoutConfig = DEFAULT_BAR_LAYOUT,
): WindowBounds {
  const { workArea } = display;

  if (config.anchor === 'top') {
    const width = fit(workArea.width, mode === 'panel' ? config.panelWidth : config.signalWidth);
    const x = workArea.x + Math.floor((workArea.width - width) / 2);
    const y = workArea.y + config.topOffset;
    const maxHeight = Math.max(1, workArea.height - config.topOffset);

    const height =
      mode === 'signal'
        ? Math.min(config.signalHeight, maxHeight)
        : fitPanelHeight(maxHeight, config, config.topOffset);

    return { x, y, width, height };
  }

  const width = fit(
    workArea.width,
    mode === 'panel' ? config.panelWidth : config.signalHeight,
  );
  const height =
    mode === 'panel'
      ? Math.max(1, Math.min(config.panelHeight, workArea.height))
      : fit(workArea.height, config.signalWidth);

  const x =
    config.anchor === 'left'
      ? workArea.x + Math.max(0, Math.min(config.edgeOffset, workArea.width - width))
      : Math.max(
          workArea.x,
          workArea.x + workArea.width - width - config.rightInset,
        );

  const y = workArea.y + Math.floor((workArea.height - height) / 2);

  return { x, y, width, height };
}

function fitPanelHeight(maxHeight: number, config: BarLayoutConfig, topOffset: number): number {
  if (maxHeight < config.minPanelHeight + topOffset) {
    return maxHeight;
  }
  return Math.min(Math.max(config.panelHeight, config.minPanelHeight), maxHeight);
}

function fit(limit: number, value: number): number {
  return Math.max(1, Math.min(value, limit));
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
  const bar = computeBarBounds(display, 'signal', config);
  const maxX = workArea.x + workArea.width - width;
  const x = Math.min(
    Math.max(workArea.x + Math.floor((workArea.width - width) / 2), workArea.x),
    Math.max(workArea.x, maxX),
  );

  // Na âncora topo o Settings abre abaixo da barra. Nas laterais, a barra ocupa a altura toda da
  // borda, então o Settings é centralizado para não ficar pendurado no canto.
  const belowBar = bar.y + bar.height + SETTINGS_GAP_DIP;
  const centered = workArea.y + Math.floor((workArea.height - height) / 2);
  const desired = config.anchor === 'top' ? belowBar : centered;
  const maxY = workArea.y + workArea.height - height;
  const y = Math.min(Math.max(desired, workArea.y), Math.max(workArea.y, maxY));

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
