import { describe, expect, it } from 'vitest';
import {
  createBarState,
  createBootstrap,
  createFakeAwa,
  createFocusSnapshot,
  createSettingsState,
} from '../helpers/fake-awa';
import { BarStore } from '@renderer/shared/stores/bar-store';
import { applyState } from '@renderer/shared/stores/revision';
import { SettingsStore } from '@renderer/shared/stores/settings-store';
import { TickStore } from '@renderer/shared/stores/tick-store';

describe('applyState', () => {
  it('keeps the highest revision and accepts the first value', () => {
    expect(applyState(null, { revision: 1 })).toEqual({ revision: 1 });
    expect(applyState({ revision: 2 }, { revision: 1 })).toEqual({
      revision: 2,
    });
    expect(applyState({ revision: 2 }, { revision: 3 })).toEqual({
      revision: 3,
    });
  });
});

describe('TickStore', () => {
  const focus = createFocusSnapshot();

  it('accepts only the current session and never regresses elapsed time', () => {
    const store = new TickStore();
    const listener = { calls: 0 };
    store.subscribe(() => {
      listener.calls += 1;
    });

    store.apply(
      {
        sessionId: 'other',
        workItemId: 4821,
        elapsedMs: 1,
        totalMs: 1,
        atUtc: '2026-11-20T12:00:00.000Z',
      },
      focus,
    );
    expect(store.getSnapshot()).toBeNull();

    const first = {
      sessionId: 'session-1',
      workItemId: 4821,
      elapsedMs: 1000,
      totalMs: 2000,
      atUtc: '2026-11-20T12:00:01.000Z',
    };
    store.apply(first, focus);
    expect(store.getSnapshot()).toEqual(first);

    store.apply({ ...first, elapsedMs: 500, totalMs: 1500 }, focus);
    expect(store.getSnapshot()).toEqual(first);

    const next = { ...first, elapsedMs: 2000, totalMs: 3000 };
    store.apply(next, focus);
    expect(store.getSnapshot()).toEqual(next);
    expect(listener.calls).toBe(2);
  });

  it('resets on session change and clears', () => {
    const store = new TickStore();
    store.apply(
      {
        sessionId: 'session-1',
        workItemId: 4821,
        elapsedMs: 1,
        totalMs: 1,
        atUtc: '2026-11-20T12:00:00.000Z',
      },
      focus,
    );
    store.reset('session-2');
    expect(store.getSnapshot()).toBeNull();
    store.reset('session-2');
    expect(store.getSnapshot()).toBeNull();
    store.clear();
  });
});

describe('BarStore', () => {
  it('bootstraps the bar and refreshes the cache on open', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);

    expect(store.getSnapshot().status).toBe('loading');
    await store.start();

    const snapshot = store.getSnapshot();
    expect(snapshot.status).toBe('ready');
    expect(snapshot.state?.revision).toBe(1);
    expect(snapshot.focus?.revision).toBe(1);
    expect(fake.refresh).toHaveBeenCalledWith('open');
    store.dispose();
  });

  it('applies only newer bar and focus revisions', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);
    await store.start();

    fake.emitBarState(createBarState({ revision: 2 }));
    expect(store.getSnapshot().state?.revision).toBe(2);

    fake.emitBarState(createBarState({ revision: 1 }));
    expect(store.getSnapshot().state?.revision).toBe(2);

    fake.emitSnapshot(createFocusSnapshot({ revision: 3 }));
    expect(store.getSnapshot().focus?.revision).toBe(3);
    fake.emitSnapshot(createFocusSnapshot({ revision: 2 }));
    expect(store.getSnapshot().focus?.revision).toBe(3);
    store.dispose();
  });

  it('loads totals and details with loading state', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);
    await store.start();

    await store.loadTotals([4821, 4821, 4822]);
    expect(store.getSnapshot().totals.get(4821)).toBe(1_920_000);
    expect(store.getSnapshot().totals.get(4822)).toBe(300_000);

    fake.getDetails.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'ADO_NOT_FOUND',
        message: 'not found',
        retryable: false,
      },
    });
    const pending = store.loadDetails(4821);
    expect(store.getSnapshot().details.get(4821)?.status).toBe('loading');
    await pending;
    expect(store.getSnapshot().details.get(4821)?.status).toBe('error');

    await store.loadDetails(4821);
    expect(store.getSnapshot().details.get(4821)?.status).toBe('ready');
    store.dispose();
  });

  it('selects a task, applies the returned snapshot and loads totals', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);
    await store.start();

    const result = await store.selectTask(4822);

    expect(result.ok).toBe(true);
    expect(fake.selectTask).toHaveBeenCalledWith(4822, expect.stringMatching(/^ui-/));
    expect(store.getSnapshot().focus?.focus?.workItemId).toBe(4822);
    expect(fake.getTotals).toHaveBeenCalledWith([4822]);
    store.dispose();
  });

  it('maps transport failures without throwing', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);
    await store.start();

    fake.refresh.mockRejectedValueOnce(new Error('boom'));
    await expect(store.refresh('manual')).resolves.toMatchObject({
      ok: false,
      error: { code: 'IPC_INTERNAL' },
    });

    fake.setExpanded.mockRejectedValueOnce(new Error('boom'));
    await expect(store.setExpanded(true)).resolves.toMatchObject({
      ok: false,
    });

    fake.retryTransition.mockRejectedValueOnce(new Error('boom'));
    await expect(store.retryTransition()).resolves.toMatchObject({
      ok: false,
    });

    fake.openWorkItem.mockRejectedValueOnce(new Error('boom'));
    await expect(store.openWorkItem(4821)).resolves.toMatchObject({
      ok: false,
    });

    fake.openSettings.mockRejectedValueOnce(new Error('boom'));
    await expect(store.openSettings()).resolves.toMatchObject({
      ok: false,
    });
    store.dispose();
  });

  it('stops accepting pushes after dispose', async () => {
    const fake = createFakeAwa();
    const store = new BarStore(fake.api.bar);
    await store.start();
    store.dispose();

    fake.emitBarState(createBarState({ revision: 99 }));
    fake.emitSnapshot(createFocusSnapshot({ revision: 99 }));

    expect(store.getSnapshot().state?.revision).toBe(1);
    expect(store.getSnapshot().focus?.revision).toBe(1);
  });

  it('shows a bootstrap error when getState fails', async () => {
    const fake = createFakeAwa();
    fake.getState.mockRejectedValueOnce(new Error('boom'));
    const store = new BarStore(fake.api.bar);

    await store.start();

    expect(store.getSnapshot().status).toBe('error');
    expect(store.getSnapshot().error?.code).toBe('IPC_INTERNAL');
  });

  it('does not auto-refresh without a scope', async () => {
    const fake = createFakeAwa({
      bootstrap: createBootstrap({
        state: createBarState({ scope: null }),
      }),
    });
    const store = new BarStore(fake.api.bar);

    await store.start();

    expect(fake.refresh).not.toHaveBeenCalled();
  });
});

describe('SettingsStore', () => {
  it('bootstraps and applies newer settings revisions', async () => {
    const fake = createFakeAwa();
    const store = new SettingsStore(fake.api.settings);

    await store.start();
    expect(store.getSnapshot().status).toBe('ready');
    expect(store.getSnapshot().state?.revision).toBe(1);

    fake.emitSettingsState(createSettingsState({ revision: 2 }));
    expect(store.getSnapshot().state?.revision).toBe(2);
    fake.emitSettingsState(createSettingsState({ revision: 1 }));
    expect(store.getSnapshot().state?.revision).toBe(2);
    store.dispose();
  });

  it('applies successful commands and ignores failed ones', async () => {
    const fake = createFakeAwa();
    const store = new SettingsStore(fake.api.settings);
    await store.start();

    const saved = await store.save({
      automationEnabled: false,
      commandId: 'cmd-1',
    });
    expect(saved.ok).toBe(true);
    expect(store.getSnapshot().state?.config.automationEnabled).toBe(false);

    fake.settingsSave.mockResolvedValueOnce({
      ok: false,
      error: {
        code: 'STORE_READ_ONLY',
        message: 'read-only',
        retryable: false,
      },
    });
    const failed = await store.save({
      automationEnabled: true,
      commandId: 'cmd-2',
    });
    expect(failed.ok).toBe(false);
    expect(store.getSnapshot().state?.config.automationEnabled).toBe(false);

    fake.settingsConnect.mockRejectedValueOnce(new Error('boom'));
    await expect(
      store.connect({
        organization: 'Contoso',
        project: 'Portal',
        pat: 'pat',
        commandId: 'cmd-3',
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: 'IPC_INTERNAL' } });
    store.dispose();
  });

  it('maps all form commands and the token page', async () => {
    const fake = createFakeAwa();
    const store = new SettingsStore(fake.api.settings);
    await store.start();

    await store.renewPat({ pat: 'new-pat', commandId: 'cmd-1' });
    expect(fake.settingsRenewPat).toHaveBeenCalledOnce();

    await store.changeProject({ project: 'Other', commandId: 'cmd-2' });
    expect(fake.changeProject).toHaveBeenCalledOnce();

    await store.changeOrganization({
      organization: 'Other',
      project: 'Project',
      pat: 'pat',
      commandId: 'cmd-3',
    });
    expect(fake.changeOrganization).toHaveBeenCalledOnce();

    await expect(store.openTokenPage()).resolves.toEqual({
      ok: true,
      value: { opened: true },
    });

    fake.openTokenPage.mockRejectedValueOnce(new Error('boom'));
    await expect(store.openTokenPage()).resolves.toMatchObject({ ok: false });
    store.dispose();
  });

  it('shows a bootstrap error and ignores pushes after dispose', async () => {
    const fake = createFakeAwa();
    fake.settingsGetState.mockRejectedValueOnce(new Error('boom'));
    const store = new SettingsStore(fake.api.settings);
    await store.start();
    expect(store.getSnapshot().status).toBe('error');

    store.dispose();
    fake.emitSettingsState(createSettingsState({ revision: 99 }));
    expect(store.getSnapshot().state).toBeNull();
  });
});
