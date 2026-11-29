import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { DialogService } from './dialog.service';

/** Вікно підтвердження; одне на застосунок, показується через `DialogService.confirm()`. */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    @if (dialog.pending(); as pending) {
      <div class="modal-backdrop" (click)="dialog.close(false)">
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
            <button #cancel class="btn" type="button" (click)="dialog.close(false)">
              {{ pending.cancelLabel ?? 'Скасувати' }}
            </button>
            <button
              #confirm
              class="btn"
              [class.btn--danger]="pending.danger"
              [class.btn--primary]="!pending.danger"
              type="button"
              (click)="dialog.close(true)"
            >
              {{ pending.confirmLabel ?? 'Гаразд' }}
            </button>
          </div>
        </div>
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
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'dialog.close(false)' },
})
export class ConfirmDialog {
  protected readonly dialog = inject(DialogService);
  private readonly cancel = viewChild<ElementRef<HTMLButtonElement>>('cancel');
  private readonly confirm = viewChild<ElementRef<HTMLButtonElement>>('confirm');

  constructor() {
    // Фокус у вікно: для небезпечних дій — на «Скасувати», щоб Enter нічого не видалив.
    afterRenderEffect(() => {
      const pending = this.dialog.pending();
      const target = pending?.danger ? this.cancel() : this.confirm();
      target?.nativeElement.focus();
    });
  }
}
