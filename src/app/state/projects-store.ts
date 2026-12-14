import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { nextHlc, observeHlc } from '../sync/hlc';
import { LocalState, emptyState, readLocalState } from '../sync/local-state';
import {
  ProjectRow,
  StepRow,
  buildTree,
  mergeProject,
  mergeStep,
  positionBetween,
} from '../sync/rows';
import { Project, Step } from './models';
import { StateStorage } from './storage';
import { hasExpandedParent, hasParent, progressOf } from './tree';

/** Ліміти з `check` у базі: довшу назву сервер відхилив би, і рядок застряг би в черзі. */
const STEP_TITLE_MAX = 500;
const PROJECT_NAME_MAX = 200;

function clamp(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('');
}

/** Позиція між сусідами; однакові позиції (одночасні вставки) не ламають вставку. */
function between(before: string | null, after: string | null): string {
  return after !== null && before !== null && !(before < after)
    ? positionBetween(before, null)
    : positionBetween(before, after);
}

/** Батько й сусіди кроку в тому дереві, яке бачить користувач. */
interface Placement {
  parentId: string | null;
  siblings: Step[];
  index: number;
}

function findPlacement(
  nodes: Step[],
  id: string,
  parentId: string | null = null,
): Placement | null {
  const index = nodes.findIndex((node) => node.id === id);
  if (index >= 0) return { parentId, siblings: nodes, index };
  for (const node of nodes) {
    const found = findPlacement(node.children, id, node.id);
    if (found) return found;
  }
  return null;
}

function findNode(nodes: Step[], id: string): Step | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found) return found;
  }
  return null;
}

function subtree(node: Step): Step[] {
  return [node, ...node.children.flatMap(subtree)];
}

/** Одна зміна стану: нові об'єкти рядків, мітки HLC і черга на відправку. */
class Change {
  readonly projects: Record<string, ProjectRow>;
  readonly steps: Record<string, StepRow>;
  readonly ui: LocalState['ui'];
  private readonly dirtyProjects: Set<string>;
  private readonly dirtySteps: Set<string>;
  private clock: string | null;

  constructor(
    private readonly base: LocalState,
    private readonly nowMs: number,
  ) {
    this.projects = { ...base.projects };
    this.steps = { ...base.steps };
    this.ui = { ...base.ui, collapsed: { ...base.ui.collapsed } };
    this.dirtyProjects = new Set(base.dirty.projects);
    this.dirtySteps = new Set(base.dirty.steps);
    this.clock = base.clock;
  }

  stamp(): string {
    this.clock = nextHlc(this.clock, this.nowMs, this.base.deviceId);
    return this.clock;
  }

  putProject(row: ProjectRow): void {
    this.projects[row.id] = row;
    this.dirtyProjects.add(row.id);
  }

  putStep(row: StepRow): void {
    this.steps[row.id] = row;
    this.dirtySteps.add(row.id);
  }

  result(): LocalState {
    return {
      ...this.base,
      clock: this.clock,
      projects: this.projects,
      steps: this.steps,
      dirty: { projects: [...this.dirtyProjects], steps: [...this.dirtySteps] },
      ui: this.ui,
    };
  }
}

/**
 * Проекти й кроки увійденого користувача.
 *
 * Дані — рядки з HLC-міткою на кожному полі (див. `src/app/sync/`); дерево для інтерфейсу
 * будується з них. Кожна зміна ставить мітку й додає рядок у чергу, яку відправляє
 * `SyncService`. Стан зберігається окремим файлом для кожного користувача (`StateStorage`).
 */
@Injectable({ providedIn: 'root' })
export class ProjectsStore {
  private readonly storage = inject(StateStorage);
  private readonly state = signal<LocalState>(emptyState());
  private readonly scope = signal<string | null>(null);
  private loaded = false;

  /** Дані користувача прочитано; до цього інтерфейс не показує проекти. */
  readonly ready = signal(false);
  readonly userId = this.scope.asReadonly();
  readonly cursor = computed(() => this.state().cursor);
  readonly dirtyCount = computed(
    () => this.state().dirty.projects.length + this.state().dirty.steps.length,
  );

  private readonly stepsByProject = computed(() => {
    const groups = new Map<string, StepRow[]>();
    for (const row of Object.values(this.state().steps)) {
      const rows = groups.get(row.projectId) ?? [];
      rows.push(row);
      groups.set(row.projectId, rows);
    }
    return groups;
  });

  /** Видимі проекти, новіші першими. */
  readonly projects = computed<Project[]>(() => {
    const { projects, ui } = this.state();
    const groups = this.stepsByProject();
    return Object.values(projects)
      .filter((row) => !row.deleted)
      .sort((a, b) =>
        a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : a.id < b.id ? -1 : 1,
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        steps: buildTree(groups.get(row.id) ?? [], row.id, ui.collapsed),
      }));
  });

  readonly selectedProjectId = computed(() => {
    const projects = this.projects();
    const wanted = this.state().ui.selectedProjectId;
    return projects.some((project) => project.id === wanted) ? wanted : (projects[0]?.id ?? null);
  });
  readonly selectedProject = computed(
    () => this.projects().find((project) => project.id === this.selectedProjectId()) ?? null,
  );
  readonly progress = computed(() => progressOf(this.selectedProject()?.steps ?? []));
  /** Чи є в проекті гілки, які можна згортати (кнопка «Згорнути все»). */
  readonly hasBranches = computed(() => hasParent(this.selectedProject()?.steps ?? []));
  readonly anyExpanded = computed(() => hasExpandedParent(this.selectedProject()?.steps ?? []));

  constructor() {
    effect(() => {
      const state = this.state();
      const scope = this.scope();
      // До завершення завантаження порожній стан не має затерти збережений файл.
      if (this.loaded && scope) this.storage.save(scope, JSON.stringify(state));
    });
  }

  /**
   * Відкриває дані користувача: під час старту (`app.config.ts`) і після входу (`App`).
   * Повторний виклик для того самого користувача нічого не робить.
   */
  async open(scope: string): Promise<void> {
    if (this.scope() === scope) return;
    await this.close();
    this.scope.set(scope);
    const raw = await this.storage.load(scope);
    // Поки файл читався, міг відбутися вихід або вхід іншого користувача.
    if (this.scope() !== scope) return;
    this.state.set(readLocalState(raw, scope, Date.now()) ?? emptyState());
    this.loaded = true;
    this.ready.set(true);
  }

  /** Після виходу: дописує останні зміни на диск і прибирає дані з пам'яті. */
  async close(): Promise<void> {
    const scope = this.scope();
    if (scope && this.loaded) {
      this.storage.save(scope, JSON.stringify(this.state()));
      await this.storage.flush();
    }
    this.loaded = false;
    this.scope.set(null);
    this.ready.set(false);
    this.state.set(emptyState());
  }

  progressOfProject(project: Project) {
    return progressOf(project.steps);
  }

  // --- Для синхронізації ---

  /** Черга на відправку; кроки впорядковані так, що батько йде раніше за дитину. */
  pendingRows(): { projects: ProjectRow[]; steps: StepRow[] } {
    const { projects, steps, dirty } = this.state();
    const depth = (row: StepRow): number => {
      let level = 0;
      const seen = new Set([row.id]);
      for (let parent = row.parentId; parent && !seen.has(parent); level++) {
        seen.add(parent);
        parent = steps[parent]?.parentId ?? null;
      }
      return level;
    };
    return {
      projects: dirty.projects.map((id) => projects[id]).filter(Boolean),
      steps: dirty.steps
        .map((id) => steps[id])
        .filter(Boolean)
        .map((row) => ({ row, level: depth(row) }))
        .sort((a, b) => a.level - b.level)
        .map(({ row }) => row),
    };
  }

  /** Сервер прийняв рядки: знімаємо з черги ті, що не змінилися, поки відправка була в дорозі. */
  markPushed(projects: ProjectRow[], steps: StepRow[]): void {
    this.state.update((state) => {
      const pushedProjects = new Set(
        projects.filter((row) => state.projects[row.id] === row).map((row) => row.id),
      );
      const pushedSteps = new Set(
        steps.filter((row) => state.steps[row.id] === row).map((row) => row.id),
      );
      return {
        ...state,
        dirty: {
          projects: state.dirty.projects.filter((id) => !pushedProjects.has(id)),
          steps: state.dirty.steps.filter((id) => !pushedSteps.has(id)),
        },
      };
    });
  }

  /** Зміни з хмари: злиття по полях, годинник підтягується; у чергу нічого не додається. */
  mergeRemote(projects: ProjectRow[], steps: StepRow[]): void {
    if (!projects.length && !steps.length) return;
    this.state.update((state) => {
      const nextProjects = { ...state.projects };
      const nextSteps = { ...state.steps };
      let clock = state.clock;
      for (const remote of projects) {
        nextProjects[remote.id] = mergeProject(nextProjects[remote.id], remote);
        clock = observeHlc(observeHlc(clock, remote.nameHlc), remote.deletedHlc);
      }
      for (const remote of steps) {
        nextSteps[remote.id] = mergeStep(nextSteps[remote.id], remote);
        for (const stamp of [
          remote.placementHlc,
          remote.titleHlc,
          remote.doneHlc,
          remote.deletedHlc,
        ]) {
          clock = observeHlc(clock, stamp);
        }
      }
      return { ...state, clock, projects: nextProjects, steps: nextSteps };
    });
  }

  setCursor(cursor: string): void {
    this.state.update((state) => ({ ...state, cursor }));
  }

  // --- Проекти ---

  selectProject(id: string): void {
    this.state.update((state) => ({ ...state, ui: { ...state.ui, selectedProjectId: id } }));
  }

  /** Назва обов'язкова: інтерфейс питає її у вікні (`ProjectDialogs.create`). */
  addProject(name: string): string {
    const id = crypto.randomUUID();
    // Список — новіші першими, і новий проект має стати першим, навіть якщо годинник цього
    // пристрою відстає від того, де створено найновіший, або показує ту саму мілісекунду.
    const newest = Math.max(
      0,
      ...Object.values(this.state().projects)
        .map((row) => Date.parse(row.createdAt))
        .filter(Number.isFinite),
    );
    const createdAt = new Date(Math.max(Date.now(), newest + 1)).toISOString();
    this.change((change, ownerId) => {
      const stamp = change.stamp();
      change.putProject({
        id,
        ownerId,
        name: clamp(name, PROJECT_NAME_MAX),
        nameHlc: stamp,
        deleted: false,
        deletedHlc: stamp,
        createdAt,
        updatedAt: null,
      });
      change.ui.selectedProjectId = id;
    });
    return id;
  }

  renameProject(id: string, name: string): void {
    const trimmed = clamp(name.trim(), PROJECT_NAME_MAX);
    const row = this.state().projects[id];
    if (!trimmed || !row || row.name === trimmed) return;
    this.change((change) => change.putProject({ ...row, name: trimmed, nameHlc: change.stamp() }));
  }

  deleteProject(id: string): void {
    const row = this.state().projects[id];
    if (!row) return;
    this.change((change) => {
      change.putProject({ ...row, deleted: true, deletedHlc: change.stamp() });
      if (change.ui.selectedProjectId === id) change.ui.selectedProjectId = null;
    });
  }

  // --- Кроки ---

  addRootStep(title = ''): string {
    const roots = this.selectedProject()?.steps ?? [];
    const last = roots.at(-1);
    return this.createStep(null, between(last ? this.positionOf(last.id) : null, null), title);
  }

  addSibling(afterId: string, title = ''): string {
    const placement = this.placementOf(afterId);
    if (!placement) return this.addRootStep(title);
    const next = placement.siblings[placement.index + 1];
    const position = between(this.positionOf(afterId), next ? this.positionOf(next.id) : null);
    return this.createStep(placement.parentId, position, title);
  }

  addChild(parentId: string, title = ''): string {
    const parent = this.nodeOf(parentId);
    const last = parent?.children.at(-1);
    const id = this.createStep(
      parentId,
      between(last ? this.positionOf(last.id) : null, null),
      title,
    );
    this.expand(parentId);
    return id;
  }

  rename(id: string, title: string): void {
    const row = this.state().steps[id];
    const next = clamp(title.trim(), STEP_TITLE_MAX);
    if (!row || row.title === next) return;
    this.change((change) => change.putStep({ ...row, title: next, titleHlc: change.stamp() }));
  }

  /** Позначає видаленим крок і все, що під ним видно. */
  remove(id: string): void {
    const node = this.nodeOf(id);
    if (!node) return;
    this.change((change) => {
      const stamp = change.stamp();
      for (const item of subtree(node)) {
        change.putStep({ ...change.steps[item.id], deleted: true, deletedHlc: stamp });
      }
    });
  }

  /** Перемикає крок; у кроку з підкроками — усі листки гілки разом. */
  toggleDone(id: string): void {
    const node = this.nodeOf(id);
    if (!node) return;
    const done = !node.done;
    const leaves = subtree(node).filter((item) => item.children.length === 0);
    this.change((change) => {
      const stamp = change.stamp();
      for (const leaf of leaves) {
        change.putStep({ ...change.steps[leaf.id], done, doneHlc: stamp });
      }
    });
  }

  toggleCollapsed(id: string): void {
    this.state.update((state) => {
      const collapsed = { ...state.ui.collapsed };
      if (collapsed[id]) delete collapsed[id];
      else collapsed[id] = true;
      return { ...state, ui: { ...state.ui, collapsed } };
    });
  }

  setAllCollapsed(collapsed: boolean): void {
    const parents = (this.selectedProject()?.steps ?? [])
      .flatMap(subtree)
      .filter((node) => node.children.length > 0);
    this.state.update((state) => {
      const next = { ...state.ui.collapsed };
      for (const node of parents) {
        if (collapsed) next[node.id] = true;
        else delete next[node.id];
      }
      return { ...state, ui: { ...state.ui, collapsed: next } };
    });
  }

  /** Робить крок останнім підкроком попереднього сусіда. */
  indent(id: string): void {
    const placement = this.placementOf(id);
    if (!placement || placement.index === 0) return;
    const newParent = placement.siblings[placement.index - 1];
    const last = newParent.children.at(-1);
    this.move(id, newParent.id, between(last ? this.positionOf(last.id) : null, null));
    this.expand(newParent.id);
  }

  /** Піднімає крок на рівень батька, відразу після нього. */
  outdent(id: string): void {
    const placement = this.placementOf(id);
    if (!placement?.parentId) return;
    const parentPlacement = this.placementOf(placement.parentId);
    if (!parentPlacement) return;
    const next = parentPlacement.siblings[parentPlacement.index + 1];
    const position = between(
      this.positionOf(placement.parentId),
      next ? this.positionOf(next.id) : null,
    );
    this.move(id, parentPlacement.parentId, position);
  }

  // --- Допоміжне ---

  private change(fn: (change: Change, ownerId: string) => void): void {
    const ownerId = this.scope();
    if (!ownerId || !this.loaded) return;
    const change = new Change(this.state(), Date.now());
    fn(change, ownerId);
    this.state.set(change.result());
  }

  private createStep(parentId: string | null, position: string, title: string): string {
    const projectId = this.selectedProjectId();
    const id = crypto.randomUUID();
    if (!projectId) return id;
    this.change((change, ownerId) => {
      const stamp = change.stamp();
      change.putStep({
        id,
        projectId,
        ownerId,
        parentId,
        position,
        placementHlc: stamp,
        title: clamp(title.trim(), STEP_TITLE_MAX),
        titleHlc: stamp,
        done: false,
        doneHlc: stamp,
        deleted: false,
        deletedHlc: stamp,
        updatedAt: null,
      });
    });
    return id;
  }

  private move(id: string, parentId: string | null, position: string): void {
    const row = this.state().steps[id];
    if (!row) return;
    this.change((change) =>
      change.putStep({ ...row, parentId, position, placementHlc: change.stamp() }),
    );
  }

  private expand(id: string): void {
    if (this.state().ui.collapsed[id]) this.toggleCollapsed(id);
  }

  private positionOf(id: string): string | null {
    return this.state().steps[id]?.position ?? null;
  }

  private placementOf(id: string): Placement | null {
    return findPlacement(this.selectedProject()?.steps ?? [], id);
  }

  private nodeOf(id: string): Step | null {
    return findNode(this.selectedProject()?.steps ?? [], id);
  }
}
