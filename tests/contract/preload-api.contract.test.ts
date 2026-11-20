import { describe, expect, it } from 'vitest';
import { CHANNEL_NAMES } from '@main/ipc/channels';
import { PRELOAD_CHANNELS, PRELOAD_EVENTS } from '../../src/preload/api';

describe('preload API contract', () => {
  it('maps every main invoke channel exactly once', () => {
    const preloadChannels = Object.values(PRELOAD_CHANNELS);

    expect([...preloadChannels].sort()).toEqual([...CHANNEL_NAMES].sort());
    expect(new Set(preloadChannels).size).toBe(CHANNEL_NAMES.length);
  });

  it('uses the five main-to-renderer event channels', () => {
    expect(Object.values(PRELOAD_EVENTS).sort()).toEqual([
      'bar:state',
      'focus:snapshot',
      'focus:tick',
      'focus:warning',
      'settings:state',
    ]);
  });
});
