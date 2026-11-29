import { hlcMillis } from './hlc';
import { PageKey, RemoteApi, RemoteError } from './remote';
import { ProjectRow, StepRow, mergeProject, mergeStep } from './rows';

/**
 * Лише для тестів: хмара в пам'яті, що поводиться як Postgres із міграції StepTree —
 * злиття по полях, батько раніше за дитину, мітки з майбутнього відкидаються, пачка
 * приймається або відхиляється цілком. Вміє бути офлайн і затримувати відповіді.
 */
export class FakeRemote implements RemoteApi {
  readonly projects = new Map<string, ProjectRow>();
  readonly steps = new Map<string, StepRow>();
  readonly calls = {
    upsertProjects: [] as ProjectRow[][],
    upsertSteps: [] as StepRow[][],
    pullProjects: [] as { since: string | null; after: PageKey | null }[],
    pullSteps: [] as { since: string | null; after: PageKey | null }[],
  };
  /** Немає зв'язку: кожен запит повертає `network`. */
  offline = false;
  /** Різниця годинника сервера від годинника тесту (для перевірки міток з майбутнього). */
  serverOffsetMs = 0;
  /** Рядки, які сервер відхиляє (як порушення перевірки в базі). */
  readonly rejectIds = new Set<string>();

  private tick = 0;
  private gate: Promise<void> | null = null;
  private readonly watchers = new Set<() => void>();

  /** Скільки підписок Realtime зараз відкрито. */
  get watcherCount(): number {
    return this.watchers.size;
  }

  get requestCount(): number {
    const { upsertProjects, upsertSteps, pullProjects, pullSteps } = this.calls;
    return upsertProjects.length + upsertSteps.length + pullProjects.length + pullSteps.length;
  }

  /** Затримує всі відповіді, доки не буде викликано повернену функцію. */
  hold(): () => void {
    let release!: () => void;
    this.gate = new Promise((resolve) => (release = resolve));
    return () => {
      this.gate = null;
      release();
    };
  }

  /** Запис з іншого комп'ютера: без перевірок, з повідомленням підписникам Realtime. */
  writeFromAnotherComputer(projects: ProjectRow[], steps: StepRow[]): void {
    projects.forEach((row) => this.saveProject(row));
    steps.forEach((row) => this.saveStep(row));
    this.watchers.forEach((notify) => notify());
  }

  async upsertProjects(rows: ProjectRow[]): Promise<RemoteError | null> {
    this.calls.upsertProjects.push(rows);
    await this.gate;
    if (this.offline) return { kind: 'network', message: 'offline' };
    for (const row of rows) {
      const error = this.check(row.id, [row.nameHlc, row.deletedHlc]);
      if (error) return error;
    }
    rows.forEach((row) => this.saveProject(row));
    return null;
  }

  async upsertSteps(rows: StepRow[]): Promise<RemoteError | null> {
    this.calls.upsertSteps.push(rows);
    await this.gate;
    if (this.offline) return { kind: 'network', message: 'offline' };
    const inBatch = new Set<string>();
    for (const row of rows) {
      const error = this.check(row.id, [
        row.placementHlc,
        row.titleHlc,
        row.doneHlc,
        row.deletedHlc,
      ]);
      if (error) return error;
      if (!this.projects.has(row.projectId))
        return { kind: 'rejected', message: 'project missing' };
      if (row.parentId && !this.steps.has(row.parentId) && !inBatch.has(row.parentId)) {
        return { kind: 'rejected', message: 'parent_not_in_project' };
      }
      inBatch.add(row.id);
    }
    rows.forEach((row) => this.saveStep(row));
    return null;
  }

  async pullProjects(since: string | null, after: PageKey | null, limit: number) {
    this.calls.pullProjects.push({ since, after });
    await this.gate;
    if (this.offline) return { kind: 'network', message: 'offline' } satisfies RemoteError;
    return this.page([...this.projects.values()], since, after, limit);
  }

  async pullSteps(since: string | null, after: PageKey | null, limit: number) {
    this.calls.pullSteps.push({ since, after });
    await this.gate;
    if (this.offline) return { kind: 'network', message: 'offline' } satisfies RemoteError;
    return this.page([...this.steps.values()], since, after, limit);
  }

  watch(onChange: () => void): () => void {
    this.watchers.add(onChange);
    return () => this.watchers.delete(onChange);
  }

  private check(id: string, stamps: string[]): RemoteError | null {
    if (this.rejectIds.has(id)) return { kind: 'rejected', message: `rejected ${id}` };
    const limit = Date.now() + this.serverOffsetMs + 600_000;
    if (stamps.some((stamp) => hlcMillis(stamp) > limit)) {
      return { kind: 'clock', message: 'hlc_in_future' };
    }
    return null;
  }

  /** Час запису на сервері: монотонний, у форматі ISO, як `updated_at` у Postgres. */
  private nextUpdatedAt(): string {
    this.tick++;
    return new Date(Date.parse('2026-11-29T10:00:00.000Z') + this.tick * 1000).toISOString();
  }

  private saveProject(row: ProjectRow): void {
    const merged = mergeProject(this.projects.get(row.id), { ...row });
    this.projects.set(row.id, { ...merged, updatedAt: this.nextUpdatedAt() });
  }

  private saveStep(row: StepRow): void {
    const merged = mergeStep(this.steps.get(row.id), { ...row });
    this.steps.set(row.id, { ...merged, updatedAt: this.nextUpdatedAt() });
  }

  private page<Row extends { id: string; updatedAt: string | null }>(
    rows: Row[],
    since: string | null,
    after: PageKey | null,
    limit: number,
  ): Row[] {
    const key = (row: Row) => `${row.updatedAt}|${row.id}`;
    return rows
      .filter((row) => {
        if (after) return key(row) > `${after.updatedAt}|${after.id}`;
        return since === null || row.updatedAt! > since;
      })
      .sort((a, b) => (key(a) < key(b) ? -1 : 1))
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
}
