import { Progress, Step, StepRow } from './models';

/** Прогрес вважаємо по листках — кроках без підкроків. */
export function countLeaves(step: Step): Progress {
  if (!step.children.length) {
    return { done: step.done ? 1 : 0, total: 1, percent: step.done ? 100 : 0 };
  }
  return progressOf(step.children);
}

export function progressOf(steps: Step[]): Progress {
  let done = 0;
  let total = 0;
  for (const step of steps) {
    const counts = countLeaves(step);
    done += counts.done;
    total += counts.total;
  }
  // Округлення вниз: 100% з'являється лише тоді, коли виконано справді все.
  return { done, total, percent: total ? Math.floor((done / total) * 100) : 0 };
}

/** Чи є хоч один крок із підкроками. */
export function hasParent(steps: Step[]): boolean {
  return steps.some((step) => step.children.length > 0);
}

/**
 * Чи видно хоч одну розгорнуту гілку. Досить перевірити верхній рівень:
 * будь-яка видима розгорнута гілка лежить усередині розгорнутого кроку верхнього рівня.
 */
export function hasExpandedParent(steps: Step[]): boolean {
  return steps.some((step) => step.children.length > 0 && !step.collapsed);
}

/** Дерево → плаский список рядків із нумерацією; згорнуті гілки пропускаються. */
export function flatten(steps: Step[], prefix = '', depth = 0): StepRow[] {
  const rows: StepRow[] = [];
  steps.forEach((step, index) => {
    const number = prefix ? `${prefix}.${index + 1}` : String(index + 1);
    const counts = countLeaves(step);
    rows.push({
      step,
      number,
      depth,
      hasChildren: step.children.length > 0,
      partial: counts.done > 0 && counts.done < counts.total,
      doneLeaves: counts.done,
      totalLeaves: counts.total,
    });
    if (step.children.length && !step.collapsed) {
      rows.push(...flatten(step.children, number, depth + 1));
    }
  });
  return rows;
}
