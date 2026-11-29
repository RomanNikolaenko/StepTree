import { Component, effect, inject, untracked } from '@angular/core';
import { isTauri } from '@tauri-apps/api/core';
import { AuthService } from './auth/auth.service';
import { Login } from './auth/login';
import { ProjectSidebar } from './projects/project-sidebar';
import { TitleBar } from './shell/title-bar';
import { ProjectsStore } from './state/projects-store';
import { StepTree } from './steps/step-tree';
import { SyncService } from './sync/sync.service';

@Component({
  imports: [Login, ProjectSidebar, StepTree, TitleBar],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(ProjectsStore);
  private readonly sync = inject(SyncService);
  /** Власний заголовок потрібен лише у вікні Tauri; у браузері (ng serve) його немає. */
  protected readonly isDesktop = isTauri();

  constructor() {
    // Вхід, вихід або зміна користувача → відкриваємо дані саме цього користувача
    // і синхронізуємо їх; після виходу синхронізація зупиняється до закриття даних.
    effect(() => {
      const userId = this.auth.userId();
      untracked(() => {
        if (!userId) {
          this.sync.stop();
          void this.store.close();
          return;
        }
        void this.store.open(userId).then(() => {
          if (this.auth.userId() === userId) this.sync.start();
        });
      });
    });
  }
}
