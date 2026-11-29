import { Injectable, signal } from '@angular/core';

export type Theme = 'system' | 'light' | 'dark';

const THEME_KEY = 'step-tree.theme';
const THEMES: readonly Theme[] = ['system', 'light', 'dark'];
const FONT_SCALE_KEY = 'step-tree.font-scale';
/** Множники розміру тексту: усі `font-size` у стилях помножені на `--font-scale`. */
export const FONT_SCALES: readonly number[] = [0.9, 1, 1.15, 1.3];

function savedTheme(): Theme {
  const value = localStorage.getItem(THEME_KEY) as Theme | null;
  return value && THEMES.includes(value) ? value : 'system';
}

function savedFontScale(): number {
  const value = Number(localStorage.getItem(FONT_SCALE_KEY));
  return FONT_SCALES.includes(value) ? value : 1;
}

function applyFontScale(scale: number): void {
  document.documentElement.style.setProperty('--font-scale', String(scale));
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
  readonly fontScale = signal(savedFontScale());
  readonly isOpen = signal(false);

  constructor() {
    applyTheme(this.theme());
    applyFontScale(this.fontScale());
  }

  setTheme(theme: Theme): void {
    this.theme.set(theme);
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
  }

  setFontScale(scale: number): void {
    if (!FONT_SCALES.includes(scale)) return;
    this.fontScale.set(scale);
    localStorage.setItem(FONT_SCALE_KEY, String(scale));
    applyFontScale(scale);
  }

  open(): void {
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
  }
}
