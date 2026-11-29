import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { UpdateService } from './update.service';

/** Банер у сайдбарі, коли вийшла нова версія: «Оновити», прогрес завантаження, перезапуск. */
@Component({
  selector: 'app-update-banner',
  template: `
    @switch (update.state()) {
      @case ('available') {
        <div class="update">
          <span class="update__text">Доступна версія {{ update.availableVersion() }}</span>
          <button class="btn btn--primary update__btn" type="button" (click)="update.install()">
            Оновити
          </button>
        </div>
      }
      @case ('downloading') {
        <div class="update">
          <span class="update__text"
            >Завантаження{{ percent() === null ? '…' : ' ' + percent() + '%' }}</span
          >
          <div class="track"><span [style.width.%]="percent() ?? 100"></span></div>
        </div>
      }
      @case ('restarting') {
        <div class="update"><span class="update__text">Перезапуск…</span></div>
      }
    }
  `,
  styles: `
    .update {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
      margin-bottom: 8px;
      padding: 8px 9px;
      border: 1px solid var(--line2);
      border-radius: 9px;
      background: var(--panel);
    }

    .update__text {
      flex: 1;
      min-width: 0;
      font-size: calc(11.5px * var(--font-scale));
      font-weight: 600;
    }

    .update__btn {
      padding: 3px 9px;
      font-size: calc(11.5px * var(--font-scale));
    }

    .track {
      flex-basis: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UpdateBanner {
  protected readonly update = inject(UpdateService);
  protected readonly percent = computed(() => {
    const progress = this.update.progress();
    return progress === null ? null : Math.round(progress * 100);
  });
}
