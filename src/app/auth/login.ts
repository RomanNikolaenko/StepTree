import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Logo } from '../shell/logo';
import { AuthService } from './auth.service';

/** Вхід, реєстрація, запит коду для скидання пароля, введення коду й нового пароля. */
type Mode = 'signIn' | 'signUp' | 'resetRequest' | 'resetVerify';

const MIN_PASSWORD = 6;
const EMAIL = /^\S+@\S+\.\S+$/;
/** Supabase надсилає код із 6 цифр (довжину можна збільшити в налаштуваннях проекту). */
const CODE = /^\d{6,10}$/;

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signIn: { title: 'Вхід', subtitle: 'Увійдіть, щоб побачити свої проекти.', submit: 'Увійти' },
  signUp: {
    title: 'Новий акаунт',
    subtitle: 'Після реєстрації на пошту прийде лист для підтвердження.',
    submit: 'Створити акаунт',
  },
  resetRequest: {
    title: 'Відновлення пароля',
    subtitle: 'Введіть пошту акаунта — ми надішлемо код для скидання пароля.',
    submit: 'Надіслати код',
  },
  resetVerify: {
    title: 'Новий пароль',
    subtitle: 'Введіть код із листа й придумайте новий пароль.',
    submit: 'Змінити пароль',
  },
};

/** Екран входу: показується, поки немає сесії. */
@Component({
  selector: 'app-login',
  imports: [Logo],
  templateUrl: './login.html',
  styleUrl: './login.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Login {
  private readonly auth = inject(AuthService);

  protected readonly mode = signal<Mode>('signIn');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly code = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Пошта, на яку щойно надіслано лист підтвердження реєстрації. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly copy = computed(() => COPY[this.mode()]);
  protected readonly needsPassword = computed(() => this.mode() !== 'resetRequest');

  protected switchMode(mode: Mode): void {
    this.mode.set(mode);
    this.error.set(null);
    this.sentTo.set(null);
    this.code.set('');
    this.password.set('');
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const problem = this.validate();
    if (problem) {
      this.error.set(problem);
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      await this.send();
    } finally {
      this.busy.set(false);
    }
  }

  protected async resendCode(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.auth.requestPasswordReset(this.email());
      if (!result.ok) this.error.set(result.error);
    } finally {
      this.busy.set(false);
    }
  }

  private validate(): string | null {
    if (!EMAIL.test(this.email().trim())) return 'Введіть адресу пошти.';
    if (this.mode() === 'resetVerify' && !CODE.test(this.code().trim())) {
      return 'Введіть код із листа (6 цифр).';
    }
    if (this.needsPassword() && this.password().length < MIN_PASSWORD) {
      return `Пароль — щонайменше ${MIN_PASSWORD} символів.`;
    }
    return null;
  }

  private async send(): Promise<void> {
    const email = this.email().trim();
    switch (this.mode()) {
      case 'signIn': {
        const result = await this.auth.signIn(email, this.password());
        if (!result.ok) this.error.set(result.error);
        return;
      }
      case 'signUp': {
        const result = await this.auth.signUp(email, this.password());
        if (!result.ok) {
          this.error.set(result.error);
        } else if (result.needsConfirmation) {
          this.switchMode('signIn');
          this.sentTo.set(email);
        }
        return;
      }
      case 'resetRequest': {
        const result = await this.auth.requestPasswordReset(email);
        if (!result.ok) this.error.set(result.error);
        else this.switchMode('resetVerify');
        return;
      }
      case 'resetVerify': {
        // Після успіху з'являється сесія — застосунок сам перейде до проектів.
        const result = await this.auth.resetPassword(email, this.code(), this.password());
        if (!result.ok) this.error.set(result.error);
        return;
      }
    }
  }
}
