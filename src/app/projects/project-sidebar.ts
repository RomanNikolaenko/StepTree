import { Component, inject } from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { UpdateBanner } from '../update/update-banner';
import { ProjectDialogs } from './project-dialogs';
import { UserMenu } from './user-menu';

@Component({
  selector: 'app-project-sidebar',
  imports: [UpdateBanner, UserMenu],
  templateUrl: './project-sidebar.html',
  styleUrl: './project-sidebar.scss',
  host: { class: 'on-side' },
})
export class ProjectSidebar {
  protected readonly store = inject(ProjectsStore);
  private readonly dialogs = inject(ProjectDialogs);

  protected addProject(): void {
    void this.dialogs.create();
  }

  protected renameProject(event: Event, id: string, current: string): void {
    event.stopPropagation();
    void this.dialogs.rename(id, current);
  }

  protected deleteProject(event: MouseEvent, id: string, name: string): void {
    event.stopPropagation();
    void this.dialogs.remove(id, name);
  }
}
