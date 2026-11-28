import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

const OUTSIDE_KEY = 'quest_tracker_outside';

/**
 * Estado compartido del rastreador de misiones (HUD) entre el top-bar y el tracker:
 *
 * - `inPanel$`: el panel de info del mapa está abierto en la pestaña Misiones. Entonces el
 *   MISMO rastreador se pinta encima del panel, en madera, en la misma posición exacta.
 * - `outsideEnabled`: el ojo de DENTRO del panel. Apagado = fuera del panel no se ve nada
 *   de misiones (ni lista ni ojo). Encendido = el rastreador de fuera funciona como siempre
 *   (su ojo solo pliega/despliega la lista). Se recuerda entre sesiones.
 */
@Injectable({ providedIn: 'root' })
export class QuestTrackerUiService {
  readonly inPanel$ = new BehaviorSubject<boolean>(false);
  outsideEnabled = this.readOutside();

  setInPanel(v: boolean): void {
    if (this.inPanel$.value !== v) this.inPanel$.next(v);
  }

  toggleOutside(): void {
    this.outsideEnabled = !this.outsideEnabled;
    try { localStorage.setItem(OUTSIDE_KEY, this.outsideEnabled ? '1' : '0'); } catch { /* sin storage */ }
  }

  private readOutside(): boolean {
    try { return localStorage.getItem(OUTSIDE_KEY) !== '0'; } catch { return true; }
  }
}
