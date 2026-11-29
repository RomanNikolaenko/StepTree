import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SettingsService, Theme } from './settings.service';

/** Вікно «Налаштування»: акаунт і тема. Відкривається з меню користувача або Ctrl+,. */
@Component({
  selector: 'app-settings-dialog',
  template: `
    @if (settings.isOpen()) {
      <div class="modal-backdrop" (click)="settings.close()">
        <section
          class="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
          (click)="$event.stopPropagation()"
        >
          <header class="head">
            <h2 id="settings-title">Налаштування</h2>
            <button class="close" type="button" aria-label="Закрити" (click)="settings.close()">
              ✕
            </button>
          </header>

          <div class="row">
            <span class="label">Акаунт</span>
            <span class="value">{{ auth.email() }}</span>
          </div>

          <div class="row">
            <span class="label" id="theme-label">Тема</span>
            <div class="segmented" role="radiogroup" aria-labelledby="theme-label">
              @for (option of themes; track option.value) {
                <button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="settings.theme() === option.value"
                  [class.on]="settings.theme() === option.value"
                  (click)="settings.setTheme(option.value)"
                >
                  {{ option.label }}
                </button>
              }
            </div>
          </div>
        </section>
      </div>
    }
  `,
  styles: `
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
    }

    .close {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;

      &:hover {
        background: var(--accent-soft);
        color: var(--text);
      }
    }

    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }

    .label {
      color: var(--muted);
      font-size: 12px;
      font-weight: 550;
    }

    .value {
      min-width: 0;
      overflow: hidden;
      font-size: 12.5px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .segmented {
      display: flex;
      padding: 2px;
      border: 1px solid var(--line2);
      border-radius: 8px;
      background: var(--bg);

      button {
        padding: 4px 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--muted);
        font-size: 12px;
        font-weight: 550;
        cursor: pointer;

        &.on {
          background: var(--accent);
          color: var(--on-accent);
        }

        &:not(.on):hover {
          color: var(--text);
        }
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'settings.close()' },
})
export class SettingsDialog {
  protected readonly settings = inject(SettingsService);
  protected readonly auth = inject(AuthService);
  protected readonly themes: { value: Theme; label: string }[] = [
    { value: 'system', label: 'Системна' },
    { value: 'light', label: 'Світла' },
    { value: 'dark', label: 'Темна' },
  ];
}
