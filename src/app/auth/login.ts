import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Logo } from '../shell/logo';
import { AuthService } from './auth.service';

type Mode = 'signIn' | 'signUp';

const MIN_PASSWORD = 6;

/** Екран входу й реєстрації: показується, поки немає сесії. */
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
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Пошта, на яку щойно надіслано лист підтвердження. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly isSignUp = computed(() => this.mode() === 'signUp');

  protected switchMode(mode: Mode): void {
    this.mode.set(mode);
    this.error.set(null);
    this.sentTo.set(null);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;

    const email = this.email().trim();
    const password = this.password();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      this.error.set('Введіть адресу пошти.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      this.error.set(`Пароль — щонайменше ${MIN_PASSWORD} символів.`);
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      if (this.isSignUp()) {
        const result = await this.auth.signUp(email, password);
        if (!result.ok) {
          this.error.set(result.error);
        } else if (result.needsConfirmation) {
          this.mode.set('signIn');
          this.password.set('');
          this.sentTo.set(email);
        }
      } else {
        const result = await this.auth.signIn(email, password);
        if (!result.ok) this.error.set(result.error);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
