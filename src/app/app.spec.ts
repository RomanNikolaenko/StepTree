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

/** Повний старт застосунку (як у main.ts) з підставним Supabase і хмарою в пам'яті. */
async function start(
  options: FakeSupabaseOptions = { session: fakeSession() },
  remote = new FakeRemote(),
) {
  const fake = createFakeSupabase(options);
  await TestBed.configureTestingModule({
    imports: [App],
    providers: [
      ...appConfig.providers,
      { provide: SUPABASE, useValue: fake.client },
      { provide: REMOTE_API, useValue: remote },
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
      expect(root.querySelector('.foot__email')?.textContent).toContain('dev@example.com');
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
      TestBed.inject(ProjectsStore).addProject();
      await fixture.whenStable();

      expect(root.querySelector('.empty h2')?.textContent).toContain('Кроків ще немає');
      expect(root.querySelector('.head__pct')?.textContent?.trim()).toBe('0 / 0 · 0%');
      expect(root.querySelector('.head__title--muted')).not.toBeNull();
    });

    it('shows the sync state in the sidebar', async () => {
      const { fixture, remote, root } = await start();
      await settle(fixture);

      expect(root.querySelector('.foot__sync')?.textContent?.trim()).toBe('Синхронізовано');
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

      expect(root.querySelector('.foot__sync')?.textContent?.trim()).toBe(
        'Офлайн · 1 зміна в черзі',
      );
    });

    it('stops syncing on sign out', async () => {
      const { fixture, remote, root } = await start();
      await settle(fixture);
      root.querySelector<HTMLButtonElement>('.foot__out')!.click();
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
      root.querySelector<HTMLButtonElement>('.foot__out')!.click();
      await settle(fixture);

      expect(fake.calls.signOut).toBe(1);
      expect(root.querySelector('app-login')).not.toBeNull();
      expect(root.querySelector('.card__text')).toBeNull();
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
  });
});
