import { Injectable, signal } from '@angular/core';

export type Theme = 'system' | 'light' | 'dark';

const THEME_KEY = 'step-tree.theme';
const THEMES: readonly Theme[] = ['system', 'light', 'dark'];

function savedTheme(): Theme {
  const value = localStorage.getItem(THEME_KEY) as Theme | null;
  return value && THEMES.includes(value) ? value : 'system';
}

/** Застосовує тему до `<html data-theme>`; «system» — без атрибута, за налаштуванням ОС. */
function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset['theme'];
  else root.dataset['theme'] = theme;
}

/** Налаштування застосунку на цьому комп'ютері (не синхронізуються). */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly theme = signal<Theme>(savedTheme());
  readonly isOpen = signal(false);

  constructor() {
    applyTheme(this.theme());
  }

  setTheme(theme: Theme): void {
    this.theme.set(theme);
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
  }

  open(): void {
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
  }
}
