import { Injectable, inject } from '@angular/core';
import { Subject, interval } from 'rxjs';
import { WorkbenchRecipe, WorkbenchService, WorkbenchSnapshot, workbenchExpFor } from './workbench.service';
import { PlayerStateService } from './player-state.service';
import { ITEM_CATALOG, BAR_RARITY_SUFFIX, hydrateItem } from '../physics/griddrops';
import { ItemRarity } from './inventory.service';

/** Nombre de la madera / tabla de un tier (1 = sin sufijo, como en el catálogo). */
const woodName = (t: number) => (t === 1 ? 'Madera' : `Madera Tier ${t}`);
export const plankName = (t: number) => (t === 1 ? 'Tabla' : `Tabla Tier ${t}`);

/** Madera que pide cada tabla. */
export const SAWMILL_WOOD_PER_PLANK = 2;

/** Recetas de la mesa de leñador: una por tier, sierra la madera de ese tier en tablas. */
export const SAWMILL_RECIPES: WorkbenchRecipe[] = [1, 2, 3, 4, 5, 6, 7, 8].map(t => ({
  id: `plank_t${t}`,
  result: plankName(t),
  cost: [{ name: woodName(t), qty: SAWMILL_WOOD_PER_PLANK }],
}));
const tierOf = (r: WorkbenchRecipe) => Number(r.id.replace('plank_t', '')) || 1;

// ── Golpes (botón mantenido) ────────────────────────────────────────────────────
/** Golpes que cuesta una tabla. */
export const SAWMILL_STRIKES_PER_PLANK = 6;
/** Golpes por segundo al empezar a apretar; con el ritmo a tope son ×5 (10 por segundo). */
const BASE_STRIKES_PER_S = 2;
const HEAT_BOOST = 4;
/** Segundos apretando hasta el ritmo máximo, y lo que tarda en enfriarse al soltar. */
const HEAT_RAMP_S = 4;
const HEAT_COOL_S = 0.8;
const TICK_S = 0.05;

// ── Racha ───────────────────────────────────────────────────────────────────────
/** La racha va de 0 a 20 pasos; cada paso es +10 % al multiplicador (20 pasos → ×3). */
export const SAWMILL_STREAK_STEP = 0.1;
export const SAWMILL_STREAK_MAX = 20;
/** Sube DESPACIO: cada tabla suma una fracción de paso (100 tablas seguidas para el tope). */
const STREAK_PER_PLANK = 0.2;
/** En cuanto se deja de serrar va BAJANDO de continuo (pasos por segundo; nunca de golpe). */
const STREAK_DECAY_PER_S = 0.25;

// ── Tronco sorpresa ─────────────────────────────────────────────────────────────
/** Probabilidad base (%) de que un tronco traiga sorpresa; la racha la multiplica. */
export const SAWMILL_SURPRISE_BASE = 5;

// 'rare' / 'bundle' / 'gold' / 'mark' = tronco sorpresa. El resto son avisos de la racha:
// 'quality' = salió una tabla épica o legendaria; 'milestone' = la racha pasó ×1,5 · ×2 ·
// ×2,5 · ×3; 'record' = se superó la mejor racha.
export type SawmillSurpriseKind = 'rare' | 'bundle' | 'gold' | 'mark' | 'quality' | 'milestone' | 'record';
/** Lo que salió del último tronco sorpresa (la ventana lo anuncia). */
export interface SawmillSurprise { kind: SawmillSurpriseKind; amount: number; item?: string; }

/** Reparto de sorpresas (pesos sobre 100). */
const SURPRISES: { kind: SawmillSurpriseKind; weight: number }[] = [
  { kind: 'rare',   weight: 35 },   // tronco raro: una tabla AZUL o mejor, seguro
  { kind: 'bundle', weight: 30 },   // 3 tablas más (comunes)
  { kind: 'gold',   weight: 30 },   // una moneda antigua: oro según el tier
  { kind: 'mark',   weight: 5 },    // una Marca del condenado
];

// ── Calidad de las tablas ───────────────────────────────────────────────────────
// La madera de un tier da SOLO tablas de ese tier; lo que mejora es su CALIDAD (rareza).
// Sin racha casi todo sale común; la racha va subiendo poco a poco el verde y, según
// crece, abre el azul, el morado y el naranja.
const RARITIES: ItemRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
/** % de cada calidad para una racha `f` (0..1). La común es el resto. */
function qualityPcts(f: number): Record<ItemRarity, number> {
  const ramp = (from: number, top: number) => Math.max(0, (f - from) / (1 - from)) * top;
  const uncommon = 4 + 36 * f;            // 4 % → 40 %
  const rare = ramp(0.2, 16);             // desde ×1,4 → 16 %
  const epic = ramp(0.5, 6);              // desde ×2   → 6 %
  const legendary = ramp(0.8, 2);         // desde ×2,6 → 2 %
  return { common: 100 - uncommon - rare - epic - legendary, uncommon, rare, epic, legendary };
}
/** Nombre de la tabla de un tier con esa calidad (la común = la tabla base). */
export function plankVariantName(tier: number, rarity: ItemRarity): string {
  const suffix = BAR_RARITY_SUFFIX[rarity];
  return suffix ? `${plankName(tier)} ${suffix}` : plankName(tier);
}
/** Hitos de la racha que se celebran (multiplicador). */
const MILESTONES = [1.5, 2, 2.5, 3];

/** Estado de la racha para la ventana. */
export interface SawmillStreakInfo {
  streak: number; mult: number; pct: number; chance: number;
  /** Valores tal como se pintan (1 decimal): los usa el efecto de «número que sube». */
  multShown: number; chanceShown: number;
  /** Mejor racha conseguida (multiplicador, 1 decimal). */
  bestShown: number;
}
/** Lo que hay en la bandeja de la mesa, por recoger. */
export interface SawmillOutput { name: string; qty: number; icon: string; rarity: ItemRarity; }
/** Estado guardado: el de la mesa de trabajo + la bandeja. */
interface SawmillSnapshot extends WorkbenchSnapshot { output?: Record<string, number>; best?: number; }

/**
 * Mesa de leñador. Hereda el nivel y los talentos de la mesa de trabajo (WorkbenchService),
 * pero NO fabrica por lotes: se sierra A GOLPES manteniendo apretado el botón.
 *  - GOLPES: mientras aprietas, la mesa golpea sola y el RITMO se acelera (×1 → ×5 en
 *    `HEAT_RAMP_S` s); al soltar se enfría enseguida. Cada tabla son
 *    `SAWMILL_STRIKES_PER_PLANK` golpes y la madera se cobra al terminarla.
 *  - BANDEJA: lo que sale (tablas y premios que sean objetos) se queda EN LA MESA hasta
 *    recogerlo (`collectOutput`). Se guarda con la mesa (local + cuenta).
 *  - RACHA: sube DESPACIO con cada tabla (hasta ×3 tras 100 seguidas) y multiplica la EXP
 *    de la mesa y la probabilidad de sorpresa. Al dejar de serrar va bajando. Solo en memoria.
 *  - CALIDAD: la madera de un tier da solo tablas de ese tier, pero de calidades (común,
 *    superior, refinada, épica, legendaria); la racha sube poco a poco los % (`rarityOdds`).
 *  - TRONCO SORPRESA: cada tronco puede traer un premio (tabla azul o mejor asegurada,
 *    tablas de más, oro o una Marca del condenado).
 *  - Avisos de la racha por `surprise$`: hitos (×1,5 · ×2 · ×2,5 · ×3), récord y tablas épicas+.
 * La ventana es SawmillWindowComponent.
 */
@Injectable({ providedIn: 'root' })
export class SawmillService extends WorkbenchService {
  private playerState = inject(PlayerStateService);

  override readonly recipes: WorkbenchRecipe[] = SAWMILL_RECIPES;
  protected override get storageKey(): string { return 'sawmill_state_v1'; }

  // Golpes
  private holdId: string | null = null;
  private heatV = 0;          // ritmo 0..1
  private strikeAcc = 0;      // fracción del próximo golpe
  private strikes = 0;        // golpes dados a la tabla en curso
  /** Cada golpe (la ventana sacude el objeto). `true` = con ese golpe salió una tabla. */
  readonly strike$ = new Subject<boolean>();

  // Racha
  private streak = 0;        // pasos, con decimales
  private decayEmitS = 0;
  private best = 0;          // mejor racha (pasos); se guarda con la mesa
  private recordSaid = false;
  private bestAtHold = 0;    // récord que había al apretar (el que hay que batir)
  private milestoneIdx = 0;
  /** Calidades de la próxima tabla. MISMA lista siempre (solo cambian sus %): la ventana
   *  la pinta en la columna de rarezas y la ve moverse con la racha. */
  private readonly odds: { rarity: ItemRarity; pct: number }[] = RARITIES.map(rarity => ({ rarity, pct: rarity === 'common' ? 96 : rarity === 'uncommon' ? 4 : 0 }));
  /** Salta con cada tronco sorpresa (la ventana lo anuncia unos segundos). */
  readonly surprise$ = new Subject<SawmillSurprise>();

  // Bandeja
  private output: Record<string, number> = {};
  /** Lista estable para pintar (solo cambia cuando cambia la bandeja). */
  outputView: SawmillOutput[] = [];

  constructor() {
    super();
    this.zone.runOutsideAngular(() => interval(TICK_S * 1000).subscribe(() => this.sawTick(TICK_S)));
  }

  // ── Golpes ────────────────────────────────────────────────────────────────────

  /** Empieza a golpear esta receta (botón apretado). */
  hold(r: WorkbenchRecipe): void {
    if (!this.canCraft(r)) return;
    this.recordSaid = false;
    this.bestAtHold = this.best;
    if (this.holdId !== r.id) this.strikes = 0;   // otro tronco: se empieza de cero
    this.holdId = r.id;
    this.changes$.next();
  }

  /** Suelta el botón: deja de golpear (lo golpeado de la tabla en curso se conserva). */
  release(): void {
    if (!this.holdId) return;
    this.holdId = null;
    this.changes$.next();
  }

  /** Ritmo actual 0..1 (el acelerador del botón). */
  get heat(): number { return this.heatV; }
  private get strikesPerS(): number {
    return BASE_STRIKES_PER_S * (1 + HEAT_BOOST * this.heatV) * (1 + this.stat('speed') / 100);
  }

  private sawTick(dt: number): void {
    const r = this.holdId ? this.recipes.find(x => x.id === this.holdId) : null;
    if (!r) {
      if (this.heatV > 0) this.heatV = Math.max(0, this.heatV - dt / HEAT_COOL_S);
      // Sin serrar, la racha baja de continuo (la ventana se refresca 4 veces por segundo).
      if (this.streak > 0) {
        this.streak = Math.max(0, this.streak - dt * STREAK_DECAY_PER_S);
        this.afterStreakChange(false);
        if ((this.decayEmitS += dt) >= 0.25 || this.streak === 0) {
          this.decayEmitS = 0;
          this.zone.run(() => this.changes$.next());
        }
      }
      return;
    }
    this.heatV = Math.min(1, this.heatV + dt / HEAT_RAMP_S);
    this.strikeAcc += dt * this.strikesPerS;
    while (this.strikeAcc >= 1 && this.holdId) {
      this.strikeAcc -= 1;
      this.zone.run(() => {
        // Sin madera para otra tabla: se para sola.
        if (!this.canCraft(r)) { this.holdId = null; this.changes$.next(); return; }
        let plank = false;
        if (++this.strikes >= SAWMILL_STRIKES_PER_PLANK) { this.strikes = 0; this.finishPlank(r); plank = true; }
        this.strike$.next(plank);
        this.changes$.next();
      });
    }
  }

  // La ventana (compartida con la mesa de trabajo) pregunta por el «lote»: aquí es el golpeo.
  override get running(): boolean { return !!this.holdId; }
  override get runningRecipeId(): string | null { return this.holdId; }
  override liveUnitFraction(): number {
    return Math.max(0, Math.min(1, (this.strikes + (this.holdId ? this.strikeAcc : 0)) / SAWMILL_STRIKES_PER_PLANK));
  }
  override get unitRemainingS(): number {
    return Math.ceil((SAWMILL_STRIKES_PER_PLANK - this.strikes) / this.strikesPerS);
  }

  /** Tabla terminada: cobra la madera, deja la tabla en la bandeja, EXP, racha y sorpresa. */
  private finishPlank(r: WorkbenchRecipe): void {
    const mult = this.streakMult;
    const chance = this.surpriseChance;
    if (!(Math.random() * 100 < this.stat('materials'))) {            // talento «Ahorro de materiales»
      for (const c of r.cost) this.inventory.consumeByName(c.name, c.qty);
    }
    const tier = tierOf(r);
    const rarity = this.rollQuality();
    const item = plankVariantName(tier, rarity);
    this.addOutput(item, Math.random() * 100 < this.stat('double') ? 2 : 1);   // talento «Doble objeto»
    if (rarity === 'epic' || rarity === 'legendary') this.surprise$.next({ kind: 'quality', amount: 1, item });
    this.gainExp(Math.floor(workbenchExpFor(r) * mult));
    if (Math.random() * 100 < chance) this.rollSurprise(tier);
    this.streak = Math.min(SAWMILL_STREAK_MAX, this.streak + STREAK_PER_PLANK);
    this.afterStreakChange(true);
  }

  // ── Racha ─────────────────────────────────────────────────────────────────────

  /** Multiplicador de la racha (×1 … ×3). */
  get streakMult(): number { return 1 + this.streak * SAWMILL_STREAK_STEP; }
  /** Probabilidad (%) de sorpresa del próximo tronco. */
  get surpriseChance(): number { return SAWMILL_SURPRISE_BASE * this.streakMult; }
  get streakInfo(): SawmillStreakInfo {
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      streak: this.streak, mult: this.streakMult, pct: (this.streak / SAWMILL_STREAK_MAX) * 100, chance: this.surpriseChance,
      multShown: r1(this.streakMult), chanceShown: r1(this.surpriseChance),
      bestShown: r1(1 + this.best * SAWMILL_STREAK_STEP),
    };
  }

  /** La racha cambió: recalcula las calidades y, si sube, celebra hitos y récord. */
  private afterStreakChange(rose: boolean): void {
    const p = qualityPcts(this.streak / SAWMILL_STREAK_MAX);
    let rest = 100;
    for (const o of this.odds) {
      if (o.rarity === 'common') continue;
      o.pct = Math.round(p[o.rarity] * 10) / 10;
      rest -= o.pct;
    }
    this.odds[0].pct = Math.round(rest * 10) / 10;

    const mult = this.streakMult;
    const idx = MILESTONES.filter(m => mult >= m - 1e-9).length;
    if (rose && idx > this.milestoneIdx) this.surprise$.next({ kind: 'milestone', amount: MILESTONES[idx - 1] });
    this.milestoneIdx = idx;
    if (rose && this.streak > this.best + 1e-9) {
      this.best = this.streak;
      // Se anuncia una vez por apretón (y nunca la primera vez que se usa la mesa).
      // …y solo si el récord batido ya era de ×1,5 o más: los primeros pasos no se celebran.
      if (this.bestAtHold >= 5 && this.streak > this.bestAtHold + 1e-9 && !this.recordSaid) { this.recordSaid = true; this.surprise$.next({ kind: 'record', amount: Math.round(mult * 10) / 10 }); }
    }
  }

  /** Calidades de la próxima tabla (columna de rarezas de la ventana). */
  override rarityOdds(_r: WorkbenchRecipe | null): { rarity: ItemRarity; pct: number }[] { return this.odds; }

  private rollQuality(): ItemRarity {
    let x = Math.random() * 100;
    for (const o of this.odds) { if ((x -= o.pct) < 0) return o.rarity; }
    return 'common';
  }

  // ── Bandeja ───────────────────────────────────────────────────────────────────

  private addOutput(name: string, qty: number): void {
    if (!ITEM_CATALOG.some(e => e.name === name)) return;
    this.output[name] = (this.output[name] ?? 0) + qty;
    this.refreshOutput();
    this.persist();
  }

  private refreshOutput(): void {
    this.outputView = Object.entries(this.output)
      .filter(([, q]) => q > 0)
      .map(([name, qty]) => ({ name, qty, icon: this.iconFor(name), rarity: (ITEM_CATALOG.find(e => e.name === name)?.rarity ?? 'common') as ItemRarity }));
  }

  get hasOutput(): boolean { return this.outputView.length > 0; }

  /** Recoge TODO lo de la bandeja a la mochila (lo que no quepa cae al suelo). */
  collectOutput(): void {
    if (!this.hasOutput) return;
    for (const { name, qty } of this.outputView) {
      for (let i = 0; i < qty; i++) this.inventory.addOrDropToWorld(hydrateItem({ id: this.inventory.generateId(), name }));
    }
    this.output = {};
    this.refreshOutput();
    this.persist();
    this.changes$.next();
  }

  override getSnapshot(): SawmillSnapshot { return { ...super.getSnapshot(), output: { ...this.output }, best: this.best }; }

  protected override apply(s: SawmillSnapshot): void {
    super.apply(s);
    this.output = {};
    for (const [name, qty] of Object.entries(s?.output ?? {})) {
      const n = Math.floor(Number(qty) || 0);
      if (n > 0 && ITEM_CATALOG.some(e => e.name === name)) this.output[name] = n;
    }
    this.refreshOutput();
    this.best = Math.max(0, Math.min(SAWMILL_STREAK_MAX, Number(s?.best) || 0));
  }

  // ── Tronco sorpresa ───────────────────────────────────────────────────────────

  private rollSurprise(tier: number): void {
    let roll = Math.random() * SURPRISES.reduce((n, s) => n + s.weight, 0);
    let kind = SURPRISES[0].kind;
    for (const s of SURPRISES) { if (roll < s.weight) { kind = s.kind; break; } roll -= s.weight; }
    let out: SawmillSurprise;
    if (kind === 'rare') {
      // Tronco raro: azul casi siempre; a veces morado y, muy de vez en cuando, naranja.
      const x = Math.random() * 100;
      const item = plankVariantName(tier, x < 80 ? 'rare' : x < 97 ? 'epic' : 'legendary');
      this.addOutput(item, 1);
      out = { kind, amount: 1, item };
    } else if (kind === 'bundle') {
      const item = plankName(tier);
      this.addOutput(item, 3);
      out = { kind, amount: 3, item };
    } else if (kind === 'gold') {
      const amount = 25 * tier;
      this.playerState.collectCoins(amount);
      out = { kind, amount };
    } else {
      this.playerState.collectSpecialCoins(1);
      out = { kind, amount: 1 };
    }
    this.surprise$.next(out);
  }
}
