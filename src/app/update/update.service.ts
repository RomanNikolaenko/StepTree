import { Injectable, inject, signal } from '@angular/core';
import { AvailableUpdate, UPDATER } from './updater';

export type UpdateState =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'restarting'
  | 'error';

/** Перевірка й встановлення оновлень: тихо під час старту, вручну — з налаштувань. */
@Injectable({ providedIn: 'root' })
export class UpdateService {
  private readonly api = inject(UPDATER);
  private update: AvailableUpdate | null = null;

  readonly state = signal<UpdateState>(this.api ? 'idle' : 'unsupported');
  readonly currentVersion = signal<string | null>(null);
  readonly availableVersion = signal<string | null>(null);
  /** Частка завантаження 0…1; null — розмір невідомий. */
  readonly progress = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  /** Під час старту: версія застосунку й тиха перевірка (без повідомлень про помилки). */
  async init(): Promise<void> {
    if (!this.api) return;
    try {
      this.currentVersion.set(await this.api.currentVersion());
    } catch (error) {
      console.error('Не вдалося прочитати версію застосунку:', error);
    }
    await this.check(true);
  }

  async check(silent = false): Promise<void> {
    if (!this.api || ['checking', 'downloading', 'restarting'].includes(this.state())) return;
    this.state.set('checking');
    this.error.set(null);
    try {
      this.update = await this.api.check();
      this.availableVersion.set(this.update?.version ?? null);
      this.state.set(this.update ? 'available' : 'upToDate');
    } catch (error) {
      console.error('Не вдалося перевірити оновлення:', error);
      if (silent) {
        this.state.set('idle');
      } else {
        this.state.set('error');
        this.error.set('Не вдалося перевірити оновлення. Перевірте інтернет і спробуйте ще раз.');
      }
    }
  }

  /** Завантажує й встановлює оновлення, потім перезапускає застосунок. */
  async install(): Promise<void> {
    if (!this.api || !this.update || this.state() !== 'available') return;
    this.state.set('downloading');
    this.progress.set(0);
    try {
      await this.update.install((fraction) => this.progress.set(fraction));
      this.state.set('restarting');
      await this.api.relaunch();
    } catch (error) {
      console.error('Не вдалося встановити оновлення:', error);
      this.state.set('error');
      this.error.set('Не вдалося встановити оновлення. Спробуйте ще раз пізніше.');
    }
  }
}
