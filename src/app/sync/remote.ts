import { InjectionToken, inject } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from '../auth/supabase';
import { DbProject, DbStep, fromDbProject, fromDbStep, toDbProject, toDbStep } from './db-rows';
import { ProjectRow, StepRow } from './rows';

/**
 * `network` — немає зв'язку (повторимо пізніше); `clock` — сервер відкинув мітку з майбутнього;
 * `rejected` — сервер відхилив рядок (RLS, перевірка); `auth` — сесія недійсна.
 */
export type RemoteError = { kind: 'network' | 'clock' | 'rejected' | 'auth'; message: string };

/** Позиція в посторінковій докачці: наступна сторінка — після цього рядка. */
export interface PageKey {
  updatedAt: string;
  id: string;
}

/** Хмарне сховище рядків. У застосунку — Supabase, у тестах — `FakeRemote`. */
export interface RemoteApi {
  upsertProjects(rows: ProjectRow[]): Promise<RemoteError | null>;
  upsertSteps(rows: StepRow[]): Promise<RemoteError | null>;
  pullProjects(
    since: string | null,
    after: PageKey | null,
    limit: number,
  ): Promise<ProjectRow[] | RemoteError>;
  pullSteps(
    since: string | null,
    after: PageKey | null,
    limit: number,
  ): Promise<StepRow[] | RemoteError>;
  /** Сигнал, що в хмарі щось змінилося (Supabase Realtime). Повертає відписку. */
  watch(onChange: () => void): () => void;
}

export const REMOTE_API = new InjectionToken<RemoteApi>('REMOTE_API', {
  providedIn: 'root',
  factory: () => new SupabaseRemote(inject(SUPABASE)),
});

interface ErrorLike {
  message?: string;
  code?: string;
}

function classify(error: ErrorLike, status: number): RemoteError {
  const message = error.message ?? 'Невідома помилка сервера';
  if (message.includes('hlc_in_future')) return { kind: 'clock', message };
  if (status === 401 || /jwt/i.test(message)) return { kind: 'auth', message };
  if (status === 0 || /fetch|network|timeout/i.test(message)) return { kind: 'network', message };
  return { kind: 'rejected', message };
}

function networkError(error: unknown): RemoteError {
  return { kind: 'network', message: error instanceof Error ? error.message : String(error) };
}

/** Рядки в Supabase через PostgREST (`upsert`, посторінкові `select`) і Realtime. */
export class SupabaseRemote implements RemoteApi {
  constructor(private readonly client: SupabaseClient) {}

  upsertProjects(rows: ProjectRow[]): Promise<RemoteError | null> {
    return this.upsert('projects', rows.map(toDbProject));
  }

  upsertSteps(rows: StepRow[]): Promise<RemoteError | null> {
    return this.upsert('steps', rows.map(toDbStep));
  }

  pullProjects(since: string | null, after: PageKey | null, limit: number) {
    return this.pull<DbProject, ProjectRow>('projects', since, after, limit, fromDbProject);
  }

  pullSteps(since: string | null, after: PageKey | null, limit: number) {
    return this.pull<DbStep, StepRow>('steps', since, after, limit, fromDbStep);
  }

  watch(onChange: () => void): () => void {
    const channel = this.client
      .channel(`step-tree-sync-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => onChange())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'steps' }, () => onChange())
      .subscribe();
    return () => void this.client.removeChannel(channel);
  }

  private async upsert(table: string, records: object[]): Promise<RemoteError | null> {
    try {
      const { error, status } = await this.client.from(table).upsert(records, { onConflict: 'id' });
      return error ? classify(error, status) : null;
    } catch (error) {
      return networkError(error);
    }
  }

  private async pull<Record, Row>(
    table: string,
    since: string | null,
    after: PageKey | null,
    limit: number,
    map: (record: Record) => Row,
  ): Promise<Row[] | RemoteError> {
    let query = this.client
      .from(table)
      .select('*')
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(limit);
    if (after) {
      query = query.or(
        `updated_at.gt.${after.updatedAt},and(updated_at.eq.${after.updatedAt},id.gt.${after.id})`,
      );
    } else if (since) {
      query = query.gt('updated_at', since);
    }
    try {
      const { data, error, status } = await query;
      if (error) return classify(error, status);
      return ((data ?? []) as Record[]).map(map);
    } catch (error) {
      return networkError(error);
    }
  }
}
