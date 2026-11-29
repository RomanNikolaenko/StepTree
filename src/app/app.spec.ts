import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { appConfig } from './app.config';
import { createFakeSupabase, fakeSession, type FakeSupabaseOptions } from './auth/fake-supabase';
import { SUPABASE } from './auth/supabase';
import { ProjectsStore } from './state/projects-store';
import { FakeRemote } from './sync/fake-remote';
import { REMOTE_API } from './sync/remote';
import { SyncService } from './sync/sync.service';
import { sampleProjects } from './testing/sample-projects';
import { createFakeUpdater } from './update/fake-updater';
import { UPDATER, type UpdaterApi } from './update/updater';

/**
 * Повний старт застосунку (як у main.ts) з підставним Supabase, хмарою в пам'яті й
 * оновлювачем (за замовчуванням — як у браузері, без оновлень).
 */
async function start(
  options: FakeSupabaseOptions = { session: fakeSession() },
  remote = new FakeRemote(),
  updater: UpdaterApi | null = null,
) {
  const fake = createFakeSupabase(options);
  await TestBed.configureTestingModule({
    imports: [App],
    providers: [
      ...appConfig.providers,
      { provide: SUPABASE, useValue: fake.client },
      { provide: REMOTE_API, useValue: remote },
      { provide: UPDATER, useValue: updater },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(App);
  await fixture.whenStable();
  return { fixture, fake, remote, root: fixture.nativeElement as HTMLElement };
}

/** Чекає, поки завершаться асинхронні дії (вхід, читання стану) і перемалюється DOM. */
async function settle(fixture: Awaited<ReturnType<typeof start>>['fixture']) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
}

function texts(root: HTMLElement, selector: string): string[] {
  return Array.from(root.querySelectorAll(selector)).map((el) => el.textContent?.trim() ?? '');
}

function type(root: HTMLElement, name: string, value: string) {
  const input = root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
    button.textContent?.includes(text),
  );
}

/** Вихід через меню користувача внизу сайдбару. */
async function signOut(fixture: Awaited<ReturnType<typeof start>>['fixture'], root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('.user')!.click();
  await fixture.whenStable();
  buttonWithText(root.querySelector('[role="menu"]')!, 'Вийти')!.click();
}

/** Локальний файл користувача у форматі версії 1 з проектами з макету. */
function seedSampleProjects() {
  const projects = sampleProjects();
  localStorage.setItem(
    `step-tree.v1:${fakeSession().user.id}`,
    JSON.stringify({ projects, selectedProjectId: projects[0].id }),
  );
}

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    seedSampleProjects();
  });

  describe('signed in', () => {
    it('lists the demo projects with their progress', async () => {
      const { root } = await start();

      expect(texts(root, '.card__text')).toEqual([
        'StepTree',
        'Лендінг студії',
        'Мобільний клієнт',
      ]);
      expect(texts(root, '.card__meta')).toEqual([
        '7 / 13 кроків · 53%',
        '9 / 9 кроків · 100%',
        '2 / 16 кроків · 12%',
      ]);
      expect(root.querySelector('.user__email')?.textContent).toContain('dev@example.com');
    });

    it('shows the selected project as a numbered checkbox tree', async () => {
      const { root } = await start();

      expect(root.querySelector('h1')?.textContent).toContain('StepTree');
      expect(root.querySelector('.head__pct')?.textContent?.trim()).toBe('7 / 13 · 53%');
      expect(texts(root, '.num').slice(0, 5)).toEqual(['1', '1.1', '1.2', '1.3', '2']);
    });

    it('renders done, partial and empty checkboxes', async () => {
      const { root } = await start();
      const checkFor = (number: string) => {
        const row = Array.from(root.querySelectorAll('.row')).find(
          (el) => el.querySelector('.num')?.textContent?.trim() === number,
        );
        return row?.querySelector<HTMLInputElement>('.check');
      };

      expect(checkFor('1')?.checked).toBe(true); // Підготовка 3/3
      expect(checkFor('2')?.indeterminate).toBe(true); // Модель даних 1/3
      expect(checkFor('4')?.checked).toBe(false); // Випуск 0/2
      expect(checkFor('4')?.indeterminate).toBe(false);
    });

    it('collapses and expands every branch from the header', async () => {
      const { fixture, root } = await start();
      const toggle = () =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('.head .btn')).find((b) =>
          /Згорнути все|Розгорнути все/.test(b.textContent ?? ''),
        )!;

      expect(toggle().textContent?.trim()).toBe('Згорнути все');
      toggle().click();
      await fixture.whenStable();

      expect(texts(root, '.num')).toEqual(['1', '2', '3', '4']);
      expect(toggle().textContent?.trim()).toBe('Розгорнути все');

      toggle().click();
      await fixture.whenStable();
      expect(texts(root, '.num')).toContain('3.2.3');
    });

    it('shows the empty state for a new project', async () => {
      const { fixture, root } = await start();
      TestBed.inject(ProjectsStore).addProject('Порожній проект');
      await fixture.whenStable();

      expect(root.querySelector('.empty h2')?.textContent).toContain('Кроків ще немає');
      expect(root.querySelector('.head__pct')?.textContent?.trim()).toBe('0 / 0 · 0%');
      expect(root.querySelector('.head__title--muted')).not.toBeNull();
    });

    it('shows the sync state in the sidebar', async () => {
      const { fixture, remote, root } = await start();
      await settle(fixture);

      expect(root.querySelector('.user__sync')?.textContent?.trim()).toBe('Синхронізовано');
      expect(remote.projects.size).toBe(3);
    });

    it('shows queued changes while offline', async () => {
      const { fixture, remote, root } = await start();
      await settle(fixture);
      remote.offline = true;

      const store = TestBed.inject(ProjectsStore);
      store.rename(store.selectedProject()!.steps[0].id, 'Змінено без мережі');
      await TestBed.inject(SyncService).syncNow();
      await settle(fixture);

      expect(root.querySelector('.user__sync')?.textContent?.trim()).toBe(
        'Офлайн · 1 зміна в черзі',
      );
    });

    it('stops syncing on sign out', async () => {
      const { fixture, remote, root } = await start();
      await settle(fixture);
      await signOut(fixture, root);
      await settle(fixture);
      const requests = remote.requestCount;

      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      await settle(fixture);

      expect(remote.requestCount).toBe(requests);
      // Підписка Realtime закрита: інакше кожен вхід відкривав би ще один канал.
      expect(remote.watcherCount).toBe(0);
    });

    it('signs out back to the login screen and hides the projects', async () => {
      const { fixture, fake, root } = await start();
      await signOut(fixture, root);
      await settle(fixture);

      expect(fake.calls.signOut).toBe(1);
      expect(root.querySelector('app-login')).not.toBeNull();
      expect(root.querySelector('.card__text')).toBeNull();
    });

    it('asks in the app’s own dialog before deleting a project', async () => {
      const { fixture, root } = await start();
      const deleteFirst = () => root.querySelector<HTMLButtonElement>('.card__del')!.click();

      deleteFirst();
      await fixture.whenStable();
      const dialog = root.querySelector<HTMLElement>('[role="alertdialog"]')!;
      expect(dialog.textContent).toContain('«StepTree»');
      buttonWithText(dialog, 'Скасувати')!.click();
      await settle(fixture);
      expect(texts(root, '.card__text')[0]).toBe('StepTree');

      deleteFirst();
      await fixture.whenStable();
      buttonWithText(root.querySelector('[role="alertdialog"]')!, 'Видалити')!.click();
      await settle(fixture);
      expect(texts(root, '.card__text')).not.toContain('StepTree');
      expect(root.querySelector('[role="alertdialog"]')).toBeNull();
    });

    it('asks before deleting a step with sub-steps', async () => {
      const { fixture, root } = await start();
      const firstRow = root.querySelector<HTMLElement>('.row')!;

      buttonWithText(firstRow, '✕')!.click();
      await fixture.whenStable();
      const dialog = root.querySelector<HTMLElement>('[role="alertdialog"]')!;
      expect(dialog.textContent).toContain('Крок 1 «Підготовка»');
      buttonWithText(dialog, 'Видалити')!.click();
      await settle(fixture);

      expect(texts(root, '.ttl')).not.toContain('Підготовка');
    });

    it('opens a user menu with only Settings and Log out', async () => {
      const { fixture, root } = await start();
      expect(root.querySelector('.avatar')?.textContent?.trim()).toBe('D');

      root.querySelector<HTMLButtonElement>('.user')!.click();
      await fixture.whenStable();

      const menu = root.querySelector<HTMLElement>('[role="menu"]')!;
      expect(menu.textContent).toContain('dev@example.com');
      expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(2);
      expect(texts(menu, '.menu__label')).toEqual(['Налаштування', 'Вийти']);
      expect(menu.querySelector('kbd')?.textContent).toBe('Ctrl+,');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();
      expect(root.querySelector('[role="menu"]')).toBeNull();
    });

    describe('project names', () => {
      /** Вводить текст у вікно з назвою й натискає кнопку збереження. */
      async function fillPrompt(
        fixture: Awaited<ReturnType<typeof start>>['fixture'],
        root: HTMLElement,
        name: string,
      ) {
        await fixture.whenStable();
        const input = root.querySelector<HTMLInputElement>('[role="dialog"] input[name="prompt"]')!;
        input.value = name;
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        root.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!.click();
        await settle(fixture);
      }

      it('asks for the name before creating a project', async () => {
        const { fixture, root } = await start();
        root.querySelector<HTMLButtonElement>('.plus')!.click();
        await fixture.whenStable();
        expect(root.querySelector('[role="dialog"] h2')?.textContent).toContain('Новий проект');

        await fillPrompt(fixture, root, 'Мобільний банк');

        expect(texts(root, '.card__text')[0]).toBe('Мобільний банк');
        expect(root.querySelector('h1')?.textContent).toContain('Мобільний банк');
        expect(root.querySelector('[role="dialog"]')).toBeNull();
      });

      it('creates nothing when the dialog is cancelled', async () => {
        const { fixture, root } = await start();
        root.querySelector<HTMLButtonElement>('.plus')!.click();
        await fixture.whenStable();

        buttonWithText(root.querySelector('[role="dialog"]')!, 'Скасувати')!.click();
        await settle(fixture);

        expect(texts(root, '.card__text')).toEqual([
          'StepTree',
          'Лендінг студії',
          'Мобільний клієнт',
        ]);
      });

      it('renames a project from its card', async () => {
        const { fixture, root } = await start();
        root.querySelector<HTMLButtonElement>('.card__edit')!.click();
        await fixture.whenStable();
        const input = root.querySelector<HTMLInputElement>('[role="dialog"] input[name="prompt"]')!;
        expect(input.value).toBe('StepTree');

        await fillPrompt(fixture, root, 'StepTree 2.0');

        expect(texts(root, '.card__text')[0]).toBe('StepTree 2.0');
      });

      it('renames the open project from the header', async () => {
        const { fixture, root } = await start();
        root.querySelector<HTMLButtonElement>('.head__edit')!.click();

        await fillPrompt(fixture, root, 'Новий StepTree');

        expect(root.querySelector('h1')?.textContent).toContain('Новий StepTree');
        expect(texts(root, '.card__text')[0]).toBe('Новий StepTree');
      });

      it('asks for the name when creating from the empty screen too', async () => {
        localStorage.clear(); // жодного проекту — порожній екран із кнопкою «+ Новий проект»
        const { fixture, root } = await start();
        expect(root.querySelector('.empty h2')?.textContent).toContain('Немає жодного проекту');

        buttonWithText(root.querySelector('.empty')!, 'Новий проект')!.click();
        await fixture.whenStable();
        expect(texts(root, '.card__text')).toEqual([]); // нічого не створено до введення назви
        expect(root.querySelector('[role="dialog"] h2')?.textContent).toContain('Новий проект');

        await fillPrompt(fixture, root, 'Мій перший проект');

        expect(texts(root, '.card__text')).toEqual(['Мій перший проект']);
        expect(root.querySelector('h1')?.textContent).toContain('Мій перший проект');
      });
    });

    it('opens settings with Ctrl+, and switches the theme', async () => {
      const { fixture, root } = await start();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
      await fixture.whenStable();
      const settings = root.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(settings.querySelector('h2')?.textContent).toContain('Налаштування');

      buttonWithText(settings, 'Темна')!.click();
      await fixture.whenStable();
      expect(document.documentElement.dataset['theme']).toBe('dark');

      buttonWithText(settings, 'Системна')!.click();
      await fixture.whenStable();
      expect(document.documentElement.dataset['theme']).toBeUndefined();
    });

    it('changes the font size from settings', async () => {
      const { fixture, root } = await start();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
      await fixture.whenStable();
      const settings = root.querySelector<HTMLElement>('[role="dialog"]')!;

      expect(settings.textContent).toContain('Розмір шрифту');
      buttonWithText(settings, '130%')!.click();
      await fixture.whenStable();

      expect(document.documentElement.style.getPropertyValue('--font-scale')).toBe('1.3');
      expect(buttonWithText(settings, '130%')!.getAttribute('aria-checked')).toBe('true');
      buttonWithText(settings, '100%')!.click();
    });

    describe('updates', () => {
      it('shows an update banner on start and installs from it', async () => {
        const { api, calls } = createFakeUpdater({ current: '0.1.0', available: '0.2.0' });
        const { fixture, root } = await start({ session: fakeSession() }, new FakeRemote(), api);
        await settle(fixture);

        const banner = root.querySelector<HTMLElement>('.update')!;
        expect(banner.textContent).toContain('0.2.0');
        buttonWithText(banner, 'Оновити')!.click();
        await settle(fixture);

        expect(calls.install).toBe(1);
        expect(calls.relaunch).toBe(1);
      });

      it('shows no banner when the app is up to date', async () => {
        const { api } = createFakeUpdater({ available: null });
        const { fixture, root } = await start({ session: fakeSession() }, new FakeRemote(), api);
        await settle(fixture);

        expect(root.querySelector('.update')).toBeNull();
      });

      it('checks for updates from settings', async () => {
        const { api, calls } = createFakeUpdater({ current: '0.1.0', available: null });
        const { fixture, root } = await start({ session: fakeSession() }, new FakeRemote(), api);
        await settle(fixture);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
        await fixture.whenStable();
        const settings = root.querySelector<HTMLElement>('[role="dialog"]')!;

        expect(settings.textContent).toContain('0.1.0');
        buttonWithText(settings, 'Перевірити оновлення')!.click();
        await settle(fixture);

        expect(calls.check).toBe(2); // при старті й вручну
        expect(settings.textContent).toContain('Остання версія');
      });

      it('explains that updates need the desktop app', async () => {
        const { fixture, root } = await start();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }));
        await fixture.whenStable();

        expect(root.querySelector('[role="dialog"]')?.textContent).toContain(
          'Оновлення доступні в застосунку',
        );
      });
    });
  });

  describe('signed out', () => {
    it('shows the login screen with the logo', async () => {
      const { root } = await start({ session: null });

      expect(root.querySelector('app-login h1')?.textContent).toContain('Вхід');
      expect(root.querySelector('app-login app-logo')?.textContent).toContain('StepTree');
      expect(root.querySelector('app-step-tree')).toBeNull();
    });

    it('signs in and opens the projects', async () => {
      const { fixture, fake, root } = await start({ session: null, password: 'secret123' });
      type(root, 'email', 'dev@example.com');
      type(root, 'password', 'secret123');
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await settle(fixture);

      expect(fake.calls.signIn).toEqual([{ email: 'dev@example.com', password: 'secret123' }]);
      expect(root.querySelector('app-login')).toBeNull();
      expect(texts(root, '.card__text')[0]).toBe('StepTree');
    });

    it('shows a readable error for a wrong password', async () => {
      const { fixture, root } = await start({ session: null, password: 'secret123' });
      type(root, 'email', 'dev@example.com');
      type(root, 'password', 'wrong-pass');
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await settle(fixture);

      expect(root.querySelector('.error')?.textContent).toContain('Неправильна пошта або пароль');
      expect(root.querySelector('app-login')).not.toBeNull();
    });

    it('validates the form before calling Supabase', async () => {
      const { fixture, fake, root } = await start({ session: null });
      type(root, 'email', 'not-an-email');
      type(root, 'password', 'secret123');
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await settle(fixture);

      expect(root.querySelector('.error')?.textContent).toContain('Введіть адресу пошти');
      expect(fake.calls.signIn).toEqual([]);
    });

    it('asks to confirm the email after signing up', async () => {
      const { fixture, fake, root } = await start({ session: null, confirmEmail: true });
      Array.from(root.querySelectorAll<HTMLButtonElement>('.link'))
        .find((b) => b.textContent?.includes('Зареєструватися'))!
        .click();
      await fixture.whenStable();

      type(root, 'email', 'new@example.com');
      type(root, 'password', 'secret123');
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await settle(fixture);

      expect(fake.calls.signUp).toEqual([{ email: 'new@example.com', password: 'secret123' }]);
      expect(root.querySelector('.note')?.textContent).toContain('new@example.com');
      expect(root.querySelector('app-login h1')?.textContent).toContain('Вхід');
    });

    describe('forgot password', () => {
      async function requestCode(email = 'dev@example.com') {
        const started = await start({ session: null, recoveryCode: '123456' });
        const { fixture, root } = started;
        buttonWithText(root, 'Забули пароль?')!.click();
        await fixture.whenStable();
        expect(root.querySelector('app-login h1')?.textContent).toContain('Відновлення пароля');
        type(root, 'email', email);
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await settle(fixture);
        return started;
      }

      it('sends a reset code to the email', async () => {
        const { fake, root } = await requestCode();

        expect(fake.calls.resetPassword).toEqual(['dev@example.com']);
        expect(root.querySelector('app-login h1')?.textContent).toContain('Новий пароль');
        expect(root.querySelector('.note')?.textContent).toContain('dev@example.com');
      });

      it('rejects a wrong code without changing the password', async () => {
        const { fixture, fake, root } = await requestCode();
        type(root, 'code', '000000');
        type(root, 'password', 'new-secret');
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await settle(fixture);

        expect(root.querySelector('.error')?.textContent).toContain('Код недійсний');
        expect(fake.calls.updatePassword).toEqual([]);
        expect(root.querySelector('app-login')).not.toBeNull();
      });

      it('sets the new password and signs in', async () => {
        const { fixture, fake, root } = await requestCode();
        type(root, 'code', ' 123456 ');
        type(root, 'password', 'new-secret');
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await settle(fixture);

        expect(fake.calls.verifyOtp).toEqual([
          { email: 'dev@example.com', token: '123456', type: 'recovery' },
        ]);
        expect(fake.calls.updatePassword).toEqual(['new-secret']);
        expect(root.querySelector('app-login')).toBeNull();
        expect(texts(root, '.card__text')[0]).toBe('StepTree');
      });

      it('checks the code and the new password before calling Supabase', async () => {
        const { fixture, fake, root } = await requestCode();
        type(root, 'code', '12');
        type(root, 'password', 'new-secret');
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await settle(fixture);
        expect(root.querySelector('.error')?.textContent).toContain('код');

        type(root, 'code', '123456');
        type(root, 'password', '123');
        root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await settle(fixture);
        expect(root.querySelector('.error')?.textContent).toContain('6 символів');
        expect(fake.calls.verifyOtp).toEqual([]);
      });

      it('goes back to sign in', async () => {
        const { fixture, root } = await requestCode();
        buttonWithText(root, 'Повернутися до входу')!.click();
        await fixture.whenStable();

        expect(root.querySelector('app-login h1')?.textContent).toContain('Вхід');
      });
    });
  });
});
