import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Небезпечна дія: червона кнопка, фокус на «Скасувати». */
  danger?: boolean;
}

export interface PromptOptions {
  title: string;
  /** Підпис поля. */
  label: string;
  /** Початкове значення (виділяється, щоб його можна було одразу замінити). */
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
  maxLength?: number;
}

interface PendingConfirm extends ConfirmOptions {
  kind: 'confirm';
  resolve: (confirmed: boolean) => void;
}

interface PendingPrompt extends PromptOptions {
  kind: 'prompt';
  resolve: (value: string | null) => void;
}

export type PendingDialog = PendingConfirm | PendingPrompt;

/** Вікна застосунку замість системних `confirm()` і `prompt()`. */
@Injectable({ providedIn: 'root' })
export class DialogService {
  readonly pending = signal<PendingDialog | null>(null);

  confirm(options: ConfirmOptions): Promise<boolean> {
    this.cancel();
    return new Promise((resolve) => this.pending.set({ ...options, kind: 'confirm', resolve }));
  }

  /** Питає текст (наприклад, назву проекту); `null` — користувач скасував. */
  prompt(options: PromptOptions): Promise<string | null> {
    this.cancel();
    return new Promise((resolve) => this.pending.set({ ...options, kind: 'prompt', resolve }));
  }

  /** «Так» у підтвердженні або «Зберегти» з текстом; порожній текст не приймається. */
  accept(value = ''): void {
    const pending = this.pending();
    if (!pending) return;
    if (pending.kind === 'confirm') {
      this.pending.set(null);
      pending.resolve(true);
      return;
    }
    const text = value.trim();
    if (!text) return;
    this.pending.set(null);
    pending.resolve(text);
  }

  /** Скасування, Esc або клік поза вікном. Нове питання теж закриває попереднє як скасоване. */
  cancel(): void {
    const pending = this.pending();
    if (!pending) return;
    this.pending.set(null);
    if (pending.kind === 'confirm') pending.resolve(false);
    else pending.resolve(null);
  }
}
