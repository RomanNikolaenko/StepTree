import type { Session, SupabaseClient } from '@supabase/supabase-js';

/** Лише для тестів: підставний клієнт Supabase Auth без мережі. */

export function fakeSession(
  id = '0b9f3c2e-5a61-4c1e-9d3a-2f7e8c4b1a90',
  email = 'dev@example.com',
) {
  return {
    access_token: 'access',
    refresh_token: 'refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id, email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
  } as unknown as Session;
}

type Credentials = { email: string; password: string };
type Listener = (event: string, session: Session | null) => void;

export interface FakeSupabaseOptions {
  session?: Session | null;
  /** Пароль, з яким вхід вдається; інакше — invalid_credentials. */
  password?: string;
  /** Чи вимагає реєстрація підтвердження пошти (як у проекті StepTree). */
  confirmEmail?: boolean;
  /** Код із листа для скидання пароля, який сервер приймає. */
  recoveryCode?: string;
}

export function createFakeSupabase(options: FakeSupabaseOptions = {}) {
  let session = options.session ?? null;
  const listeners: Listener[] = [];
  const calls = {
    signIn: [] as Credentials[],
    signUp: [] as Credentials[],
    signOut: 0,
    resetPassword: [] as string[],
    verifyOtp: [] as { email: string; token: string; type: string }[],
    updatePassword: [] as string[],
  };

  const auth = {
    async getSession() {
      return { data: { session }, error: null };
    },
    onAuthStateChange(listener: Listener) {
      listeners.push(listener);
      return { data: { subscription: { unsubscribe: () => undefined } } };
    },
    async signInWithPassword(credentials: Credentials) {
      calls.signIn.push(credentials);
      if (credentials.password !== (options.password ?? 'secret123')) {
        return {
          data: { session: null, user: null },
          error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
        };
      }
      session = fakeSession(undefined, credentials.email);
      return { data: { session, user: session.user }, error: null };
    },
    async signUp(credentials: Credentials) {
      calls.signUp.push(credentials);
      const created = fakeSession('7d1e4a5b-2c3f-4e6a-8b9c-0d1e2f3a4b5c', credentials.email);
      const user = { ...created.user, identities: [{ id: 'identity' }] };
      if (options.confirmEmail ?? true) {
        return { data: { session: null, user }, error: null };
      }
      session = created;
      return { data: { session, user }, error: null };
    },
    async signOut() {
      calls.signOut++;
      session = null;
      listeners.forEach((listener) => listener('SIGNED_OUT', null));
      return { error: null };
    },
    async resetPasswordForEmail(email: string) {
      calls.resetPassword.push(email);
      return { data: {}, error: null };
    },
    async verifyOtp(params: { email: string; token: string; type: string }) {
      calls.verifyOtp.push(params);
      if (params.token !== (options.recoveryCode ?? '123456')) {
        return {
          data: { session: null, user: null },
          error: { code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' },
        };
      }
      session = fakeSession(undefined, params.email);
      return { data: { session, user: session.user }, error: null };
    },
    async updateUser(attributes: { password?: string }) {
      if (!session) {
        return {
          data: { user: null },
          error: { code: 'session_not_found', status: 401, message: 'Auth session missing!' },
        };
      }
      calls.updatePassword.push(attributes.password ?? '');
      return { data: { user: session.user }, error: null };
    },
  };

  return { client: { auth } as unknown as SupabaseClient, calls };
}
