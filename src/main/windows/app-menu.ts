import type { MenuEntry } from './ports';

export interface BarMenuActions {
  toggleBars: () => void;
  openSettings: () => void;
  quit: () => void;
}

export function createBarMenuItems(actions: BarMenuActions): MenuEntry[] {
  return [
    {
      id: 'toggle',
      label: 'Mostrar/ocultar barras',
      click: actions.toggleBars,
    },
    {
      id: 'settings',
      label: 'Configurações',
      click: actions.openSettings,
    },
    { id: 'quit', label: 'Sair', click: actions.quit },
  ];
}
