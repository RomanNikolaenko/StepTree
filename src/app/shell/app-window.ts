import { InjectionToken } from '@angular/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** Вікно застосунку — те, чим керує власний заголовок. */
export interface AppWindow {
  isMaximized(): Promise<boolean>;
  /** Викликає `callback` після кожної зміни розміру; повертає функцію, що відписує. */
  onResized(callback: () => void): Promise<() => void>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
}

/** Поточне вікно Tauri. Заголовок є лише в десктопному застосунку, тож поза Tauri його не беруть. */
export const APP_WINDOW = new InjectionToken<AppWindow>('APP_WINDOW', {
  providedIn: 'root',
  factory: () => {
    const win = getCurrentWindow();
    return {
      isMaximized: () => win.isMaximized(),
      onResized: (callback) => win.onResized(() => callback()),
      minimize: () => win.minimize(),
      toggleMaximize: () => win.toggleMaximize(),
      close: () => win.close(),
    };
  },
});
