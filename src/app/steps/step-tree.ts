import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { ProjectsStore } from '../state/projects-store';
import { StepRow } from '../state/models';
import { flatten } from '../state/tree';
import { DialogService } from '../ui/dialog.service';
import { AutoFocus } from './auto-focus';

@Component({
  selector: 'app-step-tree',
  imports: [AutoFocus],
  templateUrl: './step-tree.html',
  styleUrl: './step-tree.scss',
})
export class StepTree {
  protected readonly store = inject(ProjectsStore);
  private readonly dialog = inject(DialogService);
  protected readonly rows = computed(() => flatten(this.store.selectedProject()?.steps ?? []));
  protected readonly editingId = signal<string | null>(null);
  protected readonly editingProjectName = signal(false);

  private readonly stepInputs = viewChildren<ElementRef<HTMLInputElement>>('stepInput');

  /** Увімкнено, поки Tab переміщує крок: втрата фокуса тоді не закриває редагування. */
  private keepEditing = false;

  constructor() {
    afterRenderEffect(() => {
      const id = this.editingId();
      if (!id) return;
      const input = this.stepInputs().find((ref) => ref.nativeElement.dataset['stepId'] === id);
      if (!input) return;
      if (document.activeElement !== input.nativeElement) {
        input.nativeElement.focus();
        input.nativeElement.select();
      }
      this.keepEditing = false;
    });
  }

  protected addRootStep(): void {
    this.editingId.set(this.store.addRootStep());
  }

  protected addChild(id: string): void {
    this.editingId.set(this.store.addChild(id));
  }

  /** Крок без підкроків видаляється одразу; з підкроками — після підтвердження. */
  protected async remove(row: StepRow): Promise<void> {
    if (row.hasChildren) {
      const confirmed = await this.dialog.confirm({
        title: 'Видалити крок?',
        message: `Крок ${row.number} «${row.step.title || 'Без назви'}» буде видалено разом з усіма підкроками.`,
        confirmLabel: 'Видалити',
        danger: true,
      });
      if (!confirmed) return;
    }
    this.store.remove(row.step.id);
  }

  protected onBlur(id: string, value: string): void {
    if (this.keepEditing) {
      this.keepEditing = false;
      if (value.trim()) this.store.rename(id, value);
      return;
    }
    this.commit(id, value);
  }

  /** Enter — новий сусідній крок, Tab / Shift+Tab — зміна рівня, Escape — завершити. */
  protected onKey(event: KeyboardEvent, id: string): void {
    const value = (event.target as HTMLInputElement).value;
    switch (event.key) {
      case 'Enter':
        event.preventDefault();
        if (!value.trim()) {
          this.commit(id, value);
          return;
        }
        this.store.rename(id, value);
        this.editingId.set(this.store.addSibling(id));
        return;
      case 'Tab':
        event.preventDefault();
        if (!value.trim()) return;
        this.keepEditing = true;
        this.store.rename(id, value);
        if (event.shiftKey) {
          this.store.outdent(id);
        } else {
          this.store.indent(id);
        }
        return;
      case 'Escape':
        event.preventDefault();
        this.commit(id, value);
        return;
    }
  }

  protected commitProjectName(value: string): void {
    const project = this.store.selectedProject();
    if (project) this.store.renameProject(project.id, value);
    this.editingProjectName.set(false);
  }

  private commit(id: string, value: string): void {
    if (value.trim()) {
      this.store.rename(id, value);
    } else {
      // Крок без назви не має сенсу — закриваємо редагування видаленням.
      this.store.remove(id);
    }
    if (this.editingId() === id) this.editingId.set(null);
  }
}
