import { Project, Step } from '../state/models';
import { sampleProjects } from '../testing/sample-projects';
import { LocalState, emptyState, readLocalState } from './local-state';

const OWNER = '0b9f3c2e-5a61-4c1e-9d3a-2f7e8c4b1a90';
const NOW = 1_764_400_000_000;

function allSteps(steps: Step[]): Step[] {
  return steps.flatMap((step) => [step, ...allSteps(step.children)]);
}

function v1(projects: Project[], selectedProjectId: string | null): string {
  return JSON.stringify({ projects, selectedProjectId });
}

describe('local state', () => {
  it('keeps a version 2 state as is', () => {
    const state: LocalState = {
      ...emptyState('a1b2c3d4'),
      clock: '001764400000000-00003-a1b2c3d4',
      cursor: '2026-11-29T10:00:00.000Z',
      dirty: { projects: ['p'], steps: [] },
      ui: { selectedProjectId: 'p', collapsed: { s: true } },
    };

    expect(readLocalState(JSON.stringify(state), OWNER, NOW)).toEqual(state);
  });

  it('converts a version 1 tree into dirty rows owned by the user', () => {
    const projects = sampleProjects();
    const first = projects[0];
    first.steps[0].collapsed = true;
    const v1Steps = projects.flatMap((project) => allSteps(project.steps));

    const state = readLocalState(v1(projects, projects[1].id), OWNER, NOW)!;

    expect(state.version).toBe(2);
    expect(Object.keys(state.projects)).toHaveLength(3);
    expect(Object.keys(state.steps)).toHaveLength(v1Steps.length);
    expect(Object.values(state.projects).every((row) => row.ownerId === OWNER)).toBe(true);
    expect(Object.values(state.steps).every((row) => row.ownerId === OWNER)).toBe(true);
    expect(state.dirty.projects.sort()).toEqual(projects.map((p) => p.id).sort());
    expect(state.dirty.steps.sort()).toEqual(v1Steps.map((s) => s.id).sort());

    // Порядок сусідів: позиції зростають у порядку версії 1.
    const topLevel = first.steps.map((step) => state.steps[step.id]);
    expect(topLevel.every((row) => row.parentId === null && row.projectId === first.id)).toBe(true);
    for (let i = 1; i < topLevel.length; i++) {
      expect(topLevel[i - 1].position < topLevel[i].position).toBe(true);
    }
    const nested = first.steps[0].children[0];
    expect(state.steps[nested.id].parentId).toBe(first.steps[0].id);

    // `done` листків збережено.
    const leaves = v1Steps.filter((step) => step.children.length === 0);
    expect(leaves.every((leaf) => state.steps[leaf.id].done === leaf.done)).toBe(true);

    expect(state.ui.collapsed).toEqual({ [first.steps[0].id]: true });
    expect(state.ui.selectedProjectId).toBe(projects[1].id);

    // Порядок проектів: новіші за createdAt — першими.
    const order = Object.values(state.projects)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((row) => row.id);
    expect(order).toEqual(projects.map((p) => p.id));

    expect(state.clock).not.toBeNull();
    expect(state.cursor).toBeNull();
    expect(state.deviceId).toMatch(/^[0-9a-f]{8}$/);
  });

  it('replaces version 1 ids that are not UUIDs', () => {
    const child: Step = {
      id: 'id-child',
      title: 'Дитина',
      done: true,
      collapsed: false,
      children: [],
    };
    const parent: Step = {
      id: 'id-parent',
      title: 'Батько',
      done: true,
      collapsed: true,
      children: [child],
    };
    const project: Project = { id: 'id-project', name: 'Старий', steps: [parent] };

    const state = readLocalState(v1([project], 'id-project'), OWNER, NOW)!;

    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const [projectId] = Object.keys(state.projects);
    const rows = Object.values(state.steps);
    const parentRow = rows.find((row) => row.title === 'Батько')!;
    const childRow = rows.find((row) => row.title === 'Дитина')!;
    expect(projectId).toMatch(uuid);
    expect(parentRow.id).toMatch(uuid);
    expect(childRow.parentId).toBe(parentRow.id);
    expect(childRow.projectId).toBe(projectId);
    expect(state.ui.selectedProjectId).toBe(projectId);
    expect(state.ui.collapsed).toEqual({ [parentRow.id]: true });
  });

  it('treats unreadable files as empty state', () => {
    expect(readLocalState('{oops', OWNER, NOW)).toBeNull();
    expect(readLocalState(null, OWNER, NOW)).toBeNull();
    expect(readLocalState('{"something":"else"}', OWNER, NOW)).toBeNull();
  });

  it('starts an empty state with nothing queued', () => {
    const state = emptyState();
    expect(state.projects).toEqual({});
    expect(state.dirty).toEqual({ projects: [], steps: [] });
    expect(state.deviceId).toMatch(/^[0-9a-f]{8}$/);
  });
});
