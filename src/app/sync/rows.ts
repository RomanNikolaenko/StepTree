import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { Step } from '../state/models';

/** Рядок `public.projects` (camelCase). Кожне поле, що синхронізується, має свою HLC-мітку. */
export interface ProjectRow {
  id: string;
  ownerId: string;
  name: string;
  nameHlc: string;
  deleted: boolean;
  deletedHlc: string;
  createdAt: string;
  /** Час сервера останнього запису; null — рядок ще не бачив сервера. */
  updatedAt: string | null;
}

/** Рядок `public.steps` (camelCase). `parentId` і `position` змінюються разом (`placementHlc`). */
export interface StepRow {
  id: string;
  projectId: string;
  ownerId: string;
  parentId: string | null;
  position: string;
  placementHlc: string;
  title: string;
  titleHlc: string;
  done: boolean;
  doneHlc: string;
  deleted: boolean;
  deletedHlc: string;
  updatedAt: string | null;
}

/** Злиття як у тригері Postgres: поле з більшою міткою перемагає, за рівних лишається локальне. */
export function mergeProject(local: ProjectRow | undefined, remote: ProjectRow): ProjectRow {
  if (!local) return remote;
  const name = remote.nameHlc > local.nameHlc ? remote : local;
  const deleted = remote.deletedHlc > local.deletedHlc ? remote : local;
  return {
    ...local,
    name: name.name,
    nameHlc: name.nameHlc,
    deleted: deleted.deleted,
    deletedHlc: deleted.deletedHlc,
    updatedAt: remote.updatedAt,
  };
}

export function mergeStep(local: StepRow | undefined, remote: StepRow): StepRow {
  if (!local) return remote;
  const placement = remote.placementHlc > local.placementHlc ? remote : local;
  const title = remote.titleHlc > local.titleHlc ? remote : local;
  const done = remote.doneHlc > local.doneHlc ? remote : local;
  const deleted = remote.deletedHlc > local.deletedHlc ? remote : local;
  return {
    ...local,
    parentId: placement.parentId,
    position: placement.position,
    placementHlc: placement.placementHlc,
    title: title.title,
    titleHlc: title.titleHlc,
    done: done.done,
    doneHlc: done.doneHlc,
    deleted: deleted.deleted,
    deletedHlc: deleted.deletedHlc,
    updatedAt: remote.updatedAt,
  };
}

/** Позиція між сусідами (null — початок або кінець списку). Порівнювати звичайним `<`. */
export function positionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

export function positionsFor(count: number): string[] {
  return generateNKeysBetween(null, null, count);
}

function bySiblingOrder(a: StepRow, b: StepRow): number {
  if (a.position !== b.position) return a.position < b.position ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Живий батько кроку для показу: видалені предки пропускаються (підкрок, доданий офлайн
 * у видалену гілку, не зникає); відсутній батько або цикл через видалені кроки — верхній рівень.
 */
function nearestLiveParent(row: StepRow, byId: Map<string, StepRow>): string | null {
  const seen = new Set([row.id]);
  let parentId = row.parentId;
  while (parentId !== null) {
    const parent = byId.get(parentId);
    if (!parent || seen.has(parentId)) return null;
    if (!parent.deleted) return parentId;
    seen.add(parentId);
    parentId = parent.parentId;
  }
  return null;
}

/**
 * Розриває цикли, які могли утворити одночасні переміщення на різних комп'ютерах:
 * у кожному циклі крок із найновішим переміщенням стає кореневим. Правило детерміноване.
 */
function breakCycles(parents: Map<string, string | null>, byId: Map<string, StepRow>): void {
  const done = new Set<string>();
  for (const start of parents.keys()) {
    const path: string[] = [];
    const onPath = new Set<string>();
    let current: string | null = start;
    while (current !== null && !done.has(current) && !onPath.has(current)) {
      path.push(current);
      onPath.add(current);
      current = parents.get(current) ?? null;
    }
    if (current !== null && onPath.has(current)) {
      const cycle = path.slice(path.indexOf(current));
      const newest = cycle.reduce((a, b) =>
        byId.get(b)!.placementHlc > byId.get(a)!.placementHlc ? b : a,
      );
      parents.set(newest, null);
    }
    path.forEach((id) => done.add(id));
  }
}

/** Дерево видимих кроків проекту для інтерфейсу; `collapsed` — особисті згортання. */
export function buildTree(
  steps: StepRow[],
  projectId: string,
  collapsed: Record<string, true>,
): Step[] {
  const rows = steps.filter((row) => row.projectId === projectId);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const live = rows.filter((row) => !row.deleted);

  const parents = new Map<string, string | null>();
  for (const row of live) parents.set(row.id, nearestLiveParent(row, byId));
  breakCycles(parents, byId);

  const childrenOf = new Map<string | null, StepRow[]>();
  for (const row of live) {
    const parentId = parents.get(row.id) ?? null;
    const siblings = childrenOf.get(parentId) ?? [];
    siblings.push(row);
    childrenOf.set(parentId, siblings);
  }

  const build = (parentId: string | null): Step[] =>
    (childrenOf.get(parentId) ?? []).sort(bySiblingOrder).map((row) => {
      const children = build(row.id);
      return {
        id: row.id,
        title: row.title,
        done: children.length ? children.every((child) => child.done) : row.done,
        collapsed: Boolean(collapsed[row.id]),
        children,
      };
    });

  return build(null);
}
