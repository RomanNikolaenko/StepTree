import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './auth/auth.service';
import { SettingsService } from './settings/settings.service';
import { ProjectsStore } from './state/projects-store';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Сесія й дані користувача читаються до першого рендеру, щоб вікно не блимало
    // екраном входу чи порожнім списком.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const store = inject(ProjectsStore);
      // Збережена тема застосовується до першого рендеру, щоб вікно не блимало.
      inject(SettingsService);
      await auth.init();
      const userId = auth.userId();
      if (userId) await store.open(userId);
    }),
  ],
};
