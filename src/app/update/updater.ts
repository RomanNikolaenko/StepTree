import { InjectionToken } from '@angular/core';
import { getVersion } from '@tauri-apps/api/app';
import { isTauri } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import { check } from '@tauri-apps/plugin-updater';

export interface AvailableUpdate {
  version: string;
  /** Завантажує й встановлює; `onProgress` — частка від 0 до 1 або null, якщо розмір невідомий. */
  install(onProgress: (fraction: number | null) => void): Promise<void>;
}

/** Оновлення застосунку. У Tauri — плагін updater (GitHub Releases), у браузері — недоступно. */
export interface UpdaterApi {
  currentVersion(): Promise<string>;
  check(): Promise<AvailableUpdate | null>;
  relaunch(): Promise<void>;
}

const tauriUpdater: UpdaterApi = {
  currentVersion: () => getVersion(),
  async check() {
    const update = await check();
    if (!update) return null;
    return {
      version: update.version,
      async install(onProgress) {
        let total = 0;
        let received = 0;
        await update.downloadAndInstall((event) => {
          switch (event.event) {
            case 'Started':
              total = event.data.contentLength ?? 0;
              onProgress(total ? 0 : null);
              break;
            case 'Progress':
              received += event.data.chunkLength;
              onProgress(total ? Math.min(received / total, 1) : null);
              break;
            case 'Finished':
              onProgress(1);
              break;
          }
        });
      },
    };
  },
  relaunch: () => relaunch(),
};

/** null — оновлення недоступні (застосунок відкрито в браузері через `ng serve`). */
export const UPDATER = new InjectionToken<UpdaterApi | null>('UPDATER', {
  providedIn: 'root',
  factory: () => (isTauri() ? tauriUpdater : null),
});
