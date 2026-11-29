import { fromDbProject, fromDbStep, toDbProject, toDbStep } from './db-rows';
import { ProjectRow, StepRow } from './rows';

const stamp = '001764400000000-00000-a1b2c3d4';

const step: StepRow = {
  id: 's1',
  projectId: 'p1',
  ownerId: 'u1',
  parentId: 's0',
  position: 'a0',
  placementHlc: stamp,
  title: 'Крок',
  titleHlc: stamp,
  done: true,
  doneHlc: stamp,
  deleted: false,
  deletedHlc: stamp,
  updatedAt: '2026-11-29T10:00:00.123456+00:00',
};

const project: ProjectRow = {
  id: 'p1',
  ownerId: 'u1',
  name: 'Проект',
  nameHlc: stamp,
  deleted: false,
  deletedHlc: stamp,
  createdAt: '2026-11-29T09:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.123456+00:00',
};

describe('db rows', () => {
  it('round-trips steps without sending updated_at', () => {
    const record = toDbStep(step);

    expect(Object.keys(record).sort()).toEqual(
      [
        'deleted',
        'deleted_hlc',
        'done',
        'done_hlc',
        'id',
        'owner_id',
        'parent_id',
        'placement_hlc',
        'position',
        'project_id',
        'title',
        'title_hlc',
      ].sort(),
    );
    expect(fromDbStep(record)).toEqual({ ...step, updatedAt: null });
    expect(fromDbStep({ ...record, updated_at: step.updatedAt })).toEqual(step);
  });

  it('round-trips projects, keeping created_at and not sending updated_at', () => {
    const record = toDbProject(project);

    expect(record).not.toHaveProperty('updated_at');
    expect(record.created_at).toBe(project.createdAt);
    expect(fromDbProject({ ...record, updated_at: project.updatedAt })).toEqual(project);
  });
});
