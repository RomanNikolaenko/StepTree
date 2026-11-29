import { Progress, Step, StepRow } from './models';

export function newId(): string {
  return crypto.randomUUID?.() ?? `id-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

export function newStep(title = ''): Step {
  return { id: newId(), title, done: false, collapsed: false, children: [] };
}

export function findStep(steps: Step[], id: string): Step | null {
  for (const step of steps) {
    if (step.id === id) return step;
    const found = findStep(step.children, id);
    if (found) return found;
  }
  return null;
}

/** Батьківський крок або null, якщо крок лежить на верхньому рівні. */
export function findParent(steps: Step[], id: string): Step | null {
  for (const step of steps) {
    if (step.children.some((child) => child.id === id)) return step;
    const found = findParent(step.children, id);
    if (found) return found;
  }
  return null;
}

/** Масив, у якому крок лежить разом із сусідами. */
export function siblingsOf(steps: Step[], id: string): Step[] {
  const parent = findParent(steps, id);
  return parent ? parent.children : steps;
}

export function mapStep(steps: Step[], id: string, fn: (step: Step) => Step): Step[] {
  return steps.map((step) => {
    if (step.id === id) return fn(step);
    if (!step.children.length) return step;
    return { ...step, children: mapStep(step.children, id, fn) };
  });
}

export function removeStep(steps: Step[], id: string): Step[] {
  return steps
    .filter((step) => step.id !== id)
    .map((step) =>
      step.children.length ? { ...step, children: removeStep(step.children, id) } : step,
    );
}

export function insertAfter(steps: Step[], siblingId: string, node: Step): Step[] {
  const index = steps.findIndex((step) => step.id === siblingId);
  if (index >= 0) {
    const next = [...steps];
    next.splice(index + 1, 0, node);
    return next;
  }
  return steps.map((step) =>
    step.children.length
      ? { ...step, children: insertAfter(step.children, siblingId, node) }
      : step,
  );
}

export function appendChild(steps: Step[], parentId: string, node: Step): Step[] {
  return mapStep(steps, parentId, (parent) => ({
    ...parent,
    collapsed: false,
    children: [...parent.children, node],
  }));
}

export function setDoneDeep(step: Step, done: boolean): Step {
  return { ...step, done, children: step.children.map((child) => setDoneDeep(child, done)) };
}

/** Піднімає стан угору: крок із підкроками виконано тоді, коли виконані всі підкроки. */
export function normalize(steps: Step[]): Step[] {
  return steps.map((step) => {
    if (!step.children.length) return step;
    const children = normalize(step.children);
    return { ...step, children, done: children.every((child) => child.done) };
  });
}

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

/** Згортає або розгортає всі кроки з підкроками. */
export function setCollapsedAll(steps: Step[], collapsed: boolean): Step[] {
  return steps.map((step) =>
    step.children.length
      ? { ...step, collapsed, children: setCollapsedAll(step.children, collapsed) }
      : step,
  );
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
