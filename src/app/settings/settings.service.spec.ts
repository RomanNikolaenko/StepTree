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

  describe('font size', () => {
    const scale = () => document.documentElement.style.getPropertyValue('--font-scale');

    beforeEach(() => document.documentElement.style.removeProperty('--font-scale'));

    it('starts at 100%', () => {
      const settings = TestBed.inject(SettingsService);
      expect(settings.fontScale()).toBe(1);
      expect(scale()).toBe('1');
    });

    it('scales every text and remembers the choice', () => {
      const settings = TestBed.inject(SettingsService);

      settings.setFontScale(1.15);

      expect(settings.fontScale()).toBe(1.15);
      expect(scale()).toBe('1.15');
      expect(localStorage.getItem('step-tree.font-scale')).toBe('1.15');
    });

    it('applies the saved size on start and ignores unknown values', () => {
      localStorage.setItem('step-tree.font-scale', '1.3');
      expect(TestBed.inject(SettingsService).fontScale()).toBe(1.3);

      TestBed.resetTestingModule();
      localStorage.setItem('step-tree.font-scale', '7');
      expect(TestBed.inject(SettingsService).fontScale()).toBe(1);
    });
  });
});
