import { Step } from './models';
import {
  flatten,
  hasExpandedParent,
  hasParent,
  newStep,
  normalize,
  progressOf,
  setCollapsedAll,
} from './tree';

function step(title: string, children: Step[] = [], done = false): Step {
  return { ...newStep(title), done, children };
}

describe('tree', () => {
  it('numbers steps hierarchically', () => {
    const steps = [step('Перший', [step('Підкрок', [step('Глибше')])]), step('Другий')];

    expect(flatten(steps).map((row) => `${row.number} ${row.step.title}`)).toEqual([
      '1 Перший',
      '1.1 Підкрок',
      '1.1.1 Глибше',
      '2 Другий',
    ]);
  });

  it('skips children of collapsed steps', () => {
    const steps = [step('Перший', [step('Підкрок')])];
    steps[0].collapsed = true;

    expect(flatten(steps).map((row) => row.number)).toEqual(['1']);
  });

  it('marks a parent done only when every child is done', () => {
    const steps = normalize([step('Батько', [step('A', [], true), step('B', [], false)])]);
    expect(steps[0].done).toBe(false);

    const all = normalize([step('Батько', [step('A', [], true), step('B', [], true)])]);
    expect(all[0].done).toBe(true);
  });

  it('flags a parent as partial only when some, but not all, leaves are done', () => {
    const rows = flatten(
      normalize([
        step('Частково', [step('A', [], true), step('B')]),
        step('Усе', [step('A', [], true)]),
        step('Нічого', [step('A')]),
        step('Листок', [], true),
      ]),
    );
    const partialOf = (title: string) => rows.find((row) => row.step.title === title)?.partial;

    expect(partialOf('Частково')).toBe(true);
    expect(partialOf('Усе')).toBe(false);
    expect(partialOf('Нічого')).toBe(false);
    expect(partialOf('Листок')).toBe(false);
  });

  it('counts progress over leaf steps and rounds down', () => {
    const steps = [
      step('Батько', [step('A', [], true), step('B', [], false)]),
      step('Самостійний', [], true),
    ];

    expect(progressOf(steps)).toEqual({ done: 2, total: 3, percent: 66 });
  });

  it('shows 100% only when everything is done', () => {
    const leaves = Array.from({ length: 200 }, (_, i) => step(`#${i}`, [], i > 0));
    expect(progressOf(leaves).percent).toBe(99);
  });

  it('collapses and expands every branch', () => {
    const steps = [step('Батько', [step('Підбатько', [step('Листок')])]), step('Самостійний')];
    expect(hasParent(steps)).toBe(true);
    expect(hasExpandedParent(steps)).toBe(true);

    const collapsed = setCollapsedAll(steps, true);
    expect(collapsed[0].collapsed).toBe(true);
    expect(collapsed[0].children[0].collapsed).toBe(true);
    expect(collapsed[1].collapsed).toBe(false);
    expect(hasExpandedParent(collapsed)).toBe(false);
    expect(flatten(collapsed).map((row) => row.number)).toEqual(['1', '2']);

    const expanded = setCollapsedAll(collapsed, false);
    expect(flatten(expanded).map((row) => row.number)).toEqual(['1', '1.1', '1.1.1', '2']);
  });

  it('has no branches when every step is a leaf', () => {
    expect(hasParent([step('A'), step('B')])).toBe(false);
  });
});
