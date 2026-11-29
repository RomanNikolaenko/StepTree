import { Directive, ElementRef, afterNextRender, inject } from '@angular/core';

/** Ставить курсор у поле відразу після появи — потрібно для редагування кроків. */
@Directive({
  selector: '[appAutoFocus]',
})
export class AutoFocus {
  private readonly host = inject<ElementRef<HTMLInputElement>>(ElementRef);

  constructor() {
    afterNextRender(() => {
      this.host.nativeElement.focus();
      this.host.nativeElement.select();
    });
  }
}
