import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { CHOP_ENERGY_MAX, CHOP_ENERGY_REGEN_MS } from '../scenes/gamescene/tree-species';

/** Estado guardado (por personaje, en GameSnapshot.chopEnergy). */
export interface ChopEnergySnapshot {
  /** Energía en el instante `at`. */
  energy: number;
  /** Epoch ms del último cambio: desde ahí se cuenta lo recuperado. */
  at: number;
  /** Tier del último árbol talado: es lo que sigue talando el personaje con el juego cerrado. */
  lastTier: number;
}

/**
 * Energía de tala: lo que limita cuántos árboles se pueden talar. Cada árbol gasta 1 punto;
 * se recupera 1 cada CHOP_ENERGY_REGEN_MS hasta CHOP_ENERGY_MAX, también con el juego cerrado
 * (se calcula por tiempo transcurrido, no con un temporizador).
 */
@Injectable({ providedIn: 'root' })
export class ChopEnergyService {
  readonly regenMs = CHOP_ENERGY_REGEN_MS;

  /** Puntos extra sobre los 5 de inicio. De momento nada los da: aquí se sumarán los
   *  desbloqueos que amplíen la energía (talentos, mejoras…) con `setBonus`. */
  private bonus = 0;
  /** Tope de energía = los de inicio + lo desbloqueado. */
  get max(): number { return CHOP_ENERGY_MAX + this.bonus; }
  /** Fija los puntos extra desbloqueados (no rellena la barra: los nuevos se recargan). */
  setBonus(extra: number): void {
    this.settle();
    this.bonus = Math.max(0, Math.floor(extra));
    this.energy = Math.min(this.energy, this.max);
    this.energy$.next(this.energy);
  }

  private energy = CHOP_ENERGY_MAX;
  private at = Date.now();
  private _lastTier = 1;

  /** Energía actual (para la UI). Se refresca al gastar y cada vez que se consulta `current`. */
  readonly energy$ = new BehaviorSubject<number>(CHOP_ENERGY_MAX);
  /** Cambios que deben guardarse (auto-save del personaje). */
  readonly changes$ = new Subject<void>();

  /** Pone al día la energía con lo recuperado desde `at`. */
  private settle(): void {
    const now = Date.now();
    if (this.energy >= this.max) { this.energy = this.max; this.at = now; return; }
    const gained = Math.floor((now - this.at) / this.regenMs);
    if (gained <= 0) return;
    this.energy = Math.min(this.max, this.energy + gained);
    this.at = this.energy >= this.max ? now : this.at + gained * this.regenMs;
    if (this.energy$.value !== this.energy) this.energy$.next(this.energy);
  }

  /** Energía disponible ahora mismo. */
  get current(): number {
    this.settle();
    return this.energy;
  }

  /** Ms que faltan para el siguiente punto (0 si está llena). */
  get msToNext(): number {
    this.settle();
    return this.energy >= this.max ? 0 : Math.max(0, this.regenMs - (Date.now() - this.at));
  }

  /** Tier del último árbol talado. */
  get lastTier(): number { return this._lastTier; }

  /** Gasta 1 punto al talar un árbol de `tier`. false si no queda energía. */
  spend(tier: number): boolean {
    this.settle();
    if (this.energy <= 0) return false;
    if (this.energy >= this.max) this.at = Date.now();   // empieza a contar la recarga
    this.energy--;
    this._lastTier = tier;
    this.energy$.next(this.energy);
    this.changes$.next();
    return true;
  }

  /** Árboles que da para talar una ausencia de `elapsedMs`: la energía que había al irse
   *  más la que se fue recuperando (y gastando) mientras tanto. */
  offlineBudget(elapsedMs: number): number {
    return Math.max(0, this.energy + Math.floor(Math.max(0, elapsedMs) / this.regenMs));
  }

  /** Tras una ausencia talando: se gastó todo lo disponible salvo `left` puntos. */
  settleOffline(left: number): void {
    this.energy = Math.max(0, Math.min(this.max, Math.floor(left)));
    this.at = Date.now();
    this.energy$.next(this.energy);
    this.changes$.next();
  }

  getSnapshot(): ChopEnergySnapshot {
    return { energy: this.energy, at: this.at, lastTier: this._lastTier };
  }

  /** Personaje sin dato guardado (nuevo o anterior a la energía): empieza con la barra llena. */
  restoreFromSnapshot(s: ChopEnergySnapshot | null | undefined): void {
    const now = Date.now();
    this.energy = Math.max(0, Math.min(this.max, Math.floor(s?.energy ?? this.max)));
    // Un `at` en el futuro (reloj cambiado) no puede dejar la recarga parada.
    this.at = Math.min(now, s?.at ?? now);
    this._lastTier = Math.max(1, Math.floor(s?.lastTier ?? 1));
    this.energy$.next(this.energy);
  }
}
