import { Injectable, inject } from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { DialogService } from '../ui/dialog.service';

/** Ліміт назви проекту в базі (`check` у міграції). */
const PROJECT_NAME_MAX = 200;

/**
 * Створення, перейменування й видалення проекту через вікна застосунку. Усі кнопки
 * («+» у сайдбарі, «+ Новий проект» на порожньому екрані, ✎ на картці й у заголовку)
 * ходять сюди, тож проект без введеної назви не створюється ніде.
 */
@Injectable({ providedIn: 'root' })
export class ProjectDialogs {
  private readonly store = inject(ProjectsStore);
  private readonly dialog = inject(DialogService);

  async create(): Promise<void> {
    const name = await this.dialog.prompt({
      title: 'Новий проект',
      label: 'Назва',
      placeholder: 'Наприклад, Мобільний застосунок',
      confirmLabel: 'Створити',
      maxLength: PROJECT_NAME_MAX,
    });
    if (name) this.store.addProject(name);
  }

  async rename(id: string, current: string): Promise<void> {
    const name = await this.dialog.prompt({
      title: 'Перейменувати проект',
      label: 'Назва',
      value: current,
      confirmLabel: 'Зберегти',
      maxLength: PROJECT_NAME_MAX,
    });
    if (name) this.store.renameProject(id, name);
  }

  async remove(id: string, name: string): Promise<void> {
    const confirmed = await this.dialog.confirm({
      title: 'Видалити проект?',
      message: `Проект «${name}» буде видалено разом з усіма кроками на всіх ваших комп'ютерах.`,
      confirmLabel: 'Видалити',
      danger: true,
    });
    if (confirmed) this.store.deleteProject(id);
  }
}
