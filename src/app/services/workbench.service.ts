import { Injectable, NgZone, inject, Injector } from '@angular/core';
import { BehaviorSubject, Subject, interval } from 'rxjs';
import { InventoryService, ItemRarity } from './inventory.service';
import { StorageService } from './storage.service';
import { WorldService } from './world.service';
import { AsgardService } from './asgard';
import { forgeExpToNext } from './forge.service';
import { UnlockService } from './unlock.service';
import { ITEM_CATALOG, hydrateItem } from '../physics/griddrops';

/** Receta de la mesa de trabajo: consume `cost` del inventario y da 1 `result`. */
export interface WorkbenchRecipe {
  id: string;
  /** Nombre (catálogo) del item que se fabrica. */
  result: string;
  cost: { name: string; qty: number }[];
  /** Flag que la desbloquea (UnlockService.hasFlag). Sin flag = disponible de serie. */
  unlockFlag?: string;
}

/** Flag que desbloquea la receta del pico de hierro (la dará una misión). */
export const RECIPE_IRON_PICKAXE_FLAG = 'recipe.iron_pickaxe';
/** Flag que desbloquea el arma y la pechera más básicas (misión noexp_armas). */
export const RECIPE_STARTER_GEAR_FLAG = 'recipe.starter_gear';

export const WORKBENCH_RECIPES: WorkbenchRecipe[] = [
  {
    id: 'iron_axe', result: 'Hacha de Hierro',
    cost: [{ name: 'Piedra', qty: 2 }, { name: 'Madera', qty: 2 }],
  },
  {
    id: 'iron_pickaxe', result: 'Pico de Hierro',
    cost: [{ name: 'Piedra', qty: 2 }, { name: 'Madera', qty: 2 }],
    unlockFlag: RECIPE_IRON_PICKAXE_FLAG,
  },
  {
    id: 'rusty_dagger', result: 'Daga Oxidada',
    cost: [{ name: 'Piedra', qty: 2 }, { name: 'Madera', qty: 2 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'ivory_armor', result: 'Coraza de Marfil',
    cost: [{ name: 'Piedra', qty: 2 }, { name: 'Madera', qty: 2 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  // Resto del equipo básico (el primero de cada tipo del catálogo), con el mismo
  // desbloqueo que la coraza.
  {
    id: 'leather_greaves', result: 'Grebas de Cuero',
    cost: [{ name: 'Piedra', qty: 10 }, { name: 'Madera', qty: 10 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'iron_helm', result: 'Yelmo de Hierro',
    cost: [{ name: 'Piedra', qty: 10 }, { name: 'Madera', qty: 10 }, { name: 'Mineral de Cobre', qty: 1 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'ivory_boots', result: 'Botas de Marfil',
    cost: [{ name: 'Piedra', qty: 10 }, { name: 'Madera', qty: 10 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  // Escalera de espadas del mundo 1 (progresión 2026-12-03): cada una se hace con barras
  // y materiales de los mapas ANTERIORES a donde se necesita, así que el arma nueva es la
  // recompensa de haber farmeado el tramo. Mismo desbloqueo que la daga.
  {
    id: 'golden_scimitar', result: 'Cimitarra Dorada',      // para 1-3 (nv 5)
    cost: [{ name: 'Barra de Cobre', qty: 5 }, { name: 'Cola de Rata', qty: 10 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'burning_blade', result: 'Hoja Ardiente',           // para 1-5 (nv 10)
    cost: [{ name: 'Barra de Bronce', qty: 8 }, { name: 'Dedo de Orco', qty: 15 }, { name: 'Oreja de Goobling', qty: 10 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'runic_sabre', result: 'Sable Rúnico',              // para 1-6 (nv 12)
    cost: [{ name: 'Barra de Hierro', qty: 10 }, { name: 'Piel de Gnoll', qty: 20 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'crimson_fang', result: 'Colmillo Carmesí',         // para 1-8 (nv 17)
    cost: [{ name: 'Barra Tier 4', qty: 12 }, { name: 'Cola de Lagarto', qty: 20 }, { name: 'Garra de Goobling', qty: 15 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
  {
    id: 'dragonslayer', result: 'Matadragones',             // fin del mundo 1 (nv 20)
    cost: [{ name: 'Barra Tier 6', qty: 15 }, { name: 'Piedra de Gólem', qty: 25 }],
    unlockFlag: RECIPE_STARTER_GEAR_FLAG,
  },
];

// ── Nivel y talentos de la mesa ─────────────────────────────────────────────────
// Como la fragua: la mesa gana EXP al fabricar (más cuanto más material lleva la
// receta), cada nivel da 1 punto y los puntos se gastan en un árbol de SOLO stats.

/** EXP por objeto fabricado: 2 por cada material de la receta. */
export function workbenchExpFor(r: WorkbenchRecipe): number {
  return 2 * r.cost.reduce((n, c) => n + c.qty, 0);
}

export type WorkbenchStat = 'speed' | 'materials' | 'double';

export interface WorkbenchTalentBranch { stat: WorkbenchStat; icon: string; perRank: number; ranks: number; }

export const WORKBENCH_TALENT_BRANCHES: WorkbenchTalentBranch[] = [
  { stat: 'speed',     icon: 'speedometer-outline', perRank: 10, ranks: 5 },  // +10% velocidad de fabricación
  { stat: 'materials', icon: 'leaf-outline',        perRank: 5,  ranks: 5 },  // +5% de no gastar materiales
  { stat: 'double',    icon: 'copy-outline',        perRank: 4,  ranks: 5 },  // +4% de sacar 2 objetos
];

export interface WorkbenchTalent { id: string; cost: number; requires: string[]; stat: WorkbenchStat; rank: number; value: number; icon: string; }

export const WORKBENCH_TALENTS: WorkbenchTalent[] = WORKBENCH_TALENT_BRANCHES.flatMap(b =>
  Array.from({ length: b.ranks }, (_, i) => ({
    id: `${b.stat}_${i + 1}`, cost: 1,
    requires: i === 0 ? [] : [`${b.stat}_${i}`],
    stat: b.stat, rank: i + 1, value: b.perRank, icon: b.icon,
  })));

/** Nivel/EXP/puntos/talentos de la mesa (lo pinta la ventana). */
export interface WorkbenchLevelInfo { level: number; exp: number; need: number; points: number; skills: string[]; }

/** Estado persistente de la mesa (local + cuenta: global_data.account.workbench). */
export interface WorkbenchSnapshot { level: number; exp: number; skills: string[]; }

const STORAGE_KEY = 'workbench_state_v1';

/** Segundos que tarda en fabricarse UNA unidad (como fundir una barra en la forja). */
export const WORKBENCH_SECONDS_PER_ITEM = 3;
/** Periodo del tick de fabricación (ms). */
const TICK_MS = 100;

/** Lote en curso: receta, segundos de la unidad actual y unidades que faltan. */
interface WorkbenchJob { recipeId: string; elapsedS: number; left: number; done: number; }

/** Lógica de la mesa de trabajo (recetas, coste y fabricación). La ventana es
 *  WorkbenchWindowComponent. Fabricar va por LOTES con tiempo, como la forja: cada
 *  unidad tarda WORKBENCH_SECONDS_PER_ITEM y cobra sus materiales AL TERMINAR (si
 *  se cierra la app a medias no se pierde nada; el lote no se guarda). */
@Injectable({ providedIn: 'root' })
export class WorkbenchService {
  protected inventory = inject(InventoryService);
  private unlocks = inject(UnlockService);
  protected zone = inject(NgZone);
  private storage = inject(StorageService);
  private world = inject(WorldService);
  // AsgardService se pide al usarlo (no en el constructor): Supabase → Workbench → Asgard → Supabase sería circular.
  private injector = inject(Injector);

  /** Dónde estaba el carrusel de recetas (scroll + receta elegida) al cerrar la mesa: al
   *  volver a abrirla sigue ahí. Solo en memoria y atado a personaje + mapa: se olvida al
   *  cambiar de personaje o de mapa, o al cerrar el juego. */
  private carousel: { key: string; scroll: number; selectedId: string | null } | null = null;
  private carouselKey(): string {
    return (this.injector.get(AsgardService).selectedPlayer?.id ?? '') + '|' + (this.world.currentMap$.value?.id ?? '');
  }
  saveCarousel(scroll: number, selectedId: string | null): void {
    this.carousel = { key: this.carouselKey(), scroll, selectedId };
  }
  savedCarousel(): { scroll: number; selectedId: string | null } | null {
    const c = this.carousel;
    return c && c.key === this.carouselKey() ? c : null;
  }

  /** Recetas de la estación (otra estación del mismo tipo las sustituye: ver SawmillService). */
  readonly recipes: WorkbenchRecipe[] = WORKBENCH_RECIPES;
  /** Clave local del nivel/talentos. Getter (no campo): la lee load() desde el constructor. */
  protected get storageKey(): string { return STORAGE_KEY; }

  // ── Nivel ──
  private level = 1;
  private exp = 0;
  private skills: string[] = [];
  private loadPromise: Promise<void>;
  readonly levelInfo$ = new BehaviorSubject<WorkbenchLevelInfo>({ level: 1, exp: 0, need: forgeExpToNext(1), points: 0, skills: [] });

  private job: WorkbenchJob | null = null;
  private lastTickMs = Date.now();
  /** Cambió algo que se ve (empezar/terminar unidad o lote). */
  readonly changes$ = new Subject<void>();
  /** Pestaña de la ventana. El footer: en Mejoras cierra el inventario y en Mesa lo reabre. */
  readonly tab$ = new Subject<'mesa' | 'mejoras'>();

  constructor() {
    this.zone.runOutsideAngular(() => interval(TICK_MS).subscribe(() => this.tick(TICK_MS / 1000)));
    this.loadPromise = this.load();
    // Cambiar de mapa (o de personaje, que recarga el mapa) olvida el carrusel.
    let lastMap = this.world.currentMap$.value?.id;
    this.world.currentMap$.subscribe(m => { if (m?.id !== lastMap) { lastMap = m?.id; this.carousel = null; } });
  }

  // ── Nivel y talentos ───────────────────────────────────────────────────────

  private pointsLeft(): number {
    const spent = this.skills.reduce((n, id) => n + (WORKBENCH_TALENTS.find(t => t.id === id)?.cost ?? 0), 0);
    return Math.max(0, (this.level - 1) - spent);
  }

  private emitLevel(): void {
    this.levelInfo$.next({ level: this.level, exp: this.exp, need: forgeExpToNext(this.level), points: this.pointsLeft(), skills: [...this.skills] });
  }

  protected gainExp(amount: number): void {
    this.exp += amount;
    let need = forgeExpToNext(this.level);
    while (this.exp >= need) { this.exp -= need; this.level++; need = forgeExpToNext(this.level); }
    this.emitLevel(); this.persist();
  }

  /** Total (%) de un stat: suma de sus talentos aprendidos. */
  stat(s: WorkbenchStat): number {
    let v = 0;
    for (const id of this.skills) { const t = WORKBENCH_TALENTS.find(x => x.id === id); if (t?.stat === s) v += t.value; }
    return v;
  }

  unlockTalent(id: string): void {
    const t = WORKBENCH_TALENTS.find(x => x.id === id);
    if (!t || this.skills.includes(id) || !t.requires.every(r => this.skills.includes(r)) || this.pointsLeft() < t.cost) return;
    this.skills.push(id);
    this.emitLevel(); this.persist(); this.changes$.next();
  }

  relockTalent(id: string): void {
    if (!this.skills.includes(id)) return;
    if (WORKBENCH_TALENTS.some(t => t.requires.includes(id) && this.skills.includes(t.id))) return;
    this.skills = this.skills.filter(x => x !== id);
    this.emitLevel(); this.persist(); this.changes$.next();
  }

  /** Segundos por objeto (talento «Velocidad de fabricación»). */
  get secondsPerItem(): number { return WORKBENCH_SECONDS_PER_ITEM / (1 + this.stat('speed') / 100); }

  // ── Persistencia (local + cuenta) ──

  private async load(): Promise<void> {
    try {
      const saved = (await this.storage.get(this.storageKey)) as WorkbenchSnapshot | null;
      if (saved) this.apply(saved);
    } catch (e) { console.warn('[workbench] no se pudo restaurar', e); }
    this.emitLevel();
  }

  protected apply(s: WorkbenchSnapshot): void {
    this.level = Math.max(1, Math.floor(s.level ?? 1));
    this.exp = Math.max(0, s.exp ?? 0);
    this.skills = Array.isArray(s.skills) ? s.skills.filter(id => WORKBENCH_TALENTS.some(t => t.id === id)) : [];
  }

  protected persist(): void { this.storage.set(this.storageKey, this.getSnapshot()); }

  getSnapshot(): WorkbenchSnapshot { return { level: this.level, exp: this.exp, skills: [...this.skills] }; }

  /** Lo de la nube manda (como los talentos globales). */
  async restore(s: WorkbenchSnapshot | null | undefined, otherAccount = false): Promise<void> {
    await this.loadPromise;
    // El dispositivo venía de OTRA cuenta y esta no tiene mesa guardada: empieza de cero.
    if (!s && otherAccount) { s = { level: 1, exp: 0, skills: [] }; this.job = null; }
    if (!s) return;
    this.apply(s);
    this.emitLevel(); this.persist();
  }

  // ── Lote ──────────────────────────────────────────────────────────────────

  /** Empieza a fabricar `count` unidades (o las que alcancen) de la receta. */
  start(r: WorkbenchRecipe, count = 1): void {
    if (this.job || !this.canCraft(r)) return;
    const n = Math.max(1, Math.min(count, this.craftableCount(r)));
    this.job = { recipeId: r.id, elapsedS: 0, left: n, done: 0 };
    this.lastTickMs = Date.now();
    this.changes$.next();
  }

  /** Para el lote (la unidad a medias no cobra nada). */
  cancel(): void {
    if (!this.job) return;
    this.job = null;
    this.changes$.next();
  }

  get running(): boolean { return !!this.job; }
  get runningRecipeId(): string | null { return this.job?.recipeId ?? null; }

  /** Cuántas unidades se pueden pagar ahora con lo que hay en el inventario. */
  craftableCount(r: WorkbenchRecipe): number {
    if (!this.isUnlocked(r)) return 0;
    return Math.min(...r.cost.map(c => Math.floor(this.have(c.name) / c.qty)));
  }

  /** Fracción (0..1) de la unidad en curso, interpolada con el reloj (para el rAF). */
  liveUnitFraction(): number {
    if (!this.job) return 0;
    const e = this.job.elapsedS + (Date.now() - this.lastTickMs) / 1000;
    return Math.max(0, Math.min(1, e / this.secondsPerItem));
  }

  /** Fracción (0..1) del lote entero. */
  liveTotalFraction(): number {
    if (!this.job) return 0;
    const total = this.job.done + this.job.left;
    return total > 0 ? Math.min(1, (this.job.done + this.liveUnitFraction()) / total) : 0;
  }

  /** Segundos que faltan de la unidad en curso (sin lote: lo que tardaría una). */
  get unitRemainingS(): number {
    const sec = this.secondsPerItem;
    return this.job ? Math.max(0, Math.ceil(sec - this.job.elapsedS)) : Math.ceil(sec);
  }

  /** Probabilidad de cada rareza al fabricar (de momento todo sale común). */
  rarityOdds(_r: WorkbenchRecipe | null): { rarity: ItemRarity; pct: number }[] {
    return [
      { rarity: 'common', pct: 100 }, { rarity: 'uncommon', pct: 0 }, { rarity: 'rare', pct: 0 },
      { rarity: 'epic', pct: 0 }, { rarity: 'legendary', pct: 0 },
    ];
  }

  private tick(dt: number): void {
    const j = this.job;
    if (!j) return;
    this.lastTickMs = Date.now();
    const beforeSec = this.unitRemainingS;
    j.elapsedS += dt;
    let changed = false;
    if (j.elapsedS >= this.secondsPerItem - 1e-6) {
      const r = this.recipes.find(x => x.id === j.recipeId);
      changed = true;
      this.zone.run(() => {
        // Cobra y entrega AL TERMINAR la unidad; si ya no alcanza, se para el lote.
        if (!r || !this.craft(r, true)) { this.job = null; return; }
        j.done++; j.left--; j.elapsedS = 0;
        if (j.left <= 0 || !this.canCraft(r)) this.job = null;
      });
    }
    if (changed || this.unitRemainingS !== beforeSec) this.zone.run(() => this.changes$.next());
  }

  isUnlocked(r: WorkbenchRecipe): boolean {
    return !r.unlockFlag || this.unlocks.hasFlag(r.unlockFlag);
  }

  /** Icono del catálogo (aunque el jugador no tenga ninguno). */
  iconFor(name: string): string {
    return ITEM_CATALOG.find(e => e.name === name)?.icon ?? '';
  }

  have(name: string): number { return this.inventory.countByName(name); }

  canCraft(r: WorkbenchRecipe): boolean {
    return this.isUnlocked(r) && r.cost.every(c => this.have(c.name) >= c.qty);
  }

  /** Cobra el coste y añade el resultado (al suelo si el inventario está lleno).
   *  `withTalents`: aplica «Ahorro de materiales» y «Doble objeto», y da EXP a la mesa. */
  craft(r: WorkbenchRecipe, withTalents = false): boolean {
    if (!this.canCraft(r)) return false;
    const entry = ITEM_CATALOG.find(e => e.name === r.result);
    if (!entry) return false;
    const save = withTalents && Math.random() * 100 < this.stat('materials');
    if (!save) for (const c of r.cost) this.inventory.consumeByName(c.name, c.qty);
    this.inventory.addOrDropToWorld(hydrateItem({ id: this.inventory.generateId(), name: entry.name }));
    if (withTalents && Math.random() * 100 < this.stat('double')) {
      this.inventory.addOrDropToWorld(hydrateItem({ id: this.inventory.generateId(), name: entry.name }));
    }
    if (withTalents) this.gainExp(workbenchExpFor(r));
    return true;
  }
}
