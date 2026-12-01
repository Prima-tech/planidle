import { Injectable, OnDestroy } from '@angular/core';
import { Observable, Subscription, distinctUntilChanged, map, timer } from 'rxjs';
import { WorldService } from './world.service';
import { KillService } from './kill.service';
import { PlayerStateService, expNeeded, MAX_LEVEL } from './player-state.service';
import { InventoryService } from './inventory.service';

/** Lo que llevas hecho en el mapa actual desde que entraste, medido de verdad. */
export interface MapSessionStats {
  mapId: string;
  /** Tiempo en el mapa (ms). */
  elapsedMs: number;
  kills: number;
  coins: number;
  exp: number;
  /** Ritmo ACTUAL por hora: lo de los últimos minutos (ventana móvil), no la media de
   *  toda la sesión, para que responda enseguida si paras o aceleras. */
  killsPerHour: number;
  coinsPerHour: number;
  expPerHour: number;
  /** ¿Hay datos suficientes para dar un ritmo fiable? (unos segundos de sesión) */
  ready: boolean;
  /** Mejor ritmo de muertes/h visto en esta sesión. */
  bestKillsPerHour: number;
  /** Muertes por tramo de tiempo, del más antiguo al más reciente (gráfica). */
  series: number[];
  /** Segundos por muerte al ritmo actual (0 = sin ritmo). */
  secsPerKill: number;
  /** Segundos que faltan para subir de nivel al ritmo actual de XP (null = sin ritmo o nivel máximo). */
  levelEtaSecs: number | null;
  /** Objetos recogidos en la sesión, de más a menos. */
  items: { name: string; qty: number; perHour: number }[];
}

/** Tramo de la ventana móvil. */
interface Bucket { kills: number; coins: number; exp: number; }

/**
 * Sesión en el mapa: cuenta en vivo las muertes, el oro, la XP y los objetos que consigues
 * desde que entras en un mapa y da el ritmo por hora REAL. El panel de info del mapa lo
 * enseña junto a la estimación AFK (que es un cálculo teórico, no lo que estás haciendo).
 *
 * Se reinicia al cambiar de mapa. El ritmo sale de una ventana móvil de WINDOW_MS
 * repartida en tramos de BUCKET_MS; al principio de la sesión se usa el tiempo que lleves.
 */
@Injectable({ providedIn: 'root' })
export class MapSessionService implements OnDestroy {
  static readonly BUCKET_MS = 10_000;
  static readonly WINDOW_BUCKETS = 30;                 // 5 minutos
  /** Antes de esto el ritmo baila demasiado para enseñarlo. */
  static readonly MIN_READY_MS = 15_000;

  private mapId = '';
  private startAt = Date.now();
  private kills = 0;
  private coins = 0;
  private exp = 0;
  private best = 0;
  private items = new Map<string, number>();
  /** Tramos de la ventana, el último es el actual. */
  private buckets: Bucket[] = [{ kills: 0, coins: 0, exp: 0 }];
  private bucketAt = Date.now();                       // inicio del tramo actual
  private sub = new Subscription();

  /** Estadísticas al día cada 2 s (solo corre mientras alguien lo mira). */
  readonly stats$: Observable<MapSessionStats> = timer(0, 2000).pipe(map(() => this.snapshot()));

  constructor(
    world: WorldService,
    kills: KillService,
    private playerState: PlayerStateService,
    inventory: InventoryService,
  ) {
    this.sub.add(world.currentMap$.pipe(map(m => m.id), distinctUntilChanged()).subscribe(id => this.reset(id)));
    this.sub.add(kills.killDetail$.subscribe(() => { this.roll(); this.kills++; this.cur().kills++; }));
    this.sub.add(playerState.combatCoins$.subscribe(n => { this.roll(); this.coins += n; this.cur().coins += n; }));
    this.sub.add(playerState.combatExp$.subscribe(n => { this.roll(); this.exp += n; this.cur().exp += n; }));
    this.sub.add(inventory.itemDropped$.subscribe(it => {
      this.items.set(it.name, (this.items.get(it.name) ?? 0) + (it.sum ?? 1));
    }));
  }

  ngOnDestroy(): void { this.sub.unsubscribe(); }

  /** Empieza de cero (cambio de mapa o botón de reiniciar del panel). */
  reset(mapId = this.mapId): void {
    this.mapId = mapId;
    this.startAt = this.bucketAt = Date.now();
    this.kills = this.coins = this.exp = this.best = 0;
    this.items.clear();
    this.buckets = [{ kills: 0, coins: 0, exp: 0 }];
  }

  private cur(): Bucket { return this.buckets[this.buckets.length - 1]; }

  /** Avanza la ventana hasta el momento actual (abre los tramos que hayan pasado). */
  private roll(now = Date.now()): void {
    const { BUCKET_MS, WINDOW_BUCKETS } = MapSessionService;
    let steps = Math.floor((now - this.bucketAt) / BUCKET_MS);
    if (steps <= 0) return;
    this.bucketAt += steps * BUCKET_MS;
    steps = Math.min(steps, WINDOW_BUCKETS);
    for (let i = 0; i < steps; i++) this.buckets.push({ kills: 0, coins: 0, exp: 0 });
    if (this.buckets.length > WINDOW_BUCKETS) this.buckets.splice(0, this.buckets.length - WINDOW_BUCKETS);
  }

  snapshot(): MapSessionStats {
    const now = Date.now();
    this.roll(now);
    const { BUCKET_MS, MIN_READY_MS } = MapSessionService;
    const elapsedMs = now - this.startAt;
    // Tiempo que cubre la ventana: tramos completos + lo que va del actual, sin pasar
    // de lo que dura la sesión.
    const windowMs = Math.max(1000, Math.min(elapsedMs, (this.buckets.length - 1) * BUCKET_MS + (now - this.bucketAt)));
    let k = 0, c = 0, e = 0;
    for (const b of this.buckets) { k += b.kills; c += b.coins; e += b.exp; }
    const ready = elapsedMs >= MIN_READY_MS;
    const perHour = (n: number) => ready ? Math.round(n * 3_600_000 / windowMs) : 0;
    const killsPerHour = perHour(k);
    if (killsPerHour > this.best) this.best = killsPerHour;
    const expPerHour = perHour(e);

    const st = this.playerState.snapshot();
    const missing = st.lvl >= MAX_LEVEL ? 0 : Math.max(0, expNeeded(st.lvl) - (st.exp || 0));
    const hours = Math.max(elapsedMs, 1000) / 3_600_000;

    return {
      mapId: this.mapId,
      elapsedMs,
      kills: this.kills,
      coins: this.coins,
      exp: this.exp,
      killsPerHour,
      coinsPerHour: perHour(c),
      expPerHour,
      ready,
      bestKillsPerHour: this.best,
      series: this.buckets.map(b => b.kills),
      secsPerKill: killsPerHour > 0 ? 3600 / killsPerHour : 0,
      levelEtaSecs: expPerHour > 0 && st.lvl < MAX_LEVEL ? Math.ceil(missing / expPerHour * 3600) : null,
      items: [...this.items.entries()]
        .map(([name, qty]) => ({ name, qty, perHour: qty / hours }))
        .sort((a, b) => b.qty - a.qty),
    };
  }
}
