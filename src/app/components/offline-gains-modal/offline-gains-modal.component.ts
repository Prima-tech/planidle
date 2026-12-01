import { Component, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { OfflineGains, OfflineGainsService, AfkItemGain, MAX_OFFLINE_HOURS, AFK_GAIN_FACTOR } from 'src/app/services/offline-gains.service';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { FarmService } from 'src/app/services/farm.service';
import { PRODUCTS } from 'src/app/services/farm-config';
import { ItemRarity } from 'src/app/services/inventory.service';
import { sheetPos, sheetBgSize } from 'src/app/utils/item-icon.util';
import { enemySpriteStyle } from 'src/app/utils/enemy-sprite.utils';

/** Lado del retrato de la chapa de bajas (px) y escala del sprite dentro (se recorta el borde vacío). */
const PORTRAIT_PX = 28;
const PORTRAIT_SPRITE_PX = 36;

const RARITY_RANK: Record<ItemRarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

// ── Línea de tiempo del revelado (ms) — diseño D2 + efectos D3 ──
const T_TIME     = 900;    // se llenan las casillas de tiempo
const T_COUNT_A  = 900;    // bajas / nodos / estrellas cuentan
const T_COUNT_B  = 1800;   // oro y EXP cuentan
const T_COUNT    = 900;    // duración de cada cuenta
const T_LEVEL    = 2800;   // salta el cartel de nivel
const T_STEP     = 140;    // entre casilla y casilla del botín
const T_TAIL     = 500;    // margen tras lo último en salir

/** Producto de la granja listo para recoger (huevos, leche). */
interface FarmGain { id: string; name: string; icon: string; qty: number; }

@Component({
  selector: 'app-offline-gains-modal',
  templateUrl: './offline-gains-modal.component.html',
  styleUrls: ['./offline-gains-modal.component.scss'],
  standalone: false,
})
export class OfflineGainsModalComponent implements OnInit, OnDestroy {
  @Input()  gains!: OfflineGains;
  @Output() collected = new EventEmitter<OfflineGains>();

  readonly maxHours = MAX_OFFLINE_HOURS;
  readonly afkRatePct = Math.round(AFK_GAIN_FACTOR * 100);

  /** Nivel antes/después de cobrar la EXP (solo combate). */
  fromLvl = 1;
  toLvl = 1;
  /** El mejor objeto (rareza ≥ poco común) va aparte, como trofeo; el resto en la rejilla. */
  best: AfkItemGain | null = null;
  otherDrops: AfkItemGain[] = [];
  farm: FarmGain[] = [];

  /** Tiempo (ms) de la animación de revelado; END = todo visible. */
  t = 0;
  END = 0;
  private dropsAt = 0;
  private bestAt = 0;
  private raf = 0;
  private t0 = 0;

  constructor(
    private offlineGainsService: OfflineGainsService,
    private playerState: PlayerStateService,
    private farmService: FarmService,
    private zone: NgZone,
  ) {}

  ngOnInit(): void {
    if (this.gains.kind === 'killing') {
      this.fromLvl = this.playerState.levelAfterExp(0);
      this.toLvl = this.playerState.levelAfterExp(this.gains.exp);
    }

    const drops = [...(this.gains.itemDrops ?? [])];
    let bestIdx = -1;
    drops.forEach((d, i) => {
      const r = RARITY_RANK[d.entry.rarity ?? 'common'] ?? 0;
      if (r >= 1 && (bestIdx < 0 || r > RARITY_RANK[drops[bestIdx].entry.rarity ?? 'common'])) bestIdx = i;
    });
    if (bestIdx >= 0) this.best = drops.splice(bestIdx, 1)[0];
    this.otherDrops = drops;

    this.farm = PRODUCTS
      .map(p => ({ id: p.id, name: p.name, icon: p.icon, qty: this.farmService.ready(p) }))
      .filter(f => f.qty > 0);

    // Orden de aparición: nivel → botín → granja → trofeo (el mejor, el último).
    this.dropsAt = this.levelsGained > 0 ? T_LEVEL + 400 : T_COUNT_B + T_COUNT;
    const cells = this.otherDrops.length + this.farm.length;
    this.bestAt = this.dropsAt + cells * T_STEP + (cells ? 250 : 0);
    this.END = this.best ? this.bestAt + T_TAIL + 300
             : this.hasRight ? this.dropsAt + cells * T_STEP + T_TAIL
             : (this.levelsGained > 0 ? T_LEVEL + T_TAIL : T_COUNT_B + T_COUNT);

    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { this.t = this.END; return; }
    this.t0 = performance.now();
    const tick = (now: number) => {
      this.zone.run(() => this.t = Math.min(this.END, now - this.t0));
      if (this.t < this.END) this.raf = requestAnimationFrame(tick);
    };
    this.zone.runOutsideAngular(() => this.raf = requestAnimationFrame(tick));
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.raf);
  }

  get levelsGained(): number { return Math.max(0, this.toLvl - this.fromLvl); }
  get hasRight(): boolean { return !!this.best || this.otherDrops.length > 0 || this.farm.length > 0; }
  get done(): boolean { return this.t >= this.END; }
  get isFull(): boolean { return this.gains.elapsedMs >= MAX_OFFLINE_HOURS * 3_600_000 - 60_000; }

  /** Tocar la ventana durante el revelado lo salta; ya terminado no hace nada. */
  skip(ev: Event): void {
    ev.stopPropagation();
    if (this.done) return;
    cancelAnimationFrame(this.raf);
    this.t = this.END;
  }

  private ease(x: number): number {
    const c = Math.max(0, Math.min(1, x));
    return 1 - Math.pow(1 - c, 3);
  }

  /** Valor que «cuenta» desde 0 hasta `value` empezando en `start`. */
  count(value: number, start: number): number {
    return Math.floor((value || 0) * this.ease((this.t - start) / T_COUNT));
  }
  countA(v: number): number { return this.count(v, T_COUNT_A); }
  countB(v: number): number { return this.count(v, T_COUNT_B); }

  get levelShown(): boolean { return this.t >= T_LEVEL; }
  dropShown(i: number): boolean { return this.t >= this.dropsAt + i * T_STEP; }
  farmShown(i: number): boolean { return this.dropShown(this.otherDrops.length + i); }
  get bestShown(): boolean { return this.t >= this.bestAt; }

  get elapsedText(): string {
    const ms = this.gains.elapsedMs * this.ease(this.t / T_TIME);
    return this.offlineGainsService.formatElapsed(ms);
  }

  /** Relleno (0..1) de cada casilla de tiempo (una por hora del tope), animado al abrir. */
  get pipFills(): number[] {
    const hours = Math.min(this.gains.elapsedMs / 3_600_000, MAX_OFFLINE_HOURS) * this.ease(this.t / T_TIME);
    const key = Math.round(hours * 1000);
    if (key !== this._pipsKey) {
      this._pipsKey = key;
      this._pips = Array.from({ length: MAX_OFFLINE_HOURS }, (_, i) => Math.max(0, Math.min(1, hours - i)));
    }
    return this._pips;
  }
  private _pipsKey = -1;
  private _pips: number[] = [];

  /** Clave i18n de la actividad que estaba haciendo el personaje (cabecera del modal). */
  get activityLabelKey(): string {
    if (this.gains.kind === 'exploring') return 'ACTIVITY.EXPLORING';
    if (this.gains.kind === 'gathering') {
      return this.gains.gatherSkill === 'woodcutting' ? 'ACTIVITY.CHOPPING' : 'ACTIVITY.MINING';
    }
    return 'ACTIVITY.KILLING';
  }

  rarityKey(r: ItemRarity | undefined): string { return 'BUILD.RARITY_' + (r ?? 'common').toUpperCase(); }

  /** Primer frame (mirando abajo) del idle del enemigo, centrado en la chapa. */
  portraitStyle(enemyType: string): Record<string, string> {
    const off = `${-(PORTRAIT_SPRITE_PX - PORTRAIT_PX) / 2}px`;
    return { ...enemySpriteStyle(enemyType, PORTRAIT_SPRITE_PX), 'background-position': '0 0', left: off, top: off };
  }

  // Iconos del botín: recorte de spritesheet (iconSheet) o PNG suelto.
  dropSheetPos(d: AfkItemGain) { return sheetPos(d.entry.iconFrame, d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }
  dropSheetBg(d: AfkItemGain)  { return sheetBgSize(d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }

  collect() {
    // Los productos de la granja que se ven en la ventana se recogen con el resto.
    if (this.farm.length) this.farmService.collect();
    this.collected.emit(this.gains);
  }
}
