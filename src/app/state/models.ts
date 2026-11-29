/** Один крок процесу розробки. Кроки вкладені довільно глибоко: 1, 1.1, 1.1.1 ... */
export interface Step {
  id: string;
  title: string;
  /** Для кроку з підкроками значення похідне: виконано, коли виконані всі підкроки. */
  done: boolean;
  collapsed: boolean;
  children: Step[];
}

export interface Project {
  id: string;
  name: string;
  steps: Step[];
}

/** Крок, розгорнутий у плаский рядок для показу в списку. */
export interface StepRow {
  step: Step;
  /** Наскрізна нумерація, напр. "2.3.1". */
  number: string;
  depth: number;
  hasChildren: boolean;
  /** Частина підкроків виконана, але не всі (чекбокс у стані «частково»). */
  partial: boolean;
  doneLeaves: number;
  totalLeaves: number;
}

export interface Progress {
  done: number;
  total: number;
  percent: number;
}
