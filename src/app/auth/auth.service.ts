import { Injectable, computed, inject, signal } from '@angular/core';
import type { AuthError, Session } from '@supabase/supabase-js';
import { SUPABASE } from './supabase';

export type SignUpResult = { ok: true; needsConfirmation: boolean } | { ok: false; error: string };
export type SignInResult = { ok: true } | { ok: false; error: string };

/** Повідомлення Supabase Auth, перекладені для користувача. */
function describe(error: AuthError): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'Неправильна пошта або пароль.';
    case 'email_not_confirmed':
      return 'Пошту ще не підтверджено. Перейдіть за посиланням із листа.';
    case 'user_already_exists':
    case 'email_exists':
      return 'Акаунт із цією поштою вже існує. Увійдіть.';
    case 'weak_password':
      return 'Пароль занадто простий. Потрібно щонайменше 6 символів.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Забагато спроб. Зачекайте хвилину й спробуйте знову.';
    case 'validation_failed':
      return 'Перевірте адресу пошти.';
    case 'otp_expired':
    case 'otp_disabled':
      return 'Код недійсний або застарів. Надішліть новий.';
    case 'same_password':
      return 'Новий пароль має відрізнятися від попереднього.';
  }
  if (error.status === 0 || /fetch|network/i.test(error.message)) {
    return 'Немає з’єднання із сервером. Перевірте інтернет.';
  }
  return error.message;
}

/** Вхід через Supabase Auth (email і пароль). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly client = inject(SUPABASE);
  private readonly session = signal<Session | null>(null);
  private initialized = false;

  readonly user = computed(() => this.session()?.user ?? null);
  readonly userId = computed(() => this.user()?.id ?? null);
  readonly email = computed(() => this.user()?.email ?? '');

  /** Читає збережену сесію (без мережі) і стежить за входом, виходом та оновленням токена. */
  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    const { data } = await this.client.auth.getSession();
    this.session.set(data.session);
    this.client.auth.onAuthStateChange((_event, session) => this.session.set(session));
  }

  async signIn(email: string, password: string): Promise<SignInResult> {
    const { data, error } = await this.client.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) return { ok: false, error: describe(error) };
    this.session.set(data.session);
    return { ok: true };
  }

  async signUp(email: string, password: string): Promise<SignUpResult> {
    const { data, error } = await this.client.auth.signUp({ email: email.trim(), password });
    if (error) return { ok: false, error: describe(error) };
    // Для вже зареєстрованої пошти Supabase не повертає помилку (захист від перебору адрес),
    // але віддає користувача без жодної identity.
    if (data.user && data.user.identities?.length === 0) {
      return { ok: false, error: 'Акаунт із цією поштою вже існує. Увійдіть.' };
    }
    // Якщо в проекті ввімкнене підтвердження пошти, сесії ще немає — чекаємо на лист.
    if (data.session) this.session.set(data.session);
    return { ok: true, needsConfirmation: !data.session };
  }

  /**
   * Надсилає лист для скидання пароля. Посилання з листа відкрилося б у браузері, а не в
   * застосунку, тому користуються кодом із листа (у шаблоні Supabase «Reset password»
   * має бути `{{ .Token }}`).
   */
  async requestPasswordReset(email: string): Promise<SignInResult> {
    const { error } = await this.client.auth.resetPasswordForEmail(email.trim());
    return error ? { ok: false, error: describe(error) } : { ok: true };
  }

  /** Перевіряє код із листа (вхід у режимі відновлення) і встановлює новий пароль. */
  async resetPassword(email: string, code: string, password: string): Promise<SignInResult> {
    const verified = await this.client.auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: 'recovery',
    });
    if (verified.error) return { ok: false, error: describe(verified.error) };
    const updated = await this.client.auth.updateUser({ password });
    if (updated.error) return { ok: false, error: describe(updated.error) };
    this.session.set(verified.data.session);
    return { ok: true };
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    // Без мережі сервер не відповість — тоді хоча б забуваємо сесію на цьому пристрої.
    if (error) await this.client.auth.signOut({ scope: 'local' });
    this.session.set(null);
  }
}
