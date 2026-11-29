import { Component, effect, inject, untracked } from '@angular/core';
import { isTauri } from '@tauri-apps/api/core';
import { AuthService } from './auth/auth.service';
import { Login } from './auth/login';
import { ProjectSidebar } from './projects/project-sidebar';
import { TitleBar } from './shell/title-bar';
import { ProjectsStore } from './state/projects-store';
import { StepTree } from './steps/step-tree';

@Component({
  imports: [Login, ProjectSidebar, StepTree, TitleBar],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(ProjectsStore);
  /** Власний заголовок потрібен лише у вікні Tauri; у браузері (ng serve) його немає. */
  protected readonly isDesktop = isTauri();

  constructor() {
    // Вхід, вихід або зміна користувача → відкриваємо дані саме цього користувача.
    effect(() => {
      const userId = this.auth.userId();
      untracked(() => void (userId ? this.store.open(userId) : this.store.close()));
    });
  }
}
