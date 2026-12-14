import { TestBed } from '@angular/core/testing';
import { StepRow } from '../sync/rows';
import { sampleProjects } from '../testing/sample-projects';
import { Step } from './models';
import { ProjectsStore } from './projects-store';

const USER = '0b9f3c2e-5a61-4c1e-9d3a-2f7e8c4b1a90';

function seedVersion1(userId = USER) {
  const projects = sampleProjects();
  localStorage.setItem(
    `step-tree.v1:${userId}`,
    JSON.stringify({ projects, selectedProjectId: projects[0].id }),
  );
  return projects;
}

function countSteps(steps: Step[]): number {
  return steps.reduce((total, step) => total + 1 + countSteps(step.children), 0);
}

/** Відкритий стор із проектами з макету, черга вже «відправлена». */
async function openSynced(): Promise<ProjectsStore> {
  seedVersion1();
  const store = TestBed.inject(ProjectsStore);
  await store.open(USER);
  const pending = store.pendingRows();
  store.markPushed(pending.projects, pending.steps);
  return store;
}

function pendingStep(store: ProjectsStore, id: string): StepRow | undefined {
  return store.pendingRows().steps.find((row) => row.id === id);
}

describe('ProjectsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('starts empty for a new user', async () => {
    const store = TestBed.inject(ProjectsStore);
    await store.open(USER);

    expect(store.projects()).toEqual([]);
    expect(store.dirtyCount()).toBe(0);
    expect(store.userId()).toBe(USER);
  });

  it('opens a version 1 file and queues everything for upload', async () => {
    const projects = seedVersion1();
    const store = TestBed.inject(ProjectsStore);
    await store.open(USER);

    const steps = projects.reduce((total, project) => total + countSteps(project.steps), 0);
    expect(store.projects().map((p) => p.name)).toEqual([
      'StepTree',
      'Лендінг студії',
      'Мобільний клієнт',
    ]);
    expect(store.dirtyCount()).toBe(projects.length + steps);
  });

  it('stamps and queues every edit', async () => {
    const store = await openSynced();
    const step = store.selectedProject()!.steps[0];
    expect(store.dirtyCount()).toBe(0);

    store.rename(step.id, 'X');
    const first = pendingStep(store, step.id)!;
    store.rename(step.id, 'Y');
    const second = pendingStep(store, step.id)!;

    expect(first.title).toBe('X');
    expect(second.titleHlc > first.titleHlc).toBe(true);
    expect(store.dirtyCount()).toBe(1);
  });

  it('toggling a parent stamps every live leaf', async () => {
    const store = await openSynced();
    const parent = store.selectedProject()!.steps[1]; // Модель даних: 1 з 3
    const leafIds = parent.children.map((child) => child.id);

    store.toggleDone(parent.id);

    const pending = store.pendingRows().steps;
    expect(pending.map((row) => row.id).sort()).toEqual([...leafIds].sort());
    expect(pending.every((row) => row.done)).toBe(true);
    expect(store.selectedProject()!.steps[1].done).toBe(true);
  });

  it('removing a step marks it and its descendants deleted', async () => {
    const store = await openSynced();
    const branch = store.selectedProject()!.steps[2]; // Інтерфейс з підгілкою
    const total = 1 + countSteps(branch.children);

    store.remove(branch.id);

    expect(store.selectedProject()!.steps.map((s) => s.id)).not.toContain(branch.id);
    const pending = store.pendingRows().steps;
    expect(pending).toHaveLength(total);
    expect(pending.every((row) => row.deleted)).toBe(true);
  });

  it('indent and outdent move with new positions', async () => {
    const store = await openSynced();
    const [first, second] = store.selectedProject()!.steps;

    store.indent(second.id);
    const indented = pendingStep(store, second.id)!;
    const firstNode = store.selectedProject()!.steps[0];
    expect(indented.parentId).toBe(first.id);
    expect(firstNode.children.at(-1)!.id).toBe(second.id);

    store.outdent(second.id);
    const outdented = pendingStep(store, second.id)!;
    expect(outdented.parentId).toBeNull();
    expect(outdented.placementHlc > indented.placementHlc).toBe(true);
    expect(
      store
        .selectedProject()!
        .steps.map((s) => s.id)
        .slice(0, 2),
    ).toEqual([first.id, second.id]);
  });

  it('orders pending steps parents first', async () => {
    const store = await openSynced();
    const parentId = store.addRootStep('Новий батько');
    const childId = store.addChild(parentId, 'Новий підкрок');
    const grandchildId = store.addChild(childId, 'Ще глибше');

    const ids = store.pendingRows().steps.map((row) => row.id);
    expect(ids.indexOf(parentId)).toBeLessThan(ids.indexOf(childId));
    expect(ids.indexOf(childId)).toBeLessThan(ids.indexOf(grandchildId));
  });

  it('markPushed keeps rows edited during a push dirty', async () => {
    const store = await openSynced();
    const [a, b] = store.selectedProject()!.steps;
    store.rename(a.id, 'A1');
    store.rename(b.id, 'B1');
    const inFlight = store.pendingRows();

    store.rename(b.id, 'B2'); // змінено, поки відправка в дорозі
    store.markPushed(inFlight.projects, inFlight.steps);

    expect(store.pendingRows().steps.map((row) => row.id)).toEqual([b.id]);
  });

  it('mergeRemote applies newer fields without queueing them', async () => {
    const store = await openSynced();
    store.rename(store.selectedProject()!.steps[0].id, 'Локально');
    const local = store.pendingRows().steps[0];
    store.markPushed([], [local]);
    const remoteStamp = '009999999999999-00000-bbbbbbbb';

    store.mergeRemote([], [{ ...local, title: 'З іншого комп’ютера', titleHlc: remoteStamp }]);

    expect(store.selectedProject()!.steps[0].title).toBe('З іншого комп’ютера');
    expect(store.dirtyCount()).toBe(0);
    store.rename(local.id, 'Після злиття');
    expect(pendingStep(store, local.id)!.titleHlc > remoteStamp).toBe(true);
  });

  it('keeps the queue across close and open', async () => {
    const store = await openSynced();
    store.rename(store.selectedProject()!.steps[0].id, 'Не відправлено');

    await store.close();
    await store.open(USER);

    expect(store.dirtyCount()).toBe(1);
    expect(store.selectedProject()!.steps[0].title).toBe('Не відправлено');
  });

  it('collapsing is personal and never queued', async () => {
    const store = await openSynced();
    const parent = store.selectedProject()!.steps[0];

    store.toggleCollapsed(parent.id);
    store.setAllCollapsed(true);

    expect(store.selectedProject()!.steps[0].collapsed).toBe(true);
    expect(store.dirtyCount()).toBe(0);
  });

  it('clamps titles to the database limits', async () => {
    const store = await openSynced();
    const step = store.selectedProject()!.steps[0];
    const project = store.selectedProject()!;

    store.rename(step.id, 'я'.repeat(600));
    store.renameProject(project.id, 'я'.repeat(300));

    expect(store.selectedProject()!.steps[0].title).toHaveLength(500);
    expect(store.selectedProject()!.name).toHaveLength(200);
  });

  it('puts a new project first and selects it', async () => {
    const store = await openSynced();
    const id = store.addProject('Новий проект');

    expect(store.projects()[0].id).toBe(id);
    expect(store.selectedProjectId()).toBe(id);
    expect(store.pendingRows().projects.map((row) => row.id)).toEqual([id]);
  });

  // Час створення ставить пристрій. Новий проект усе одно має стати першим, навіть якщо годинник
  // цього пристрою відстає від пристрою, де створено найновіший проект, або час той самий до мілісекунди.
  it('puts a new project first even when the clock is behind', async () => {
    const store = await openSynced();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() - 60_000);
    try {
      for (let i = 0; i < 20; i++) {
        const id = store.addProject(`Новий ${i}`);
        expect(store.projects()[0].id).toBe(id);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('deleting a project hides it and selects the next one', async () => {
    const store = await openSynced();
    const [first, second] = store.projects();

    store.deleteProject(first.id);

    expect(store.projects().map((p) => p.id)).not.toContain(first.id);
    expect(store.selectedProjectId()).toBe(second.id);
    expect(store.pendingRows().projects[0].deleted).toBe(true);
  });
});
