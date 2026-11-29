import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AutoAttackService {
  isEnabled = false;
  // Con el auto-ataque encendido, la escena lanza además las habilidades de la fila de abajo
  // (izquierda → derecha). Sin auto-ataque, las habilidades solo salen al pulsar su botón.

  toggle(): void {
    this.isEnabled = !this.isEnabled;
    // Al encenderlo actúa YA: descarta la pausa por input manual que hubiera en curso
    // (si no, tras moverte esperaba hasta 3 s a arrancar).
    if (this.isEnabled) { this.pausedUntil = 0; this.movePausedUntil = 0; }
  }

  // ── Modo híbrido ────────────────────────────────────────────────────────────
  // Moverte (o mantener atacar) con el auto activo SOLO suspende el auto-movimiento:
  // el auto sigue pegando a lo que tengas a tiro y lanzando skills. Se renueva
  // mientras dure el input y el auto vuelve a andar poco después de soltar.

  private movePausedUntil = 0;

  pauseMovement(ms = 500): void {
    const until = Date.now() + ms;
    if (until > this.movePausedUntil) this.movePausedUntil = until;
  }

  get isMovementPaused(): boolean {
    return Date.now() < this.movePausedUntil;
  }

  // ── Pausa total ─────────────────────────────────────────────────────────────
  // Portales, construir o interactuar (espacio) paran TODA la automatización un rato.

  private pausedUntil = 0;

  pauseAutomation(ms = 3000): void {
    const until = Date.now() + ms;
    if (until > this.pausedUntil) this.pausedUntil = until;
  }

  get isPausedByManual(): boolean {
    return Date.now() < this.pausedUntil;
  }
}
