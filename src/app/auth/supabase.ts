import { InjectionToken } from '@angular/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Адреса проекту й publishable-ключ — публічні значення: Supabase розрахований на те,
 * що вони лежать у клієнтському застосунку. Доступ до даних обмежують правила RLS у базі.
 * Пароль від бази (SUPABASE_DB_PASSWORD у .env) сюди не потрапляє ніколи.
 */
export const SUPABASE_URL = 'https://dclxiazcbkzzmicldons.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_gRGKVOWhmWDRlLbSStMLyw_gAVq7E-T';

export const SUPABASE = new InjectionToken<SupabaseClient>('SUPABASE', {
  providedIn: 'root',
  factory: () =>
    createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        // Сесія живе в localStorage вебв'ю й переживає перезапуск застосунку.
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'step-tree.auth',
      },
    }),
});
