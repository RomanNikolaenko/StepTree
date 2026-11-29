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
});
