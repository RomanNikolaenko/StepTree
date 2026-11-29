import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { UpdateService } from '../update/update.service';
import { FONT_SCALES, SettingsService, Theme } from './settings.service';

/** Вікно «Налаштування»: акаунт, тема, розмір шрифту й оновлення. Відкривається з меню користувача або Ctrl+,. */
@Component({
  selector: 'app-settings-dialog',
  imports: [DecimalPipe],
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

          <div class="row">
            <span class="label" id="font-label">Розмір шрифту</span>
            <div class="segmented" role="radiogroup" aria-labelledby="font-label">
              @for (scale of fontScales; track scale) {
                <button
                  type="button"
                  role="radio"
                  [attr.aria-checked]="settings.fontScale() === scale"
                  [class.on]="settings.fontScale() === scale"
                  (click)="settings.setFontScale(scale)"
                >
                  {{ scale * 100 | number: '1.0-0' }}%
                </button>
              }
            </div>
          </div>

          <div class="row">
            <span class="label">Версія</span>
            <span class="version">
              @if (update.state() === 'unsupported') {
                <span class="hint">Оновлення доступні в застосунку</span>
              } @else {
                <span class="value">{{ update.currentVersion() ?? '—' }}</span>
                @switch (update.state()) {
                  @case ('checking') {
                    <button class="btn" type="button" disabled>Перевірка…</button>
                  }
                  @case ('available') {
                    <button class="btn btn--primary" type="button" (click)="update.install()">
                      Оновити до {{ update.availableVersion() }}
                    </button>
                  }
                  @case ('downloading') {
                    <button class="btn" type="button" disabled>
                      Завантаження{{ percent() === null ? '…' : ' ' + percent() + '%' }}
                    </button>
                  }
                  @case ('restarting') {
                    <button class="btn" type="button" disabled>Перезапуск…</button>
                  }
                  @default {
                    <button class="btn" type="button" (click)="update.check()">
                      Перевірити оновлення
                    </button>
                  }
                }
              }
            </span>
          </div>
          @if (update.state() === 'upToDate') {
            <p class="status">Остання версія — оновлень немає.</p>
          }
          @if (update.error(); as error) {
            <p class="status status--error">{{ error }}</p>
          }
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
      font-size: calc(12px * var(--font-scale));
      font-weight: 550;
    }

    .value {
      min-width: 0;
      overflow: hidden;
      font-size: calc(12.5px * var(--font-scale));
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .version {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;

      .btn {
        padding: 4px 10px;
      }
    }

    .hint {
      color: var(--muted);
      font-size: calc(12px * var(--font-scale));
    }

    .status {
      margin: -4px 0 6px;
      color: var(--muted);
      font-size: calc(11.5px * var(--font-scale));
      text-align: right;

      &--error {
        color: var(--danger);
      }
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
        font-size: calc(12px * var(--font-scale));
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
  protected readonly update = inject(UpdateService);
  protected readonly percent = computed(() => {
    const progress = this.update.progress();
    return progress === null ? null : Math.round(progress * 100);
  });
  protected readonly fontScales = FONT_SCALES;
  protected readonly themes: { value: Theme; label: string }[] = [
    { value: 'system', label: 'Системна' },
    { value: 'light', label: 'Світла' },
    { value: 'dark', label: 'Темна' },
  ];
}
