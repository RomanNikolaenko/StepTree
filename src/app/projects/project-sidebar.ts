import { Component, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { ProjectsStore } from '../state/projects-store';
import { AutoFocus } from '../steps/auto-focus';

@Component({
  selector: 'app-project-sidebar',
  imports: [AutoFocus],
  templateUrl: './project-sidebar.html',
  styleUrl: './project-sidebar.scss',
})
export class ProjectSidebar {
  protected readonly store = inject(ProjectsStore);
  protected readonly auth = inject(AuthService);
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

  protected deleteProject(event: MouseEvent, id: string, name: string): void {
    event.stopPropagation();
    if (confirm(`Видалити проект «${name}» разом з усіма кроками?`)) {
      this.store.deleteProject(id);
    }
  }

  protected signOut(): void {
    void this.auth.signOut();
  }
}
