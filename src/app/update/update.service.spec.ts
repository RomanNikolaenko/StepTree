import { TestBed } from '@angular/core/testing';
import { createFakeUpdater } from './fake-updater';
import { UpdateService } from './update.service';
import { UPDATER, UpdaterApi } from './updater';

function setup(api: UpdaterApi | null) {
  TestBed.configureTestingModule({ providers: [{ provide: UPDATER, useValue: api }] });
  return TestBed.inject(UpdateService);
}

describe('UpdateService', () => {
  it('is unsupported outside the desktop app', async () => {
    const update = setup(null);
    await update.init();

    expect(update.state()).toBe('unsupported');
    expect(update.currentVersion()).toBeNull();
  });

  it('reads the current version and finds nothing new on start', async () => {
    const { api } = createFakeUpdater({ current: '0.1.0', available: null });
    const update = setup(api);

    await update.init();

    expect(update.currentVersion()).toBe('0.1.0');
    expect(update.state()).toBe('upToDate');
  });

  it('offers a newer version', async () => {
    const { api } = createFakeUpdater({ available: '0.2.0' });
    const update = setup(api);

    await update.check();

    expect(update.state()).toBe('available');
    expect(update.availableVersion()).toBe('0.2.0');
  });

  it('downloads, reports progress and restarts', async () => {
    const { api, calls } = createFakeUpdater({ available: '0.2.0' });
    const update = setup(api);
    await update.check();

    await update.install();

    expect(calls.install).toBe(1);
    expect(update.progress()).toBe(1);
    expect(calls.relaunch).toBe(1);
    expect(update.state()).toBe('restarting');
  });

  it('stays quiet when the silent start-up check fails', async () => {
    const { api } = createFakeUpdater({ failCheck: true });
    const update = setup(api);

    await update.init();

    expect(update.state()).toBe('idle');
    expect(update.error()).toBeNull();
  });

  it('explains a failed manual check', async () => {
    const { api } = createFakeUpdater({ failCheck: true });
    const update = setup(api);

    await update.check();

    expect(update.state()).toBe('error');
    expect(update.error()).toContain('Не вдалося перевірити оновлення');
  });
});
