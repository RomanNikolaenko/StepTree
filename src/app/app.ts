import { Component, effect, inject, untracked } from '@angular/core';
import { isTauri } from '@tauri-apps/api/core';
import { AuthService } from './auth/auth.service';
import { Login } from './auth/login';
import { ProjectSidebar } from './projects/project-sidebar';
import { SettingsDialog } from './settings/settings-dialog';
import { SettingsService } from './settings/settings.service';
import { TitleBar } from './shell/title-bar';
import { ProjectsStore } from './state/projects-store';
import { StepTree } from './steps/step-tree';
import { SyncService } from './sync/sync.service';
import { ConfirmDialog } from './ui/confirm-dialog';
import { UpdateService } from './update/update.service';

@Component({
  imports: [ConfirmDialog, Login, ProjectSidebar, SettingsDialog, StepTree, TitleBar],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(ProjectsStore);
  private readonly sync = inject(SyncService);
  private readonly settings = inject(SettingsService);
  private readonly update = inject(UpdateService);
  /** Власний заголовок потрібен лише у вікні Tauri; у браузері (ng serve) його немає. */
  protected readonly isDesktop = isTauri();

  constructor() {
    // Тиха перевірка оновлень під час старту; у браузері нічого не робить.
    void this.update.init();

    // Вхід, вихід або зміна користувача → відкриваємо дані саме цього користувача
    // і синхронізуємо їх; після виходу синхронізація зупиняється до закриття даних.
    effect(() => {
      const userId = this.auth.userId();
      untracked(() => {
        if (!userId) {
          this.sync.stop();
          this.settings.close();
          void this.store.close();
          return;
        }
        void this.store.open(userId).then(() => {
          if (this.auth.userId() === userId) this.sync.start();
        });
      });
    });
  }

  /** Ctrl+, (⌘+, на macOS) — налаштування. */
  protected onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === ',' && this.auth.user()) {
      event.preventDefault();
      this.settings.open();
    }
  }
}
