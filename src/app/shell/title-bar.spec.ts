import { TestBed } from '@angular/core/testing';
import { APP_WINDOW, AppWindow } from './app-window';
import { TitleBar } from './title-bar';

/** Вікно-фейк: стан «розгорнуте» міняється вручну, події зміни розміру — через `resize()`. */
function fakeWindow(maximized: boolean) {
  const listeners: (() => void)[] = [];
  const calls = { minimize: 0, toggleMaximize: 0, close: 0 };
  const state = { maximized };
  const win: AppWindow = {
    isMaximized: async () => state.maximized,
    onResized: async (callback) => {
      listeners.push(callback);
      return () => listeners.splice(listeners.indexOf(callback), 1);
    },
    minimize: async () => void calls.minimize++,
    toggleMaximize: async () => void calls.toggleMaximize++,
    close: async () => void calls.close++,
  };
  return { win, calls, state, resize: () => listeners.forEach((listener) => listener()) };
}

async function setup(maximized: boolean) {
  const fake = fakeWindow(maximized);
  TestBed.configureTestingModule({
    imports: [TitleBar],
    providers: [{ provide: APP_WINDOW, useValue: fake.win }],
  });
  const fixture = TestBed.createComponent(TitleBar);
  await fixture.whenStable();
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const maxButton = () => root.querySelector<HTMLButtonElement>('.ctl--max')!;
  return { ...fake, fixture, root, maxButton };
}

describe('TitleBar', () => {
  it('offers to maximize a normal window', async () => {
    const { maxButton } = await setup(false);

    expect(maxButton().title).toBe('Розгорнути');
    expect(maxButton().querySelectorAll('rect')).toHaveLength(1);
    expect(maxButton().querySelector('.restore')).toBeNull();
  });

  it('offers to restore a maximized window', async () => {
    const { maxButton } = await setup(true);

    expect(maxButton().title).toBe('Відновити');
    expect(maxButton().querySelector('.restore')).not.toBeNull();
  });

  it('switches the icon when the window is maximized or restored', async () => {
    const { fixture, maxButton, state, resize } = await setup(false);

    state.maximized = true;
    resize();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(maxButton().title).toBe('Відновити');

    state.maximized = false;
    resize();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(maxButton().title).toBe('Розгорнути');
  });

  it('drives the window from its buttons', async () => {
    const { root, calls } = await setup(false);

    root.querySelector<HTMLButtonElement>('.ctl--min')!.click();
    root.querySelector<HTMLButtonElement>('.ctl--max')!.click();
    root.querySelector<HTMLButtonElement>('.ctl--close')!.click();

    expect(calls).toEqual({ minimize: 1, toggleMaximize: 1, close: 1 });
  });
});
