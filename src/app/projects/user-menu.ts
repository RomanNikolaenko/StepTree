import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SettingsService } from '../settings/settings.service';
import { SyncService } from '../sync/sync.service';
import { changesLabel } from './changes-label';

/** Милозвучність: після голосного — «в черзі» («1 зміна в черзі»), після приголосного — «у». */
function inQueue(label: string): string {
  return /[аеєиіїоуюя]$/i.test(label) ? `${label} в черзі` : `${label} у черзі`;
}

/** Низ сайдбару: аватар, пошта й стан синхронізації; клік відкриває меню «Налаштування / Вийти». */
@Component({
  selector: 'app-user-menu',
  templateUrl: './user-menu.html',
  styleUrl: './user-menu.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
})
export class UserMenu {
  protected readonly auth = inject(AuthService);
  protected readonly sync = inject(SyncService);
  private readonly settings = inject(SettingsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly open = signal(false);
  protected readonly initial = computed(() => (this.auth.email().trim()[0] ?? '?').toUpperCase());

  protected readonly syncLabel = computed(() => {
    const status = this.sync.status();
    switch (status.state) {
      case 'syncing':
        return 'Синхронізація…';
      case 'offline':
        return status.pending ? `Офлайн · ${inQueue(changesLabel(status.pending))}` : 'Офлайн';
      case 'error':
        return 'Помилка синхронізації';
      default:
        return 'Синхронізовано';
    }
  });

  protected toggle(): void {
    this.open.update((open) => !open);
  }

  protected openSettings(): void {
    this.open.set(false);
    this.settings.open();
  }

  protected signOut(): void {
    this.open.set(false);
    void this.auth.signOut();
  }

  /** Клік поза меню закриває його. */
  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
