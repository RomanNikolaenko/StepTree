import { TestBed } from '@angular/core/testing';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
    TestBed.configureTestingModule({});
  });

  it('follows the system theme by default', () => {
    const settings = TestBed.inject(SettingsService);

    expect(settings.theme()).toBe('system');
    expect(document.documentElement.dataset['theme']).toBeUndefined();
  });

  it('forces a theme and remembers it', () => {
    const settings = TestBed.inject(SettingsService);

    settings.setTheme('dark');

    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('step-tree.theme')).toBe('dark');
  });

  it('applies the saved theme on start', () => {
    localStorage.setItem('step-tree.theme', 'light');

    const settings = TestBed.inject(SettingsService);

    expect(settings.theme()).toBe('light');
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('goes back to the system theme', () => {
    const settings = TestBed.inject(SettingsService);
    settings.setTheme('dark');

    settings.setTheme('system');

    expect(document.documentElement.dataset['theme']).toBeUndefined();
    expect(localStorage.getItem('step-tree.theme')).toBe('system');
  });

  it('ignores an unknown saved value', () => {
    localStorage.setItem('step-tree.theme', 'neon');
    expect(TestBed.inject(SettingsService).theme()).toBe('system');
  });
});
