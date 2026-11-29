import { Component, inject } from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { DialogService } from '../ui/dialog.service';
import { UpdateBanner } from '../update/update-banner';
import { UserMenu } from './user-menu';

/** Ліміт назви проекту в базі (`check` у міграції). */
const PROJECT_NAME_MAX = 200;

@Component({
  selector: 'app-project-sidebar',
  imports: [UpdateBanner, UserMenu],
  templateUrl: './project-sidebar.html',
  styleUrl: './project-sidebar.scss',
  host: { class: 'on-side' },
})
export class ProjectSidebar {
  protected readonly store = inject(ProjectsStore);
  private readonly dialog = inject(DialogService);

  /** Проект створюється лише з назвою, яку ввели у вікні. */
  protected async addProject(): Promise<void> {
    const name = await this.dialog.prompt({
      title: 'Новий проект',
      label: 'Назва',
      placeholder: 'Наприклад, Мобільний застосунок',
      confirmLabel: 'Створити',
      maxLength: PROJECT_NAME_MAX,
    });
    if (name) this.store.addProject(name);
  }

  protected async renameProject(event: Event, id: string, current: string): Promise<void> {
    event.stopPropagation();
    const name = await this.dialog.prompt({
      title: 'Перейменувати проект',
      label: 'Назва',
      value: current,
      confirmLabel: 'Зберегти',
      maxLength: PROJECT_NAME_MAX,
    });
    if (name) this.store.renameProject(id, name);
  }

  protected async deleteProject(event: MouseEvent, id: string, name: string): Promise<void> {
    event.stopPropagation();
    const confirmed = await this.dialog.confirm({
      title: 'Видалити проект?',
      message: `Проект «${name}» буде видалено разом з усіма кроками на всіх ваших комп'ютерах.`,
      confirmLabel: 'Видалити',
      danger: true,
    });
    if (confirmed) this.store.deleteProject(id);
  }
}
