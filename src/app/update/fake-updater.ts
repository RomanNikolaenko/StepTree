import { AvailableUpdate, UpdaterApi } from './updater';

/** Лише для тестів: оновлювач без мережі й без перезапуску. */
export function createFakeUpdater(
  options: { current?: string; available?: string | null; failCheck?: boolean } = {},
) {
  const calls = { check: 0, install: 0, relaunch: 0 };
  const update: AvailableUpdate | null = options.available
    ? {
        version: options.available,
        async install(onProgress) {
          calls.install++;
          onProgress(0);
          onProgress(0.5);
          onProgress(1);
        },
      }
    : null;

  const api: UpdaterApi = {
    async currentVersion() {
      return options.current ?? '0.1.0';
    },
    async check() {
      calls.check++;
      if (options.failCheck)
        throw new Error('Could not fetch a valid release JSON from the remote');
      return update;
    },
    async relaunch() {
      calls.relaunch++;
    },
  };
  return { api, calls };
}
