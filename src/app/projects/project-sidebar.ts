import { Component, inject, signal } from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { AutoFocus } from '../steps/auto-focus';
import { DialogService } from '../ui/dialog.service';
import { UserMenu } from './user-menu';

@Component({
  selector: 'app-project-sidebar',
  imports: [AutoFocus, UserMenu],
  templateUrl: './project-sidebar.html',
  styleUrl: './project-sidebar.scss',
  host: { class: 'on-side' },
})
export class ProjectSidebar {
  protected readonly store = inject(ProjectsStore);
  private readonly dialog = inject(DialogService);
  protected readonly editingId = signal<string | null>(null);

  protected addProject(): void {
    this.editingId.set(this.store.addProject());
  }

  protected commit(id: string, value: string): void {
    this.store.renameProject(id, value);
    this.editingId.set(null);
  }

  protected onKey(event: KeyboardEvent, id: string): void {
    if (event.key === 'Enter') {
      this.commit(id, (event.target as HTMLInputElement).value);
    } else if (event.key === 'Escape') {
      this.editingId.set(null);
    }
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
