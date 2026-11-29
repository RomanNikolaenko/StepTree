import { Step } from '../state/models';
import { StepRow, buildTree, mergeProject, mergeStep, positionBetween, positionsFor } from './rows';

const P = 'project-1';

/** Мітка з номером: що більший `n`, то новіша. */
function stamp(n: number): string {
  return `${String(1000 + n).padStart(15, '0')}-00000-aaaaaaaa`;
}

function step(
  id: string,
  parentId: string | null,
  position: string,
  extra: Partial<StepRow> = {},
): StepRow {
  return {
    id,
    projectId: P,
    ownerId: 'user-1',
    parentId,
    position,
    placementHlc: stamp(1),
    title: id,
    titleHlc: stamp(1),
    done: false,
    doneHlc: stamp(1),
    deleted: false,
    deletedHlc: stamp(1),
    updatedAt: null,
    ...extra,
  };
}

/** Дерево у вигляді рядків «рівень+id», щоб порівнювати структуру одним рядком. */
function shape(nodes: Step[], depth = 0): string[] {
  return nodes.flatMap((node) => [
    `${'  '.repeat(depth)}${node.id}`,
    ...shape(node.children, depth + 1),
  ]);
}

describe('rows', () => {
  describe('mergeStep', () => {
    it('keeps the newer value of each field', () => {
      const local = step('a', null, 'a0', { title: 'Нова назва', titleHlc: stamp(5) });
      const remote = step('a', null, 'a0', {
        title: 'Стара назва',
        titleHlc: stamp(3),
        done: true,
        doneHlc: stamp(7),
        updatedAt: '2026-11-29T10:00:00Z',
      });

      const merged = mergeStep(local, remote);

      expect(merged.title).toBe('Нова назва');
      expect(merged.done).toBe(true);
      expect(merged.updatedAt).toBe('2026-11-29T10:00:00Z');
    });

    it('with equal stamps keeps local', () => {
      const local = step('a', null, 'a0', { title: 'Локальна' });
      const remote = step('a', null, 'a0', { title: 'Віддалена' });

      expect(mergeStep(local, remote).title).toBe('Локальна');
    });

    it('moves parent and position together', () => {
      const local = step('a', null, 'a0');
      const remote = step('a', 'p', 'b5', { placementHlc: stamp(2) });

      const merged = mergeStep(local, remote);

      expect(merged.parentId).toBe('p');
      expect(merged.position).toBe('b5');
      expect(merged.placementHlc).toBe(stamp(2));
    });

    it('takes the remote row when there is no local one', () => {
      const remote = step('a', null, 'a0');
      expect(mergeStep(undefined, remote)).toEqual(remote);
    });
  });

  describe('mergeProject', () => {
    it('keeps the newer name and the newer deletion independently', () => {
      const base = {
        id: P,
        ownerId: 'user-1',
        createdAt: '2026-11-29T09:00:00Z',
        updatedAt: null,
      };
      const local = {
        ...base,
        name: 'Нова',
        nameHlc: stamp(5),
        deleted: false,
        deletedHlc: stamp(1),
      };
      const remote = {
        ...base,
        name: 'Стара',
        nameHlc: stamp(2),
        deleted: true,
        deletedHlc: stamp(6),
        updatedAt: '2026-11-29T10:00:00Z',
      };

      const merged = mergeProject(local, remote);

      expect(merged.name).toBe('Нова');
      expect(merged.deleted).toBe(true);
      expect(merged.updatedAt).toBe('2026-11-29T10:00:00Z');
    });
  });

  describe('buildTree', () => {
    it('orders siblings by position, then id', () => {
      const tree = buildTree(
        [step('c', null, 'a1'), step('b', null, 'a0'), step('a', null, 'a0')],
        P,
        {},
      );
      expect(shape(tree)).toEqual(['a', 'b', 'c']);
    });

    it('sorts positions by plain string order, not locale order', () => {
      // У fractional-indexing великі літери менші за малі: 'Zz' < 'a0'.
      const tree = buildTree([step('lower', null, 'a0'), step('upper', null, 'Zz')], P, {});
      expect(shape(tree)).toEqual(['upper', 'lower']);
    });

    it('hides deleted steps and their descendants', () => {
      const tree = buildTree(
        [
          step('a', null, 'a0', { deleted: true }),
          step('b', 'a', 'a0', { deleted: true }),
          step('c', null, 'a1'),
        ],
        P,
        {},
      );
      expect(shape(tree)).toEqual(['c']);
    });

    it('reattaches a live child of a deleted parent to the nearest live ancestor', () => {
      const tree = buildTree(
        [step('a', null, 'a0'), step('b', 'a', 'a0', { deleted: true }), step('c', 'b', 'a0')],
        P,
        {},
      );
      expect(shape(tree)).toEqual(['a', '  c']);
    });

    it('breaks a move cycle at the newest move', () => {
      const tree = buildTree(
        [
          step('a', 'b', 'a0', { placementHlc: stamp(9) }),
          step('b', 'a', 'a0', { placementHlc: stamp(4) }),
        ],
        P,
        {},
      );
      expect(shape(tree)).toEqual(['a', '  b']);
    });

    it('shows a step whose parent is missing at the top level', () => {
      const tree = buildTree([step('orphan', 'gone', 'a0')], P, {});
      expect(shape(tree)).toEqual(['orphan']);
    });

    it('derives parent done from leaves and applies collapsed', () => {
      const tree = buildTree(
        [
          step('a', null, 'a0'),
          step('b', 'a', 'a0', { done: true }),
          step('c', 'a', 'a1', { done: true }),
        ],
        P,
        { a: true },
      );
      expect(tree[0].done).toBe(true);
      expect(tree[0].collapsed).toBe(true);
      expect(tree[0].children.map((child) => child.title)).toEqual(['b', 'c']);
    });

    it('only includes steps of the requested project', () => {
      const tree = buildTree(
        [step('a', null, 'a0'), { ...step('x', null, 'a0'), projectId: 'other' }],
        P,
        {},
      );
      expect(shape(tree)).toEqual(['a']);
    });
  });

  describe('positions', () => {
    it('sorts a new position between its neighbours', () => {
      const [a, b] = positionsFor(2);
      const middle = positionBetween(a, b);
      expect(a < middle && middle < b).toBe(true);
      expect(positionBetween(b, null) > b).toBe(true);
      expect(positionBetween(null, a) < a).toBe(true);
    });

    it('creates increasing positions for a list', () => {
      const positions = positionsFor(3);
      expect(positions).toHaveLength(3);
      expect(positions[0] < positions[1] && positions[1] < positions[2]).toBe(true);
    });
  });
});
