import { TestBed } from '@angular/core/testing';
import { ProjectsStore } from '../state/projects-store';
import { sampleProjects } from '../testing/sample-projects';
import { FakeRemote } from './fake-remote';
import { nextHlc } from './hlc';
import { LocalState, emptyState } from './local-state';
import { REMOTE_API } from './remote';
import { ProjectRow, StepRow, positionsFor } from './rows';
import { SyncService } from './sync.service';

const USER = '0b9f3c2e-5a61-4c1e-9d3a-2f7e8c4b1a90';
const KEY = `step-tree.v1:${USER}`;

async function setup(seed: 'sample' | LocalState | null = 'sample', remote = new FakeRemote()) {
  if (seed === 'sample') {
    const projects = sampleProjects();
    localStorage.setItem(KEY, JSON.stringify({ projects, selectedProjectId: projects[0].id }));
  } else if (seed) {
    localStorage.setItem(KEY, JSON.stringify(seed));
  }
  TestBed.configureTestingModule({ providers: [{ provide: REMOTE_API, useValue: remote }] });
  const store = TestBed.inject(ProjectsStore);
  await store.open(USER);
  const sync = TestBed.inject(SyncService);
  return { remote, store, sync };
}

/** Дає виконатися відкладеним промісам (без таймерів). */
async function until(condition: () => boolean) {
  for (let i = 0; i < 100 && !condition(); i++) await Promise.resolve();
}

/** Проект із 400 кроків верхнього рівня по 2 підкроки; у черзі діти стоять перед батьками. */
function bigState(): LocalState {
  const state = emptyState('a1b2c3d4');
  const stamp = nextHlc(null, Date.now() - 60_000, state.deviceId);
  state.clock = stamp;
  const projectId = crypto.randomUUID();
  state.projects[projectId] = {
    id: projectId,
    ownerId: USER,
    name: 'Великий',
    nameHlc: stamp,
    deleted: false,
    deletedHlc: stamp,
    createdAt: '2026-11-29T09:00:00.000Z',
    updatedAt: null,
  };
  state.dirty.projects.push(projectId);
  const row = (parentId: string | null, position: string): StepRow => ({
    id: crypto.randomUUID(),
    projectId,
    ownerId: USER,
    parentId,
    position,
    placementHlc: stamp,
    title: 'Крок',
    titleHlc: stamp,
    done: false,
    doneHlc: stamp,
    deleted: false,
    deletedHlc: stamp,
    updatedAt: null,
  });
  const roots: string[] = [];
  const children: string[] = [];
  for (const position of positionsFor(400)) {
    const root = row(null, position);
    state.steps[root.id] = root;
    roots.push(root.id);
    for (const childPosition of positionsFor(2)) {
      const child = row(root.id, childPosition);
      state.steps[child.id] = child;
      children.push(child.id);
    }
  }
  state.dirty.steps = [...children, ...roots];
  return state;
}

/** Проект із двома кроками, записаний на сервер «з іншого комп'ютера». */
function serverProject(remote: FakeRemote): { project: ProjectRow; steps: StepRow[] } {
  const stamp = nextHlc(null, Date.now() - 60_000, 'bbbbbbbb');
  const project: ProjectRow = {
    id: crypto.randomUUID(),
    ownerId: USER,
    name: 'З ноутбука',
    nameHlc: stamp,
    deleted: false,
    deletedHlc: stamp,
    createdAt: '2026-11-28T09:00:00.000Z',
    updatedAt: null,
  };
  const [p1, p2] = positionsFor(2);
  const steps = [p1, p2].map((position, i): StepRow => ({
    id: crypto.randomUUID(),
    projectId: project.id,
    ownerId: USER,
    parentId: null,
    position,
    placementHlc: stamp,
    title: `Крок ${i + 1}`,
    titleHlc: stamp,
    done: false,
    doneHlc: stamp,
    deleted: false,
    deletedHlc: stamp,
    updatedAt: null,
  }));
  remote.writeFromAnotherComputer([project], steps);
  return { project, steps };
}

describe('SyncService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('uploads the queue and empties it', async () => {
    const { remote, store, sync } = await setup();
    const queued = store.dirtyCount();

    await sync.syncNow();

    expect(remote.projects.size).toBe(3);
    expect(remote.projects.size + remote.steps.size).toBe(queued);
    expect(store.dirtyCount()).toBe(0);
    expect(sync.status().state).toBe('idle');
  });

  it('pushes 1200 steps in batches of 500, parents first', async () => {
    const { remote, store, sync } = await setup(bigState());

    await sync.syncNow();

    expect(remote.calls.upsertSteps.map((batch) => batch.length)).toEqual([500, 500, 200]);
    const sent = new Set<string>();
    for (const row of remote.calls.upsertSteps.flat()) {
      if (row.parentId) expect(sent.has(row.parentId)).toBe(true);
      sent.add(row.id);
    }
    expect(store.dirtyCount()).toBe(0);
  });

  it('keeps rows edited during a push dirty', async () => {
    const { remote, store, sync } = await setup();
    const release = remote.hold();
    const syncing = sync.syncNow();
    await until(() => remote.calls.upsertProjects.length > 0);

    const stepId = store.selectedProject()!.steps[0].id;
    store.rename(stepId, 'Змінено під час відправки');
    release();
    await syncing;

    expect(store.pendingRows().steps.map((row) => row.id)).toEqual([stepId]);
    expect(store.pendingRows().projects).toEqual([]);
  });

  it('pulls with a one minute overlap', async () => {
    const { remote, store, sync } = await setup();
    await sync.syncNow();
    const cursor = store.cursor()!;
    expect(cursor).not.toBeNull();

    await sync.syncNow();

    const last = remote.calls.pullSteps.at(-1)!;
    expect(Date.parse(last.since!)).toBe(Date.parse(cursor) - 60_000);
  });

  it('merges changes from another computer', async () => {
    const { remote, store, sync } = await setup();
    await sync.syncNow();
    const stepId = store.selectedProject()!.steps[0].id;
    const serverRow = remote.steps.get(stepId)!;
    remote.writeFromAnotherComputer(
      [],
      [
        {
          ...serverRow,
          title: 'Змінено на ноутбуці',
          titleHlc: nextHlc(serverRow.titleHlc, Date.now() + 1_000, 'bbbbbbbb'),
        },
      ],
    );

    await sync.syncNow();

    expect(store.selectedProject()!.steps[0].title).toBe('Змінено на ноутбуці');
    expect(store.dirtyCount()).toBe(0);
  });

  it('restores everything from the cloud after a reset', async () => {
    const remote = new FakeRemote();
    const { project } = serverProject(remote);
    const { store, sync } = await setup(null, remote);

    await sync.syncNow();

    expect(store.projects().map((p) => p.id)).toEqual([project.id]);
    expect(store.projects()[0].steps.map((s) => s.title)).toEqual(['Крок 1', 'Крок 2']);
    expect(remote.calls.upsertProjects).toEqual([]);
    expect(remote.calls.upsertSteps).toEqual([]);
    expect(store.dirtyCount()).toBe(0);
  });

  it('goes offline and retries with growing pauses', async () => {
    vi.useFakeTimers();
    const { remote, sync } = await setup();
    remote.offline = true;

    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status().state).toBe('offline');
    expect(remote.requestCount).toBe(1);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(remote.requestCount).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(remote.requestCount).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(remote.requestCount).toBe(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(remote.requestCount).toBe(4);

    remote.offline = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(sync.status().state).toBe('idle');

    // Після успіху пауза знову 5 с.
    remote.offline = true;
    void sync.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    const failedAt = remote.requestCount;
    await vi.advanceTimersByTimeAsync(4_999);
    expect(remote.requestCount).toBe(failedAt);
    await vi.advanceTimersByTimeAsync(1);
    expect(remote.requestCount).toBe(failedAt + 1);
    sync.stop();
  });

  it('reports a clock ahead of the server', async () => {
    const remote = new FakeRemote();
    remote.serverOffsetMs = -11 * 60_000; // годинник сервера на 11 хв позаду
    const { store, sync } = await setup('sample', remote);

    await sync.syncNow();

    expect(sync.status().clockAhead).toBe(true);
    expect(sync.status().state).toBe('error');
    expect(store.dirtyCount()).toBeGreaterThan(0);
  });

  it('isolates a rejected row', async () => {
    const { remote, store, sync } = await setup();
    const total = store.pendingRows().steps.length;
    const bad = store.pendingRows().steps.at(-1)!; // найглибший — від нього ніхто не залежить
    remote.rejectIds.add(bad.id);

    await sync.syncNow();

    expect(store.pendingRows().steps.map((row) => row.id)).toEqual([bad.id]);
    expect(remote.steps.has(bad.id)).toBe(false);
    expect(remote.steps.size).toBe(total - 1);
    expect(sync.status().state).toBe('error');
  });

  it('syncs one second after a local edit', async () => {
    vi.useFakeTimers();
    const { remote, store, sync } = await setup();
    sync.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.dirtyCount()).toBe(0);
    const before = remote.calls.upsertSteps.length;

    store.rename(store.selectedProject()!.steps[0].id, 'Нова назва');
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(999);
    expect(remote.calls.upsertSteps.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(remote.calls.upsertSteps.length).toBe(before + 1);
    sync.stop();
  });

  it('ignores responses that arrive after stop', async () => {
    const remote = new FakeRemote();
    serverProject(remote);
    const { store, sync } = await setup(null, remote);
    const release = remote.hold();

    sync.start();
    await until(() => remote.calls.pullProjects.length > 0);
    sync.stop();
    release();
    await new Promise((resolve) => setTimeout(resolve));

    expect(store.projects()).toEqual([]);
    expect(store.cursor()).toBeNull();
  });
});
