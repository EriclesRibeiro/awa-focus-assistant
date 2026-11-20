import { useSyncExternalStore } from 'react';
import type { FocusTick } from '@shared/domain/focus';
import type { BarStore, BarStoreSnapshot } from '../stores/bar-store';
import type { SettingsStore, SettingsStoreSnapshot } from '../stores/settings-store';
import type { TickStore } from '../stores/tick-store';

export function useBarStore(store: BarStore): BarStoreSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useSettingsStore(store: SettingsStore): SettingsStoreSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

export function useTick(store: TickStore): FocusTick | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
