import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Лого StepTree: зелений паросток і назва. `size` — висота значка в px. */
@Component({
  selector: 'app-logo',
  template: `
    <svg
      class="mark"
      viewBox="0 0 16 16"
      aria-hidden="true"
      [attr.width]="size()"
      [attr.height]="size()"
    >
      <path class="leaf" d="M8 8.2C8 4.6 10.6 2 14.6 2c0 4-2.6 6.6-6.6 6.2Z" />
      <path class="leaf leaf--small" d="M8 10.4C8 7.6 6 5.7 2.4 5.7c0 3 2.2 5 5.6 4.7Z" />
      <path class="stem" d="M8 15V7.6" />
    </svg>
    <span class="name">StepTree</span>
  `,
  styles: `
    :host {
      --logo-green: #2f9e55;

      display: inline-flex;
      align-items: center;
      gap: 0.35em;
      color: var(--text);
      font-weight: 650;
      letter-spacing: -0.01em;
      white-space: nowrap;
    }

    @media (prefers-color-scheme: dark) {
      :host {
        --logo-green: #4cc26f;
      }
    }

    .mark {
      flex: none;
    }

    .leaf {
      fill: var(--logo-green);
    }

    .leaf--small {
      opacity: 0.8;
    }

    .stem {
      fill: none;
      stroke: var(--logo-green);
      stroke-width: 1.6;
      stroke-linecap: round;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', 'aria-label': 'StepTree' },
})
export class Logo {
  readonly size = input(14);
}
