import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DialogService } from './dialog.service';

/**
 * Вікно підтвердження або введення тексту; одне на застосунок, показується через
 * `DialogService.confirm()` / `DialogService.prompt()`.
 */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    @if (dialog.pending(); as pending) {
      <div class="modal-backdrop" (click)="dialog.cancel()">
        @if (pending.kind === 'confirm') {
          <div
            class="modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-message"
            (click)="$event.stopPropagation()"
          >
            <h2 id="confirm-title">{{ pending.title }}</h2>
            <p id="confirm-message" class="message">{{ pending.message }}</p>
            <div class="modal__actions">
              <button #cancel class="btn" type="button" (click)="dialog.cancel()">
                {{ pending.cancelLabel ?? 'Скасувати' }}
              </button>
              <button
                #confirm
                class="btn"
                [class.btn--danger]="pending.danger"
                [class.btn--primary]="!pending.danger"
                type="button"
                (click)="dialog.accept()"
              >
                {{ pending.confirmLabel ?? 'Гаразд' }}
              </button>
            </div>
          </div>
        } @else {
          <form
            class="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prompt-title"
            (click)="$event.stopPropagation()"
            (submit)="$event.preventDefault(); dialog.accept(text())"
          >
            <h2 id="prompt-title">{{ pending.title }}</h2>
            <label class="field">
              <span>{{ pending.label }}</span>
              <input
                #promptInput
                name="prompt"
                autocomplete="off"
                [attr.maxlength]="pending.maxLength ?? null"
                [placeholder]="pending.placeholder ?? ''"
                [value]="pending.value ?? ''"
                (input)="text.set($any($event.target).value)"
              />
            </label>
            <div class="modal__actions">
              <button class="btn" type="button" (click)="dialog.cancel()">Скасувати</button>
              <button class="btn btn--primary" type="submit" [disabled]="!text().trim()">
                {{ pending.confirmLabel ?? 'Зберегти' }}
              </button>
            </div>
          </form>
        }
      </div>
    }
  `,
  styles: `
    .message {
      margin-top: 6px;
      color: var(--muted);
      font-size: calc(13px * var(--font-scale));
      line-height: 1.45;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      margin-top: 14px;

      span {
        color: var(--muted);
        font-size: calc(11.5px * var(--font-scale));
        font-weight: 550;
      }

      input {
        height: 34px;
        padding: 0 10px;
        border: 1px solid var(--line2);
        border-radius: 7px;
        outline: 0;
        background: var(--bg);
        font-size: calc(13px * var(--font-scale));

        &:focus {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-soft);
        }
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'dialog.cancel()' },
})
export class ConfirmDialog {
  protected readonly dialog = inject(DialogService);
  /** Поточний текст у полі вікна введення. */
  protected readonly text = signal('');
  private readonly cancel = viewChild<ElementRef<HTMLButtonElement>>('cancel');
  private readonly confirm = viewChild<ElementRef<HTMLButtonElement>>('confirm');
  private readonly promptInput = viewChild<ElementRef<HTMLInputElement>>('promptInput');
  private focusedFor: object | null = null;

  constructor() {
    afterRenderEffect(() => {
      const pending = this.dialog.pending();
      if (!pending || this.focusedFor === pending) return;
      this.focusedFor = pending;
      if (pending.kind === 'prompt') {
        // Поле з виділеним текстом: можна одразу друкувати нову назву.
        this.text.set(pending.value ?? '');
        const input = this.promptInput()?.nativeElement;
        input?.focus();
        input?.select();
        return;
      }
      // Для небезпечних дій — фокус на «Скасувати», щоб Enter нічого не видалив.
      (pending.danger ? this.cancel() : this.confirm())?.nativeElement.focus();
    });
  }
}
