import { Component, inject } from '@angular/core';
import { WorldThrowService } from 'src/app/services/world-throw.service';

/**
 * Confirmación al tirar un objeto al suelo (arrastrado fuera de los menús). Siempre
 * montado en el layout; se muestra mientras `WorldThrowService.pending$` tiene un
 * objeto. El check «No volver a preguntar» activa el ajuste `throwNoConfirm`
 * (también editable en Ajustes → Interfaz).
 */
@Component({
  selector: 'app-throw-confirm-modal',
  templateUrl: './throw-confirm-modal.component.html',
  // Reutiliza el marco/paleta (y los estilos por tema) del modal de borrar edificio.
  styleUrls: ['../build-delete-modal/build-delete-modal.component.scss', './throw-confirm-modal.component.scss'],
  standalone: false,
})
export class ThrowConfirmModalComponent {
  private worldThrow = inject(WorldThrowService);

  readonly pending$ = this.worldThrow.pending$;
  dontAsk = false;

  confirm(): void {
    this.worldThrow.confirmPending(this.dontAsk);
    this.dontAsk = false;
  }

  cancel(): void {
    this.worldThrow.cancelPending();
    this.dontAsk = false;
  }
}
