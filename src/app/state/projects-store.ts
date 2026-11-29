import { Injectable, computed, effect, inject, signal } from '@angular/core';
// Тимчасово (до Task 5): демо-дані переїхали у тестові фікстури.
import { sampleProjects as demoProjects } from '../testing/sample-projects';
import { Project, Step } from './models';
import { StateStorage } from './storage';
import {
  appendChild,
  findParent,
  findStep,
  hasExpandedParent,
  hasParent,
  insertAfter,
  mapStep,
  newId,
  newStep,
  normalize,
  progressOf,
  removeStep,
  setCollapsedAll,
  setDoneDeep,
  siblingsOf,
} from './tree';

interface Snapshot {
  projects: Project[];
  selectedProjectId: string | null;
}

function emptySnapshot(): Snapshot {
  return { projects: [], selectedProjectId: null };
}

function parse(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const snapshot = JSON.parse(raw) as Snapshot;
    return Array.isArray(snapshot.projects) ? snapshot : null;
  } catch {
    // Пошкоджений файл — починаємо з демо-даних.
    return null;
  }
}

function demoSnapshot(): Snapshot {
  const projects = demoProjects();
  return { projects, selectedProjectId: projects[0]?.id ?? null };
}

/**
 * Стан застосунку: проекти та їхні кроки увійденого користувача.
 * Зберігається окремим файлом для кожного користувача через команди Tauri (див. `StateStorage`).
 * Пізніше ці ж операції переїдуть на PostgreSQL.
 */
@Injectable({ providedIn: 'root' })
export class ProjectsStore {
  private readonly storage = inject(StateStorage);
  private readonly snapshot = signal(emptySnapshot());
  /** Чиї дані відкриті зараз (id користувача Supabase); null — нікого не впущено. */
  private scope: string | null = null;
  private loaded = false;

  /** Дані користувача прочитано; до цього інтерфейс не показує проекти. */
  readonly ready = signal(false);
  readonly projects = computed(() => this.snapshot().projects);
  readonly selectedProjectId = computed(() => this.snapshot().selectedProjectId);
  readonly selectedProject = computed(
    () => this.projects().find((project) => project.id === this.selectedProjectId()) ?? null,
  );
  readonly progress = computed(() => progressOf(this.selectedProject()?.steps ?? []));
  /** Чи є в проекті гілки, які можна згортати (кнопка «Згорнути все»). */
  readonly hasBranches = computed(() => hasParent(this.selectedProject()?.steps ?? []));
  readonly anyExpanded = computed(() => hasExpandedParent(this.selectedProject()?.steps ?? []));

  constructor() {
    effect(() => {
      const snapshot = this.snapshot();
      // До завершення завантаження порожній стан не має затерти збережений файл.
      if (this.loaded && this.scope) this.storage.save(this.scope, JSON.stringify(snapshot));
    });
  }

  /**
   * Відкриває дані користувача: під час старту (`app.config.ts`) і після входу (`App`).
   * Повторний виклик для того самого користувача нічого не робить.
   */
  async open(scope: string): Promise<void> {
    if (this.scope === scope) return;
    await this.close();
    this.scope = scope;
    const raw = await this.storage.load(scope);
    // Поки файл читався, міг відбутися вихід або вхід іншого користувача.
    if (this.scope !== scope) return;
    this.snapshot.set(parse(raw) ?? demoSnapshot());
    this.loaded = true;
    this.ready.set(true);
  }

  /** Після виходу: дописує останні зміни на диск і прибирає дані з пам'яті. */
  async close(): Promise<void> {
    const scope = this.scope;
    if (scope && this.loaded) {
      this.storage.save(scope, JSON.stringify(this.snapshot()));
      await this.storage.flush();
    }
    this.scope = null;
    this.loaded = false;
    this.ready.set(false);
    this.snapshot.set(emptySnapshot());
  }

  progressOfProject(project: Project) {
    return progressOf(project.steps);
  }

  // --- Проекти ---

  selectProject(id: string): void {
    this.snapshot.update((state) => ({ ...state, selectedProjectId: id }));
  }

  addProject(name = 'Новий проект'): string {
    const project: Project = { id: newId(), name, steps: [] };
    // Новий проект стає першим у списку — там, де його відразу видно.
    this.snapshot.update((state) => ({
      projects: [project, ...state.projects],
      selectedProjectId: project.id,
    }));
    return project.id;
  }

  renameProject(id: string, name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    this.snapshot.update((state) => ({
      ...state,
      projects: state.projects.map((project) =>
        project.id === id ? { ...project, name: trimmed } : project,
      ),
    }));
  }

  deleteProject(id: string): void {
    this.snapshot.update((state) => {
      const projects = state.projects.filter((project) => project.id !== id);
      const selectedProjectId =
        state.selectedProjectId === id ? (projects[0]?.id ?? null) : state.selectedProjectId;
      return { projects, selectedProjectId };
    });
  }

  // --- Кроки ---

  addRootStep(title = ''): string {
    const step = newStep(title);
    this.updateSteps((steps) => [...steps, step]);
    return step.id;
  }

  addSibling(afterId: string, title = ''): string {
    const step = newStep(title);
    this.updateSteps((steps) => insertAfter(steps, afterId, step));
    return step.id;
  }

  addChild(parentId: string, title = ''): string {
    const step = newStep(title);
    this.updateSteps((steps) => appendChild(steps, parentId, step));
    return step.id;
  }

  rename(id: string, title: string): void {
    this.updateSteps((steps) => mapStep(steps, id, (step) => ({ ...step, title: title.trim() })));
  }

  remove(id: string): void {
    this.updateSteps((steps) => removeStep(steps, id));
  }

  /** Перемикає крок разом з усіма підкроками; стан батьків перераховується. */
  toggleDone(id: string): void {
    this.updateSteps((steps) => {
      const step = findStep(steps, id);
      if (!step) return steps;
      return mapStep(steps, id, (current) => setDoneDeep(current, !current.done));
    });
  }

  toggleCollapsed(id: string): void {
    this.updateSteps((steps) =>
      mapStep(steps, id, (step) => ({ ...step, collapsed: !step.collapsed })),
    );
  }

  setAllCollapsed(collapsed: boolean): void {
    this.updateSteps((steps) => setCollapsedAll(steps, collapsed));
  }

  /** Робить крок підкроком попереднього сусіда. */
  indent(id: string): void {
    this.updateSteps((steps) => {
      const siblings = siblingsOf(steps, id);
      const index = siblings.findIndex((step) => step.id === id);
      if (index <= 0) return steps;
      const node = siblings[index];
      const previousId = siblings[index - 1].id;
      return appendChild(removeStep(steps, id), previousId, node);
    });
  }

  /** Піднімає крок на рівень батька, розміщуючи відразу після нього. */
  outdent(id: string): void {
    this.updateSteps((steps) => {
      const parent = findParent(steps, id);
      const node = findStep(steps, id);
      if (!parent || !node) return steps;
      return insertAfter(removeStep(steps, id), parent.id, node);
    });
  }

  private updateSteps(fn: (steps: Step[]) => Step[]): void {
    const projectId = this.selectedProjectId();
    if (!projectId) return;
    this.snapshot.update((state) => ({
      ...state,
      projects: state.projects.map((project) =>
        project.id === projectId ? { ...project, steps: normalize(fn(project.steps)) } : project,
      ),
    }));
  }
}
