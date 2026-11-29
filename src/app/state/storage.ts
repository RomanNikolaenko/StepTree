import { Injectable, OnDestroy } from '@angular/core';
import { invoke, isTauri } from '@tauri-apps/api/core';

const STORAGE_KEY = 'step-tree.v1';
const SAVE_DELAY_MS = 250;

/**
 * Стан кожного користувача лежить в окремому файлі `projects-<id>.json` у каталозі
 * даних застосунку (через команди Rust). У браузері під `ng serve` є запасний
 * варіант — localStorage, щоб фронтенд можна було розробляти без збірки Tauri.
 */
@Injectable({ providedIn: 'root' })
export class StateStorage implements OnDestroy {
  readonly isDesktop = isTauri();

  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { scope: string; json: string } | null = null;
  private writing: Promise<void> = Promise.resolve();

  async load(scope: string): Promise<string | null> {
    if (!this.isDesktop) return this.loadFromBrowser(scope);
    try {
      return await invoke<string | null>('load_state', { scope });
    } catch (error) {
      console.error('Не вдалося прочитати стан:', error);
      return null;
    }
  }

  /** Запис відкладений: редагування назви кроку не має писати файл на кожну літеру. */
  save(scope: string, json: string): void {
    // Зміни іншого користувача не можна відкладати разом із цими — пишемо їх одразу.
    if (this.pending && this.pending.scope !== scope) void this.flush();
    this.pending = { scope, json };
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Записує відкладені зміни негайно (перед виходом користувача). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const payload = this.pending;
    this.pending = null;
    if (payload) this.writing = this.writing.then(() => this.write(payload.scope, payload.json));
    await this.writing;
  }

  /**
   * Сервіс знищується (закриття застосунку, кінець тесту): відкладений запис не має ні
   * загубитися, ні спрацювати пізніше поверх чужих даних — пишемо його негайно.
   */
  ngOnDestroy(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const payload = this.pending;
    this.pending = null;
    if (!payload) return;
    if (this.isDesktop) {
      void invoke('save_state', { scope: payload.scope, json: payload.json });
    } else {
      localStorage.setItem(`${STORAGE_KEY}:${payload.scope}`, payload.json);
    }
  }

  private async write(scope: string, json: string): Promise<void> {
    try {
      if (this.isDesktop) {
        await invoke('save_state', { scope, json });
      } else {
        localStorage.setItem(`${STORAGE_KEY}:${scope}`, json);
      }
    } catch (error) {
      console.error('Не вдалося зберегти стан:', error);
    }
  }

  /** Стан, збережений до появи входу, переходить до першого користувача, що увійде. */
  private loadFromBrowser(scope: string): string | null {
    const key = `${STORAGE_KEY}:${scope}`;
    const own = localStorage.getItem(key);
    if (own !== null) return own;
    const legacy = localStorage.getItem(STORAGE_KEY);
    if (legacy === null) return null;
    localStorage.setItem(key, legacy);
    localStorage.removeItem(STORAGE_KEY);
    return legacy;
  }
}
