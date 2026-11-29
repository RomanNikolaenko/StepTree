import { TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';
import { DialogService } from './dialog.service';

async function setup() {
  TestBed.configureTestingModule({ imports: [ConfirmDialog] });
  const fixture = TestBed.createComponent(ConfirmDialog);
  const dialog = TestBed.inject(DialogService);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  const open = async () => {
    const result = dialog.confirm({
      title: 'Видалити проект?',
      message: 'Проект «StepTree» буде видалено разом з усіма кроками.',
      confirmLabel: 'Видалити',
      danger: true,
    });
    await fixture.whenStable();
    return result;
  };
  return { fixture, dialog, root, open };
}

describe('ConfirmDialog', () => {
  it('shows the title, message and buttons', async () => {
    const { fixture, root, open } = await setup();
    void open();
    await fixture.whenStable();

    expect(root.querySelector('[role="alertdialog"] h2')?.textContent).toContain(
      'Видалити проект?',
    );
    expect(root.querySelector('[role="alertdialog"] p')?.textContent).toContain('«StepTree»');
    const labels = Array.from(root.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(labels).toEqual(['Скасувати', 'Видалити']);
  });

  it('resolves true when confirmed and closes', async () => {
    const { fixture, root, open } = await setup();
    const result = open();
    await Promise.resolve();
    await fixture.whenStable();

    root.querySelector<HTMLButtonElement>('.btn--danger')!.click();

    await expect(result).resolves.toBe(true);
    await fixture.whenStable();
    expect(root.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('resolves false on cancel, Escape and a click outside', async () => {
    const { fixture, root, open } = await setup();

    let result = open();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('button')!.click();
    await expect(result).resolves.toBe(false);

    result = open();
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await expect(result).resolves.toBe(false);

    result = open();
    await fixture.whenStable();
    root.querySelector<HTMLElement>('.modal-backdrop')!.click();
    await expect(result).resolves.toBe(false);
  });

  it('focuses Cancel for destructive actions', async () => {
    const { fixture, root, open } = await setup();
    void open();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));

    expect(document.activeElement?.textContent?.trim()).toBe('Скасувати');
    expect(root.contains(document.activeElement)).toBe(true);
  });

  describe('prompt', () => {
    async function openPrompt(value?: string) {
      const { fixture, dialog, root } = await setup();
      const result = dialog.prompt({
        title: 'Новий проект',
        label: 'Назва',
        value,
        confirmLabel: 'Створити',
      });
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      const input = root.querySelector<HTMLInputElement>('input[name="prompt"]')!;
      const save = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      const type = async (text: string) => {
        input.value = text;
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      };
      return { fixture, root, result, input, save, type };
    }

    it('returns the trimmed text when saved', async () => {
      const { root, result, input, save, type } = await openPrompt();
      expect(root.querySelector('[role="dialog"] h2')?.textContent).toContain('Новий проект');
      expect(document.activeElement).toBe(input);

      await type('  Мобільний банк  ');
      save().click();

      await expect(result).resolves.toBe('Мобільний банк');
    });

    it('starts with the current value selected', async () => {
      const { input } = await openPrompt('StepTree');
      expect(input.value).toBe('StepTree');
      expect(input.selectionStart).toBe(0);
      expect(input.selectionEnd).toBe('StepTree'.length);
    });

    it('cannot save an empty name', async () => {
      const { save, type } = await openPrompt('Назва');
      await type('   ');
      expect(save().disabled).toBe(true);
    });

    it('resolves null on Escape', async () => {
      const { result } = await openPrompt('StepTree');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await expect(result).resolves.toBeNull();
    });
  });
});
