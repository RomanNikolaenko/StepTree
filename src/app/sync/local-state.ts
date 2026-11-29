import { Project, Step } from '../state/models';
import { newDeviceId, nextHlc } from './hlc';
import { ProjectRow, StepRow, positionsFor } from './rows';

/** Локальний стан користувача (файл `projects-<id>.json`), формат версії 2. */
export interface LocalState {
  version: 2;
  /** Частина HLC-міток цього комп'ютера. */
  deviceId: string;
  /** Остання видана або побачена HLC-мітка. */
  clock: string | null;
  projects: Record<string, ProjectRow>;
  steps: Record<string, StepRow>;
  /** Черга на відправку: id рядків зі змінами, яких ще не прийняв сервер. */
  dirty: { projects: string[]; steps: string[] };
  /** max(updated_at) з останньої докачки; null — потрібна повна докачка. */
  cursor: string | null;
  /** Особисте для цього комп'ютера, не синхронізується. */
  ui: { selectedProjectId: string | null; collapsed: Record<string, true> };
}

/** Стан до появи синхронізації: дерево проектів, як у `ProjectsStore` до версії 2. */
interface StateV1 {
  projects: Project[];
  selectedProjectId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function emptyState(deviceId: string = newDeviceId()): LocalState {
  return {
    version: 2,
    deviceId,
    clock: null,
    projects: {},
    steps: {},
    dirty: { projects: [], steps: [] },
    cursor: null,
    ui: { selectedProjectId: null, collapsed: {} },
  };
}

/**
 * Читає вміст файлу стану: версію 2 повертає як є, версію 1 конвертує в рядки (усе в черзі
 * на відправку — так локальні проекти потрапляють в акаунт), будь-що інше — null.
 */
export function readLocalState(
  raw: string | null,
  ownerId: string,
  nowMs: number,
): LocalState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (isStateV2(parsed)) return parsed;
  if (isStateV1(parsed)) return fromV1(parsed, ownerId, nowMs);
  return null;
}

function isStateV2(value: unknown): value is LocalState {
  const state = value as LocalState | null;
  return (
    typeof state === 'object' &&
    state !== null &&
    state.version === 2 &&
    typeof state.projects === 'object' &&
    typeof state.steps === 'object' &&
    Array.isArray(state.dirty?.projects) &&
    Array.isArray(state.dirty?.steps)
  );
}

function isStateV1(value: unknown): value is StateV1 {
  const state = value as StateV1 | null;
  return typeof state === 'object' && state !== null && Array.isArray(state.projects);
}

function fromV1(v1: StateV1, ownerId: string, nowMs: number): LocalState {
  const state = emptyState();
  const stamp = nextHlc(null, nowMs, state.deviceId);
  state.clock = stamp;

  // Старий `newId` міг видати не-UUID, а база приймає лише UUID.
  const ids = new Map<string, string>();
  const idFor = (id: string) => {
    if (!ids.has(id)) ids.set(id, UUID.test(id) ? id : crypto.randomUUID());
    return ids.get(id)!;
  };

  v1.projects.forEach((project, index) => {
    const projectId = idFor(project.id);
    state.projects[projectId] = {
      id: projectId,
      ownerId,
      name: project.name,
      nameHlc: stamp,
      deleted: false,
      deletedHlc: stamp,
      // Новіші — першими: перший проект версії 1 отримує найпізніший час.
      createdAt: new Date(nowMs - index).toISOString(),
      updatedAt: null,
    };
    state.dirty.projects.push(projectId);

    const addSteps = (steps: Step[], parentId: string | null) => {
      const positions = positionsFor(steps.length);
      steps.forEach((step, i) => {
        const id = idFor(step.id);
        state.steps[id] = {
          id,
          projectId,
          ownerId,
          parentId,
          position: positions[i],
          placementHlc: stamp,
          title: step.title,
          titleHlc: stamp,
          // У кроку з підкроками `done` обчислюється з дітей; зберігаємо лише листки.
          done: step.children.length ? false : step.done,
          doneHlc: stamp,
          deleted: false,
          deletedHlc: stamp,
          updatedAt: null,
        };
        state.dirty.steps.push(id);
        if (step.collapsed) state.ui.collapsed[id] = true;
        addSteps(step.children, id);
      });
    };
    addSteps(project.steps, null);
  });

  state.ui.selectedProjectId = v1.selectedProjectId
    ? (ids.get(v1.selectedProjectId) ?? null)
    : null;
  return state;
}
