import { ChangeDetectionStrategy, Component } from '@angular/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Logo } from './logo';

/**
 * Власний заголовок вікна (системна рамка вимкнена в tauri.conf.json).
 * Тягнути вікно можна за весь рядок, подвійний клік розгортає його.
 */
@Component({
  selector: 'app-title-bar',
  imports: [Logo],
  template: `
    <!-- pointer-events: none — щоб за лого теж можна було тягнути вікно -->
    <app-logo class="logo" [size]="14" />
    <span class="space" data-tauri-drag-region></span>
    <button class="ctl" type="button" title="Згорнути" (click)="minimize()">—</button>
    <button class="ctl" type="button" title="Розгорнути" (click)="toggleMaximize()">▢</button>
    <button class="ctl ctl--close" type="button" title="Закрити" (click)="close()">✕</button>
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
      font-size: calc(11px * var(--font-scale));
      cursor: pointer;

      &:hover {
        background: var(--line);
        color: var(--text);
      }

      &--close:hover {
        background: #e81123;
        color: #fff;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-tauri-drag-region': '', class: 'on-side' },
})
export class TitleBar {
  protected minimize(): void {
    void getCurrentWindow().minimize();
  }

  protected toggleMaximize(): void {
    void getCurrentWindow().toggleMaximize();
  }

  protected close(): void {
    void getCurrentWindow().close();
  }
}
