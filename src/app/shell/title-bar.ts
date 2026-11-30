import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { APP_WINDOW } from './app-window';
import { Logo } from './logo';

/**
 * Власний заголовок вікна (системна рамка вимкнена в tauri.conf.json).
 * Тягнути вікно можна за весь рядок, подвійний клік розгортає його.
 * Середня кнопка — як у Windows: квадрат, коли вікно звичайне, і два квадрати, коли розгорнуте.
 */
@Component({
  selector: 'app-title-bar',
  imports: [Logo],
  template: `
    <!-- pointer-events: none — щоб за лого теж можна було тягнути вікно -->
    <app-logo class="logo" [size]="14" />
    <span class="space" data-tauri-drag-region></span>
    <button class="ctl ctl--min" type="button" title="Згорнути" aria-label="Згорнути" (click)="minimize()">
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5.5h10" /></svg>
    </button>
    <button
      class="ctl ctl--max"
      type="button"
      [title]="maximizeLabel()"
      [attr.aria-label]="maximizeLabel()"
      (click)="toggleMaximize()"
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        @if (maximized()) {
          <g class="restore">
            <rect x="0.5" y="2.5" width="7" height="7" />
            <path d="M2.5 2.5v-2h7v7h-2" />
          </g>
        } @else {
          <rect x="0.5" y="0.5" width="9" height="9" />
        }
      </svg>
    </button>
    <button class="ctl ctl--close" type="button" title="Закрити" aria-label="Закрити" (click)="close()">
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0.5 0.5l9 9m0-9l-9 9" /></svg>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex: none;
      align-items: center;
      gap: 8px;
      height: 34px;
      padding: 0 4px 0 12px;
      border-bottom: 1px solid var(--line);
      background: var(--side);
      user-select: none;
    }

    .logo {
      --logo-green: var(--side-accent);

      font-size: calc(12px * var(--font-scale));
      pointer-events: none;
    }

    .space {
      flex: 1;
      align-self: stretch;
    }

    .ctl {
      display: grid;
      place-items: center;
      width: 30px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;

      &:hover {
        background: var(--line);
        color: var(--text);
      }

      &--close:hover {
        background: #e81123;
        color: #fff;
      }

      svg {
        width: 10px;
        height: 10px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-tauri-drag-region': '', class: 'on-side' },
})
export class TitleBar {
  private readonly window = inject(APP_WINDOW);

  /** Чи вікно зараз розгорнуте — оновлюється після кожної зміни розміру (кнопка, подвійний клік, Win+↑). */
  protected readonly maximized = signal(false);

  protected maximizeLabel(): string {
    return this.maximized() ? 'Відновити' : 'Розгорнути';
  }

  constructor() {
    this.refresh();

    let unlisten: (() => void) | null = null;
    let destroyed = false;
    void this.window.onResized(() => this.refresh()).then((stop) => {
      if (destroyed) stop();
      else unlisten = stop;
    });
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      unlisten?.();
    });
  }

  private refresh(): void {
    void this.window.isMaximized().then((maximized) => this.maximized.set(maximized));
  }

  protected minimize(): void {
    void this.window.minimize();
  }

  protected toggleMaximize(): void {
    void this.window.toggleMaximize();
  }

  protected close(): void {
    void this.window.close();
  }
}
