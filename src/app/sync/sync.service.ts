import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { PageKey, REMOTE_API, RemoteError } from './remote';
import { ProjectRow, StepRow } from './rows';

const BATCH_SIZE = 500;
const PAGE_SIZE = 1000;
const PULL_OVERLAP_MS = 60_000;
const EDIT_DELAY_MS = 1_000;
const INTERVAL_MS = 60_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 5 * 60_000;

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error';
  /** Скільки рядків чекають на відправку. */
  pending: number;
  /** Сервер відкинув мітки з майбутнього: на комп'ютері неправильний час. */
  clockAhead: boolean;
  message: string | null;
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

/**
 * Синхронізація з Supabase: відправляє чергу змін і докачує зміни з інших комп'ютерів.
 * Цикли ніколи не йдуть паралельно; після `stop()` відповіді старих запитів ігноруються.
 */
@Injectable({ providedIn: 'root' })
export class SyncService implements OnDestroy {
  private readonly store = inject(ProjectsStore);
  private readonly remote = inject(REMOTE_API);
  private readonly phase = signal<Omit<SyncStatus, 'pending'>>({
    state: 'idle',
    clockAhead: false,
    message: null,
  });

  readonly status = computed<SyncStatus>(() => ({
    ...this.phase(),
    pending: this.store.dirtyCount(),
  }));

  /** Відбиток черги: змінюється лише тоді, коли в черзі з'явилися нові зміни. */
  private readonly pendingKey = computed(() => {
    const { projects, steps } = this.store.pendingRows();
    return [
      ...projects.map((row) => `${row.id}:${row.nameHlc}:${row.deletedHlc}`),
      ...steps.map(
        (row) => `${row.id}:${row.placementHlc}:${row.titleHlc}:${row.doneHlc}:${row.deletedHlc}`,
      ),
    ].join('|');
  });

  /** Номер сесії синхронізації: start/stop його змінюють, і старі відповіді відкидаються. */
  private session = 0;
  private active = false;
  private running: Promise<void> | null = null;
  private rerun = false;
  private retryDelay = RETRY_MIN_MS;
  private editTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private unwatch: (() => void) | null = null;
  /** Зміни в черзі, які вже бачили: запуск через 1 с — лише на нові. */
  private seenPending = new Set<string>();

  private readonly onOnline = () => void this.syncNow();
  private readonly onFocus = () => void this.syncNow();

  constructor() {
    effect(() => {
      const entries = this.pendingKey().split('|').filter(Boolean);
      untracked(() => {
        // Рядки, що зникли з черги після відправки, і вже відома черга нового запуску не потребують.
        const hasNew = entries.some((entry) => !this.seenPending.has(entry));
        this.seenPending = new Set(entries);
        if (this.active && hasNew) this.schedule(EDIT_DELAY_MS);
      });
    });
  }

  /** Після відкриття даних користувача: перша синхронізація, таймер, мережа, фокус, Realtime. */
  start(): void {
    this.stop();
    this.active = true;
    this.seenPending = new Set(this.pendingKey().split('|').filter(Boolean));
    this.unwatch = this.remote.watch(() => this.schedule(EDIT_DELAY_MS));
    this.intervalTimer = setInterval(() => void this.syncNow(), INTERVAL_MS);
    window.addEventListener('online', this.onOnline);
    window.addEventListener('focus', this.onFocus);
    void this.syncNow();
  }

  stop(): void {
    this.session++;
    this.active = false;
    this.rerun = false;
    this.retryDelay = RETRY_MIN_MS;
    for (const timer of [this.editTimer, this.retryTimer]) if (timer) clearTimeout(timer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.editTimer = this.retryTimer = this.intervalTimer = null;
    this.unwatch?.();
    this.unwatch = null;
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('focus', this.onFocus);
    this.phase.set({ state: 'idle', clockAhead: false, message: null });
  }

  ngOnDestroy(): void {
    this.stop();
  }

  /** Один цикл синхронізації; якщо цикл уже йде — після нього буде ще один. */
  syncNow(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    const session = this.session;
    this.running = this.cycle(session).finally(() => {
      this.running = null;
      if (this.rerun && session === this.session) {
        this.rerun = false;
        void this.syncNow();
      }
    });
    return this.running;
  }

  private schedule(delayMs: number): void {
    if (this.editTimer) clearTimeout(this.editTimer);
    this.editTimer = setTimeout(() => {
      this.editTimer = null;
      void this.syncNow();
    }, delayMs);
  }

  private async cycle(session: number): Promise<void> {
    if (!this.store.userId()) return;
    this.phase.update((phase) => ({ ...phase, state: 'syncing' }));

    const pushError = await this.push(session);
    if (session !== this.session) return;
    if (pushError?.kind === 'network') return this.failed(pushError);

    const pullError = await this.pull(session);
    if (session !== this.session) return;
    if (pullError) return this.failed(pullError);

    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryDelay = RETRY_MIN_MS;
    this.phase.set({
      state: pushError ? 'error' : 'idle',
      clockAhead: pushError?.kind === 'clock',
      message: pushError?.message ?? null,
    });
  }

  private failed(error: RemoteError): void {
    if (error.kind !== 'network') {
      this.phase.set({
        state: 'error',
        clockAhead: error.kind === 'clock',
        message: error.message,
      });
      return;
    }
    this.phase.update((phase) => ({ ...phase, state: 'offline', message: error.message }));
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (!this.active) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.syncNow();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, RETRY_MAX_MS);
  }

  /**
   * Відправляє чергу пачками (проекти, потім кроки — батьки перед дітьми). Відхилену пачку
   * відправляє поодинці, щоб решта рядків пройшла. Повертає першу мережеву помилку
   * або останню помилку окремого рядка.
   */
  private async push(session: number): Promise<RemoteError | null> {
    const { projects, steps } = this.store.pendingRows();
    let rowError: RemoteError | null = null;

    const send = async <Row extends ProjectRow | StepRow>(
      rows: Row[],
      upsert: (rows: Row[]) => Promise<RemoteError | null>,
      accepted: (rows: Row[]) => void,
    ): Promise<RemoteError | null> => {
      for (const batch of chunks(rows, BATCH_SIZE)) {
        const error = await upsert(batch);
        if (session !== this.session) return null;
        if (!error) {
          accepted(batch);
          continue;
        }
        if (error.kind === 'network' || error.kind === 'auth') return error;
        for (const row of batch) {
          const single = await upsert([row]);
          if (session !== this.session) return null;
          if (!single) accepted([row]);
          else if (single.kind === 'network' || single.kind === 'auth') return single;
          else rowError = single;
        }
      }
      return null;
    };

    const projectError = await send(
      projects,
      (rows) => this.remote.upsertProjects(rows),
      (rows) => this.store.markPushed(rows, []),
    );
    if (projectError || session !== this.session) return projectError;
    const stepError = await send(
      steps,
      (rows) => this.remote.upsertSteps(rows),
      (rows) => this.store.markPushed([], rows),
    );
    return stepError ?? rowError;
  }

  /** Докачує зміни з перекриттям у хвилину; злиття ідемпотентне, тож повтори безпечні. */
  private async pull(session: number): Promise<RemoteError | null> {
    const cursor = this.store.cursor();
    const since = cursor ? new Date(Date.parse(cursor) - PULL_OVERLAP_MS).toISOString() : null;
    let newest = cursor;

    const pullAll = async <Row extends ProjectRow | StepRow>(
      fetch: (after: PageKey | null) => Promise<Row[] | RemoteError>,
      merge: (rows: Row[]) => void,
    ): Promise<RemoteError | null> => {
      let after: PageKey | null = null;
      for (;;) {
        const page = await fetch(after);
        if (session !== this.session) return null;
        if (!Array.isArray(page)) return page;
        merge(page);
        for (const row of page) {
          if (row.updatedAt && (!newest || row.updatedAt > newest)) newest = row.updatedAt;
        }
        const last = page.at(-1);
        if (page.length < PAGE_SIZE || !last?.updatedAt) return null;
        after = { updatedAt: last.updatedAt, id: last.id };
      }
    };

    const projectError = await pullAll(
      (after) => this.remote.pullProjects(since, after, PAGE_SIZE),
      (rows) => this.store.mergeRemote(rows, []),
    );
    if (projectError || session !== this.session) return projectError;
    const stepError = await pullAll(
      (after) => this.remote.pullSteps(since, after, PAGE_SIZE),
      (rows) => this.store.mergeRemote([], rows),
    );
    if (stepError || session !== this.session) return stepError;

    if (newest && newest !== cursor) this.store.setCursor(newest);
    return null;
  }
}
