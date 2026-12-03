import { Injectable } from '@angular/core';
import { BehaviorSubject, distinctUntilChanged, map, Subject } from 'rxjs';

export interface PlayerState {
  coins: number;
  specialCoins: number;
  // NOTA: las estrellas (`stars`) y los hitos del run (`runMilestones`) YA NO viven
  // aquí: son progresión COMPARTIDA de cuenta → RunProgressService (global, no se
  // resetea al cambiar de personaje). Las stats de por vida del run (worldKills,
  // totalDeaths, worldBestDistanceM) SÍ siguen siendo per-personaje.
  worldKills: number;        // enemigos abatidos en el Modo Mundo: TOTAL de por vida (stats)
  currentKills: number;      // enemigos abatidos en la EXPEDICIÓN actual (se reinicia por run)
  worldBestDistanceM: number; // mejor distancia (m) alcanzada en una carrera
  explorationDistanceM: number; // distancia (m) explorada acumulada: crece corriendo
                                 // Y estando AFK (+10 m/min); la carrera resume desde aquí
  exp: number;
  lvl: number;
  hp: number;
  hpMax: number;
  mp: number;
  mpMax: number;
  lifetimeCoins: number;
  totalDeaths: number;       // muertes TOTALES de por vida (para estadísticas; nunca se reinicia)
  currentDeaths: number;     // muertes de la expedición ACTUAL; se reinicia al volver a casa
}

export const MAX_LEVEL = 100;

/** Exp requerida para pasar del nivel `lvl` al siguiente.
 *  Progresión 2026-12-03: rápida al principio y empinada después. Nivel 1 → 100 (el
 *  arranque en Asgard: ~17 slimes a 6); luego 50·nivel^2,2 + 50. Simulado jugando
 *  activo: nv 3 ≈ 5 min, nv 5 ≈ 20 min, nv 10 ≈ 2 h, nv 20 ≈ 8 h (fin del mundo 1). */
export function expNeeded(lvl: number): number {
  if (lvl <= 1) return 100;
  return Math.round(50 * Math.pow(lvl, 2.2) + 50);
}

const INITIAL_STATE: PlayerState = {
  coins: 0,
  specialCoins: 0,
  worldKills: 0,
  currentKills: 0,
  worldBestDistanceM: 0,
  explorationDistanceM: 0,
  exp: 0,
  lvl: 1,
  hp: 100,
  hpMax: 100,
  mp: 100,
  mpMax: 100,
  lifetimeCoins: 0,
  totalDeaths: 0,
  currentDeaths: 0,
};

@Injectable({ providedIn: 'root' })
export class PlayerStateService {
  private readonly _state$ = new BehaviorSubject<PlayerState>(INITIAL_STATE);

  readonly coinDropped$  = new Subject<number>();
  /** Oro y EXP ganados LUCHANDO (botín y bajas), sin recompensas de misión ni ganancias
   *  AFK: lo que cuenta la sesión del mapa (MapSessionService) para dar el ritmo por hora. */
  readonly combatCoins$  = new Subject<number>();
  readonly combatExp$    = new Subject<number>();
  readonly levelUp$      = new Subject<number>();
  readonly state$        = this._state$.asObservable();
  readonly coins$        = this.state$.pipe(map(s => s.coins || 0),   distinctUntilChanged());
  readonly specialCoins$ = this.state$.pipe(map(s => s.specialCoins), distinctUntilChanged());
  readonly worldKills$   = this.state$.pipe(map(s => s.worldKills ?? 0), distinctUntilChanged());
  readonly currentKills$ = this.state$.pipe(map(s => s.currentKills ?? 0), distinctUntilChanged());
  readonly worldBestDistanceM$ = this.state$.pipe(map(s => s.worldBestDistanceM ?? 0), distinctUntilChanged());
  readonly currentDeaths$ = this.state$.pipe(map(s => s.currentDeaths ?? 0), distinctUntilChanged());
  readonly totalDeaths$  = this.state$.pipe(map(s => s.totalDeaths ?? 0), distinctUntilChanged());
  readonly exp$          = this.state$.pipe(map(s => s.exp || 0),     distinctUntilChanged());
  readonly lvl$          = this.state$.pipe(map(s => s.lvl),          distinctUntilChanged());
  readonly expProgress$  = this.state$.pipe(
    map(s => s.lvl >= MAX_LEVEL ? 1 : (s.exp || 0) / expNeeded(s.lvl)),
    distinctUntilChanged()
  );

  setFromProfile(profile: any): void {
    if (!profile) return;
    this._state$.next({
      coins:         profile.coins          ?? 0,
      // Acepta camelCase (snapshots/EMPTY_STATE) y snake_case (fila legacy de Supabase):
      // solo con `special_coins` se perdían las Marcas al restaurar un snapshot.
      specialCoins:  profile.specialCoins ?? profile.special_coins ?? 0,
      worldKills:    profile.worldKills     ?? 0,
      currentKills:  profile.currentKills   ?? 0,
      worldBestDistanceM: profile.worldBestDistanceM ?? 0,
      explorationDistanceM: profile.explorationDistanceM ?? 0,
      exp:           profile.exp            ?? 0,
      lvl:           profile.lvl            ?? 1,
      hp:            profile.hp             ?? profile.current_hp ?? 100,
      hpMax:         profile.hpMax          ?? profile.max_hp     ?? 100,
      mp:            profile.mp             ?? 100,
      mpMax:         profile.mpMax          ?? 100,
      lifetimeCoins: profile.lifetimeCoins  ?? 0,
      totalDeaths:   profile.totalDeaths    ?? 0,
      currentDeaths: profile.currentDeaths  ?? 0,
    });
  }

  addCoins(amount: number): void {
    this._patch({ coins: (this._state$.getValue().coins || 0) + (amount || 0) });
  }

  /** `combat = true`: oro recogido del botín de un enemigo (cuenta para el ritmo por hora). */
  collectCoins(amount: number, combat = false): void {
    const s = this._state$.getValue();
    const add = amount || 0;   // evita NaN si llega undefined/NaN
    this._patch({ coins: (s.coins || 0) + add, lifetimeCoins: (s.lifetimeCoins || 0) + add });
    this.coinDropped$.next(add);
    if (combat && add > 0) this.combatCoins$.next(add);
  }

  /** Moneda de pago (especial): contador propio, persistido junto a las monedas.
   *  Se recoge al pisar el drop especial (type 'special'). */
  collectSpecialCoins(amount: number): void {
    const s = this._state$.getValue();
    this._patch({ specialCoins: (s.specialCoins ?? 0) + (amount || 0) });
  }

  /** Gasta Marcas del condenado (moneda premium). false si no alcanzan. */
  spendSpecialCoins(amount: number): boolean {
    const s = this._state$.getValue();
    const current = s.specialCoins ?? 0;
    if (!(amount > 0) || current < amount) return false;
    this._patch({ specialCoins: current - amount });
    return true;
  }

  // Las estrellas y los hitos del run (antes aquí: collectStars/hasRunMilestone/
  // grantRunMilestone/buyRunMilestone) se movieron a RunProgressService (progresión
  // COMPARTIDA de cuenta, no per-personaje). Ver ese servicio.

  /** Suma enemigos abatidos en el Modo Mundo: total de por vida + contador de la run. */
  addWorldKills(amount = 1): void {
    const s = this._state$.getValue();
    this._patch({
      worldKills:   (s.worldKills ?? 0) + amount,
      currentKills: (s.currentKills ?? 0) + amount,
    });
  }

  /** Reinicia el contador de enemigos de la expedición actual (al empezar una run). */
  resetRunKills(): void {
    this._patch({ currentKills: 0 });
  }

  /** Registra la distancia de la carrera actual. Empuja el récord (worldBestDistanceM)
   *  y la distancia explorada (explorationDistanceM, desde donde resume la próxima
   *  carrera). Ambas son monótonas: solo crecen. */
  reportWorldDistance(meters: number): void {
    const s = this._state$.getValue();
    const patch: Partial<PlayerState> = {};
    if (meters > (s.worldBestDistanceM ?? 0))   patch.worldBestDistanceM = meters;
    if (meters > (s.explorationDistanceM ?? 0)) patch.explorationDistanceM = meters;
    if (patch.worldBestDistanceM !== undefined || patch.explorationDistanceM !== undefined) {
      this._patch(patch);
    }
  }

  recordDeath(): void {
    const s = this._state$.getValue();
    // Sube el total de por vida (estadísticas) y el contador de la expedición actual
    // (que se reinicia al volver a casa).
    this._patch({
      totalDeaths:   (s.totalDeaths ?? 0) + 1,
      currentDeaths: (s.currentDeaths ?? 0) + 1,
    });
  }

  /** "Volver a casa" desde el Modo Mundo: reinicia el progreso de la expedición
   *  actual (distancia explorada a 0, contadores de muertes/kills a 0).
   *  Se conserva lo "almacenado": el récord de distancia (worldBestDistanceM) y el
   *  total de muertes de por vida (totalDeaths). Las ESTRELLAS y los hitos son
   *  progresión de cuenta (RunProgressService) y tampoco se tocan aquí. */
  goHomeReset(): void {
    this._patch({ explorationDistanceM: 0, currentDeaths: 0, currentKills: 0 });
  }

  /** `combat = true`: EXP de matar a un enemigo (cuenta para el ritmo por hora). */
  addExp(amount: number, combat = false): void {
    if (combat && amount > 0) this.combatExp$.next(amount);
    const s = this._state$.getValue();
    if (s.lvl >= MAX_LEVEL) return;
    let exp = s.exp || 0;            // '|| 0' neutraliza NaN/undefined (?? no atrapa NaN)
    let lvl = s.lvl || 1;
    exp += amount || 0;
    while (lvl < MAX_LEVEL && exp >= expNeeded(lvl)) {
      exp -= expNeeded(lvl);
      lvl++;
      this.levelUp$.next(lvl);
    }
    if (lvl >= MAX_LEVEL) exp = 0;
    this._patch({ exp, lvl });
  }

  /** Nivel que se tendría tras sumar `amount` de EXP (sin aplicarlo). Ventana AFK. */
  levelAfterExp(amount: number): number {
    const s = this._state$.getValue();
    let exp = (s.exp || 0) + (amount || 0);
    let lvl = s.lvl || 1;
    while (lvl < MAX_LEVEL && exp >= expNeeded(lvl)) {
      exp -= expNeeded(lvl);
      lvl++;
    }
    return lvl;
  }

  /** Exp que falta para llegar al nivel `target` (0 si ya se tiene). */
  expToReachLevel(target: number): number {
    const s = this._state$.getValue();
    let lvl = s.lvl || 1;
    if (lvl >= target || lvl >= MAX_LEVEL) return 0;
    let need = expNeeded(lvl) - (s.exp || 0);
    while (++lvl < Math.min(target, MAX_LEVEL)) need += expNeeded(lvl);
    return Math.max(0, need);
  }

  /** Admin: fija el nivel (1..MAX_LEVEL) con la EXP a 0. Al subir pasa por addExp, así
   *  se emite levelUp$ por cada nivel como al jugar; al bajar, parchea directo. */
  adminSetLevel(target: number): void {
    const lvl = Math.max(1, Math.min(MAX_LEVEL, Math.floor(target) || 1));
    const need = this.expToReachLevel(lvl);
    if (need > 0) this.addExp(need);
    this._patch({ lvl, exp: 0 });
  }

  resetExpCurrentLevel(): void {
    this._patch({ exp: 0 });
  }

  setHp(hp: number, hpMax?: number): void {
    const patch: Partial<PlayerState> = { hp: Math.max(0, hp) };
    if (hpMax !== undefined) patch.hpMax = hpMax;
    this._patch(patch);
  }

  setMp(mp: number, mpMax?: number): void {
    const patch: Partial<PlayerState> = { mp: Math.max(0, mp) };
    if (mpMax !== undefined) patch.mpMax = mpMax;
    this._patch(patch);
  }

  /** Devuelve una copia plana lista para persistir en Supabase */
  snapshot(): PlayerState {
    return { ...this._state$.getValue() };
  }

  private _patch(partial: Partial<PlayerState>): void {
    this._state$.next({ ...this._state$.getValue(), ...partial });
  }
}
