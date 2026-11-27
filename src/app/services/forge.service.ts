import { Injectable, Injector, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Subject, interval } from 'rxjs';
import { StorageService } from './storage.service';
import { InventoryItem, InventoryService, ItemRarity } from './inventory.service';
import { ITEM_CATALOG, LootEntry, BAR_RARITY_SUFFIX, hydrateItem } from '../physics/griddrops';
import { GlobalTalentsService } from './global-talents.service';

/**
 * Forjas (estación de oficio `forge`/`smelter`). MULTI-INSTANCIA: puede haber
 * varias forjas independientes, cada una con su propio estado (material, combustible,
 * salida, trabajo en curso, contador de lote… y a futuro mejoras). Todas simulan en
 * segundo plano aunque no se vean; la UI muestra la ACTIVA (`activeId`).
 *
 * Cada forja: la barra a producir se DEDUCE del mineral puesto (FORGE_BARS). Con
 * mineral válido + madera + sitio en salida, se puede dar al play; cada barra tarda
 * SECONDS_PER_BAR, gasta 1 mineral + 1 madera y deja 1 barra en la salida.
 *
 * Persistencia local (StorageService) de TODAS las forjas; al cargar hace catch-up
 * por el tiempo transcurrido, así que trabajan también con la app cerrada. Son
 * globales entre personajes (el servicio no está ligado a ningún pj).
 *
 * En modo conectado se sincronizan a la nube (columna `global_data.forges`) y el
 * tiempo offline lo calcula el SERVIDOR (RPC `claim_forge_offline`), así que no se
 * puede trampear adelantando el reloj del móvil. Ver `supabase/forge_offline.sql`.
 */

export type ForgeGrid = 'mat' | 'fuel' | 'out';

/** Barra de metal. `box` = recorte antiguo en Icons.png (ya no lo usa la ventana de la
 *  fragua, que pinta el icono del catálogo).
 *  `mineral` = item que necesita para fundirse (lo que decide qué barra sale). */
export interface ForgeBar { tier: number; name: string; mineral: string; box: { x: number; y: number; w: number; h: number }; }

/** Barras de metal por tier (icono = recorte de Icons.png, mismo que el panel Mining). */
export const FORGE_BARS: ForgeBar[] = [
  { tier: 1,  name: 'Barra de Cobre',  mineral: 'Mineral de Cobre',  box: { x: 112, y: 64,  w: 32, h: 32 } }, // icono del antiguo tier 3
  { tier: 2,  name: 'Barra de Bronce', mineral: 'Mineral de Bronce', box: { x: 112, y: 0,   w: 32, h: 32 } },
  { tier: 3,  name: 'Barra de Hierro', mineral: 'Mineral de Hierro', box: { x: 112, y: 32,  w: 32, h: 32 } }, // icono del antiguo tier 1
  { tier: 4,  name: 'Barra Tier 4',  mineral: 'Mineral Tier 4',  box: { x: 112, y: 160, w: 32, h: 32 } },
  { tier: 5,  name: 'Barra Tier 5',  mineral: 'Mineral Tier 5',  box: { x: 112, y: 128, w: 32, h: 32 } },
  { tier: 6,  name: 'Barra Tier 6',  mineral: 'Mineral Tier 6',  box: { x: 112, y: 224, w: 32, h: 32 } },
  { tier: 7,  name: 'Barra Tier 7',  mineral: 'Mineral Tier 7',  box: { x: 112, y: 192, w: 32, h: 32 } },
  { tier: 8,  name: 'Barra Tier 8',  mineral: 'Mineral Tier 8',  box: { x: 112, y: 96,  w: 32, h: 32 } },
  { tier: 9,  name: 'Barra Tier 9',  mineral: 'Mineral Tier 9',  box: { x: 112, y: 256, w: 32, h: 32 } },
  { tier: 10, name: 'Barra Tier 10', mineral: 'Mineral Tier 10', box: { x: 112, y: 288, w: 32, h: 32 } },
];

/** Segundos para producir una barra. */
const SECONDS_PER_BAR = 5;
/** Periodo del tick de simulación (ms). Fino para que el ciclo complete al instante. */
const TICK_MS = 100;

/** Combustible admitido: de momento solo madera (cualquier tier: 'Madera', 'Madera Tier 2'…). */
function isFuelItem(item: InventoryItem | null): boolean {
  return !!item && item.name.startsWith('Madera');
}

/** Mineral admitido en la celda de material: el que pide alguna barra de FORGE_BARS. */
function isMineralItem(item: InventoryItem | null): boolean {
  return !!item && FORGE_BARS.some(b => b.mineral === item.name);
}

/** Casillas por rejilla. La ventana enseña 1 de mineral, 1 de fuel y las 10 de salida
 *  (bandeja con scroll): cada rareza/objeto distinto que salga ocupa su propia casilla. */
export const FORGE_SLOTS = 10;

/** Probabilidad (%) de cada rareza al fundir una barra (suman 100). Por defecto: mitad
 *  común, mitad poco común (verde, `Barra X superior`). Aquí se aplicarían suerte o
 *  mejoras. La ventana de la fragua pinta esta tabla en su barra de probabilidades. */
/** Reparto base (suma 100) y cómo se reparte el bono de Calidad: el bono sale de la
 *  común y va a las demás según su peso (verde 60%, azul 28%, morada 10%, naranja 2%). */
const BAR_ODDS_BASE: { rarity: ItemRarity; pct: number; bonusShare: number }[] = [
  { rarity: 'common',    pct: 50, bonusShare: 0    },
  { rarity: 'uncommon',  pct: 30, bonusShare: 0.60 },
  { rarity: 'rare',      pct: 14, bonusShare: 0.28 },
  { rarity: 'epic',      pct: 5,  bonusShare: 0.10 },
  { rarity: 'legendary', pct: 1,  bonusShare: 0.02 },
];

export function forgeRarityOdds(_bar: ForgeBar | null, rarityBonus = 0): { rarity: ItemRarity; pct: number }[] {
  const bonus = Math.max(0, Math.min(BAR_ODDS_BASE[0].pct, rarityBonus));
  const out = BAR_ODDS_BASE.map(o => ({ rarity: o.rarity, pct: o.pct + bonus * o.bonusShare }));
  out[0].pct = BAR_ODDS_BASE[0].pct - bonus;
  // Redondeo a 1 decimal manteniendo la suma en 100 (el resto va a la común).
  for (const o of out) o.pct = Math.round(o.pct * 10) / 10;
  out[0].pct = Math.round((100 - out.slice(1).reduce((n, o) => n + o.pct, 0)) * 10) / 10;
  return out;
}

// ── Nivel de forja ───────────────────────────────────────────────────────────────
// Con el talento global «Mejoras de forjas» activo, CADA forja sube de nivel fundiendo
// barras: gana EXP por barra (más cuanto mayor el tier) y cada nivel da 1 punto para
// desbloquear habilidades de esa forja (FORGE_SKILLS).

/** EXP que da fundir una barra de ese tier. */
export function forgeExpPerBar(tier: number): number { return 10 * tier; }

/** EXP necesaria para pasar de `level` a `level + 1` (nivel 1 → 50, ×1.3 por nivel). */
export function forgeExpToNext(level: number): number { return Math.round(50 * Math.pow(1.3, level - 1)); }

/** Stats que mejoran los talentos de forja (solo stats, no habilidades). */
export type ForgeStat = 'speed' | 'rarity' | 'double' | 'fuel';

/** Rama de talentos de forja: una columna del árbol, `ranks` nodos en cadena, cada uno
 *  suma `perRank` (%) a su stat. Textos en i18n `BUILD.FORGE_STAT.<STAT>` / `_EFFECT`. */
export interface ForgeTalentBranch { stat: ForgeStat; icon: string; perRank: number; ranks: number; }

export const FORGE_TALENT_BRANCHES: ForgeTalentBranch[] = [
  { stat: 'speed',  icon: 'speedometer-outline', perRank: 10, ranks: 5 },  // +10% velocidad de forja
  { stat: 'rarity', icon: 'diamond-outline',     perRank: 5,  ranks: 5 },  // +5% barra superior (50 → 75%)
  { stat: 'double', icon: 'copy-outline',        perRank: 4,  ranks: 5 },  // +4% de sacar 2 barras
  { stat: 'fuel',   icon: 'leaf-outline',        perRank: 6,  ranks: 5 },  // +6% de no gastar madera
];

/** Talento de forja (un nodo del árbol): se desbloquea gastando `cost` puntos. */
export interface ForgeSkill { id: string; cost: number; requires?: string[]; stat: ForgeStat; rank: number; value: number; icon: string; }

/** Catálogo de talentos de forja: `<stat>_<rank>`, cada rango pide el anterior. */
export const FORGE_SKILLS: ForgeSkill[] = FORGE_TALENT_BRANCHES.flatMap(b =>
  Array.from({ length: b.ranks }, (_, i) => ({
    id: `${b.stat}_${i + 1}`,
    cost: 1,
    requires: i === 0 ? [] : [`${b.stat}_${i}`],
    stat: b.stat,
    rank: i + 1,
    value: b.perRank,
    icon: b.icon,
  })));

/** Lo que pinta la ventana: nivel, EXP en el nivel actual y puntos libres. */
export interface ForgeLevelInfo { level: number; exp: number; need: number; points: number; skills: string[]; }

/** Nombre del item que sale de `bar` con esa rareza (la común = la barra base). */
export function barVariantName(bar: ForgeBar, rarity: ItemRarity): string {
  const suffix = BAR_RARITY_SUFFIX[rarity];
  return suffix ? `${bar.name} ${suffix}` : bar.name;
}

/** Tira la rareza de una barra según forgeRarityOdds. */
function rollBarRarity(bar: ForgeBar, rarityBonus = 0): ItemRarity {
  const odds = forgeRarityOdds(bar, rarityBonus);
  let x = Math.random() * 100;
  for (const o of odds) { if ((x -= o.pct) < 0) return o.rarity; }
  return odds[0].rarity;
}
const STORAGE_KEY = 'forge_state_v2';   // v2 = multi-instancia (el v1 era una sola forja)
const MAX_CATCHUP_S = 8 * 3600;         // tope de avance offline al cargar (8 h)

interface Job { elapsedS: number; barTier: number; }

/** Una forja: todo su estado. `lastTickMs` es de runtime (interpolación), no se persiste. */
export interface ForgeInstance {
  id: string;
  name: string;
  /** ID del edificio de forja (PlacedBuilding.id) al que pertenece. Cada forja
   *  construida tiene la suya: material, salida, nivel y talentos independientes. */
  buildingId?: string;
  mat:  (InventoryItem | null)[];
  fuel: (InventoryItem | null)[];
  out:  (InventoryItem | null)[];
  job: Job | null;
  running: boolean;
  producedCount: number;
  /** Nivel de la forja (desde 1) y EXP acumulada dentro de ese nivel. */
  level: number;
  exp: number;
  /** Habilidades de forja desbloqueadas (ids de FORGE_SKILLS). */
  skills: string[];
  lastTickMs: number;
}

/** Resumen ligero de una forja para la lista/selector de la UI. */
export interface ForgeSummary { id: string; name: string; running: boolean; }

@Injectable({ providedIn: 'root' })
export class ForgeService {

  // ── Estado multi-instancia ───────────────────────────────────────────────────
  private forges: ForgeInstance[] = [];
  private activeId = '';

  /** Lista de forjas (para el selector) y cuál está activa. */
  readonly forges$ = new BehaviorSubject<ForgeSummary[]>([]);
  readonly activeId$ = new BehaviorSubject<string>('');

  // ── Observables de la forja ACTIVA (la API que consume la plantilla) ──────────
  readonly currentBar$ = new BehaviorSubject<ForgeBar | null>(null);
  readonly ready$ = new BehaviorSubject<boolean>(false);
  readonly running$ = new BehaviorSubject<boolean>(false);
  readonly progress$ = new BehaviorSubject<number>(0);
  readonly remaining$ = new BehaviorSubject<number>(SECONDS_PER_BAR);
  readonly totalProgress$ = new BehaviorSubject<number>(0);
  readonly totalRemaining$ = new BehaviorSubject<number>(0);
  readonly producible$ = new BehaviorSubject<number>(0);
  readonly producing$ = new BehaviorSubject<{ item: InventoryItem; progress: number } | null>(null);
  readonly changes$ = new Subject<void>();
  /** Cada barra fundida (nombre BASE, sin rareza: 'Barra de Bronce'). Lo escucha
   *  QuestService (misiones 'forgeBar'). */
  readonly produced$ = new Subject<string>();
  readonly withdraw$ = new Subject<{ grid: ForgeGrid; index: number; item: InventoryItem }>();
  /** true si ALGUNA forja está produciendo ahora (en marcha + con trabajo). Lo usa la
   *  escena para encender el fuego del edificio mientras produce. */
  readonly anyProducing$ = new BehaviorSubject<boolean>(false);
  /** IDs de edificio de las forjas que están produciendo (fuego de cada edificio). */
  readonly producingBuildings$ = new BehaviorSubject<string[]>([]);
  /** Nivel/EXP/puntos de la forja ACTIVA. */
  readonly levelInfo$ = new BehaviorSubject<ForgeLevelInfo>({ level: 1, exp: 0, need: forgeExpToNext(1), points: 0, skills: [] });
  /** Una forja ha subido de nivel (id + nivel nuevo). */
  readonly levelUp$ = new Subject<{ forgeId: string; level: number }>();
  /** Pestaña que muestra la ventana de la forja. Lo escucha el footer: en Mejoras
   *  cierra el inventario y al volver a Forja lo reabre. */
  readonly tab$ = new Subject<'forja' | 'mejoras'>();

  /** true mientras el panel de la forja está abierto (lo marca ForgeComponent). */
  private _open = false;
  get isOpen(): boolean { return this._open; }
  setOpen(v: boolean): void { this._open = v; }

  /** IDs CDK de las celdas de la forja activa (para `cdkDropListConnectedTo`). */
  readonly cellIds: string[] = (['mat', 'fuel', 'out'] as ForgeGrid[])
    .flatMap(g => Array.from({ length: FORGE_SLOTS }, (_, i) => `forge-${g}-${i}`));

  private storage = inject(StorageService);
  private zone = inject(NgZone);
  // Inventario perezoso (por inyector): solo lo usa collectOutput.
  private injector = inject(Injector);
  private globalTalents = inject(GlobalTalentsService);

  private loaded = false;
  private loadPromise!: Promise<void>;   // se resuelve cuando el estado local está cargado
  private sincePersist = 0;

  constructor() {
    // Forja por defecto SÍNCRONA: así `active` nunca es undefined antes de que
    // `load()` (async) restaure el estado guardado (que la reemplazará si existe).
    const def = this.makeForge('Forja 1');
    this.forges = [def];
    this.activeId = def.id;
    this.emitActive(); this.emitForges();
    this.loadPromise = this.load();
    // Tick a 100 ms fuera de la zona: la lógica avanza fino (la barra completa al
    // instante). Solo re-entramos a la zona (CD) cuando cambia algo MOSTRADO de la
    // forja activa. El aro/barra van por rAF, sin CD.
    this.zone.runOutsideAngular(() => {
      interval(TICK_MS).subscribe(() => this.tick(TICK_MS / 1000));
    });
  }

  // ── Forja activa y vistas ────────────────────────────────────────────────────

  private get active(): ForgeInstance {
    return this.forges.find(f => f.id === this.activeId) ?? this.forges[0];
  }

  /** Celdas de la forja activa (lo que ve/edita la plantilla). */
  get mat():  (InventoryItem | null)[] { return this.active.mat; }
  get fuel(): (InventoryItem | null)[] { return this.active.fuel; }
  get out():  (InventoryItem | null)[] { return this.active.out; }

  get activeName(): string { return this.active?.name ?? ''; }

  private grid(g: ForgeGrid): (InventoryItem | null)[] {
    const f = this.active;
    return g === 'mat' ? f.mat : g === 'fuel' ? f.fuel : f.out;
  }

  // ── Gestión de forjas ────────────────────────────────────────────────────────

  private makeForge(name: string, buildingId?: string): ForgeInstance {
    return {
      id: `forge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      buildingId,
      mat: Array(FORGE_SLOTS).fill(null),
      fuel: Array(FORGE_SLOTS).fill(null),
      out: Array(FORGE_SLOTS).fill(null),
      job: null, running: false, producedCount: 0,
      level: 1, exp: 0, skills: [],
      lastTickMs: Date.now(),
    };
  }

  /** Cambia la forja visible. */
  selectForge(id: string): void {
    if (!this.forges.some(f => f.id === id)) return;
    this.activeId = id;
    this.emitActive(); this.emitForges(); this.changes$.next(); this.persist();
  }

  /** Deja activa la forja del edificio `buildingId` (la crea si no existe). La primera
   *  forja sin edificio (la de antes de ser multi-edificio) se asigna al primero que se
   *  abra, así no se pierde su progreso. Lo llama la escena al pulsar el edificio. */
  selectForBuilding(buildingId: string | undefined): void {
    if (!buildingId) return;
    let f = this.forges.find(x => x.buildingId === buildingId);
    if (!f) {
      f = this.forges.find(x => !x.buildingId);
      if (f) f.buildingId = buildingId;
      else { f = this.makeForge(`Forja ${this.forges.length + 1}`, buildingId); this.forges.push(f); }
    }
    if (this.activeId !== f.id) {
      this.activeId = f.id;
      this.emitActive(); this.emitForges(); this.changes$.next();
    }
    this.persist();
  }

  /** Crea una forja nueva y la deja activa. */
  addForge(): void {
    const f = this.makeForge(`Forja ${this.forges.length + 1}`);
    this.forges.push(f);
    this.activeId = f.id;
    this.emitActive(); this.emitForges(); this.changes$.next(); this.persist();
  }

  /** Elimina una forja (mínimo queda 1). */
  removeForge(id: string): void {
    if (this.forges.length <= 1) return;
    const i = this.forges.findIndex(f => f.id === id);
    if (i === -1) return;
    this.forges.splice(i, 1);
    if (this.activeId === id) this.activeId = this.forges[0].id;
    this.emitActive(); this.emitForges(); this.changes$.next(); this.persist();
  }

  // ── Barra deducida del mineral ───────────────────────────────────────────────

  private currentBarOf(f: ForgeInstance): ForgeBar | null {
    for (const bar of FORGE_BARS) if (this.hasItem(f.mat, bar.mineral)) return bar;
    return null;
  }

  private barByTier(tier: number): ForgeBar | null {
    return FORGE_BARS.find(b => b.tier === tier) ?? null;
  }

  /** Si hay una barra en la salida, el mineral que la produce (el único que se puede
   *  meter en material para no mezclar barras distintas). null si la salida está vacía. */
  private outputMineral(f: ForgeInstance): string | null {
    for (const c of f.out) {
      if (!c) continue;
      const bar = FORGE_BARS.find(b => b.name === c.name);
      if (bar) return bar.mineral;
    }
    return null;
  }

  // ── Play / Pausa (sobre la activa) ───────────────────────────────────────────

  toggle(): void { this.active.running ? this.pause() : this.play(); }

  play(): void {
    const f = this.active;
    if (!this.canProduceForge(f)) return;
    f.running = true;
    if (!f.job) f.job = { elapsedS: 0, barTier: this.currentBarOf(f)!.tier };
    f.lastTickMs = Date.now();
    this.emitActive(); this.emitForges(); this.changes$.next(); this.persist();
  }

  pause(): void {
    const f = this.active;
    f.running = false;
    this.emitActive(); this.emitForges(); this.changes$.next(); this.persist();
  }

  // ── Drag & drop (sobre la activa) ────────────────────────────────────────────

  place(g: ForgeGrid, index: number, item: InventoryItem): boolean {
    if (g === 'out') return false;
    if (g === 'fuel' && !isFuelItem(item)) return false;
    if (g === 'mat'  && !isMineralItem(item)) return false;
    // Si ya hay una barra en la salida, solo se admite su mismo mineral (no mezclar).
    if (g === 'mat') {
      const need = this.outputMineral(this.active);
      if (need && item.name !== need) return false;
    }
    const cells = this.grid(g);
    const target = cells[index];
    if (target?.mergeable && item.mergeable && target.name === item.name) {
      target.sum = (target.sum ?? 1) + (item.sum ?? 1);
    } else if (target !== null) {
      return false;
    } else {
      cells[index] = item;
    }
    this.afterChange();
    return true;
  }

  /** Drop desde el inventario: coloca/apila, o INTERCAMBIA si la celda está ocupada
   *  por otro item válido (p. ej. cambiar de mineral). El swap solo procede si el item
   *  es admisible (`canAccept` ya aplica la regla de "no mezclar con la barra de salida").
   *  Devuelve `ok` (si lo aceptó) y `returned` = item desplazado que debe volver al
   *  inventario (null si no desplazó nada). */
  dropFromInventory(g: ForgeGrid, index: number, item: InventoryItem): { ok: boolean; returned: InventoryItem | null } {
    if (!this.canAccept(g, item)) return { ok: false, returned: null };   // tipo válido + regla de salida
    const cells = this.grid(g);
    const target = cells[index];
    if (target?.mergeable && item.mergeable && target.name === item.name) {
      target.sum = (target.sum ?? 1) + (item.sum ?? 1);
      this.afterChange();
      return { ok: true, returned: null };
    }
    if (target === null) {
      cells[index] = item;
      this.afterChange();
      return { ok: true, returned: null };
    }
    // Ocupada por otro item válido → intercambio (el viejo vuelve al inventario).
    cells[index] = item;
    this.afterChange();
    return { ok: true, returned: target };
  }

  moveInternal(from: { g: ForgeGrid; index: number }, to: { g: ForgeGrid; index: number }): void {
    if (from.g === to.g && from.index === to.index) return;
    if (to.g === 'out') return;
    const src = this.grid(from.g), dst = this.grid(to.g);
    const item = src[from.index];
    if (!item) return;
    const target = dst[to.index];
    if (target?.mergeable && item.mergeable && target.name === item.name) {
      target.sum = (target.sum ?? 1) + (item.sum ?? 1);
      src[from.index] = null;
    } else {
      dst[to.index] = item;
      src[from.index] = target;
    }
    this.afterChange();
  }

  removeCell(g: ForgeGrid, index: number): void {
    this.grid(g)[index] = null;
    this.afterChange();
  }

  quickAdd(item: InventoryItem): boolean {
    if (isFuelItem(item)) return this.place('fuel', 0, item);
    if (isMineralItem(item)) return this.place('mat', 0, item);
    return false;
  }

  requestWithdraw(g: ForgeGrid, index: number): void {
    const item = this.grid(g)[index];
    if (item) this.withdraw$.next({ grid: g, index, item });
  }

  canAccept(g: ForgeGrid, item: InventoryItem | null): boolean {
    if (!item) return false;
    if (g === 'fuel') return isFuelItem(item);
    if (g === 'mat') {
      if (!isMineralItem(item)) return false;
      const need = this.outputMineral(this.active);   // hay barra en salida → solo su mineral
      return !need || item.name === need;
    }
    return false;
  }

  // ── Motor de producción (sobre cualquier forja) ──────────────────────────────

  private tick(dt: number): void {
    const a = this.active;
    const beforeJob = a.job;
    const beforeSec = this.unitSecOf(a);
    let any = false;
    for (const f of this.forges) {
      if (!f.running) continue;
      const adv = this.stepForge(f, dt);
      if (adv) { f.lastTickMs = Date.now(); any = true; }
      this.normalize(f);
    }
    this.emitAnyProducing();   // enciende/apaga el fuego del edificio (cualquier forja)
    // Solo CD si cambió lo que se ve de la forja ACTIVA (cronómetro/contador/completar).
    if (a.job !== beforeJob || this.unitSecOf(a) !== beforeSec) {
      this.zone.run(() => { this.emitActive(); this.emitForges(); this.changes$.next(); });
    }
    if (any) {
      this.sincePersist += dt;
      if (this.sincePersist >= 5) { this.persist(); this.sincePersist = 0; }
    }
  }

  private unitSecOf(f: ForgeInstance): number {
    const sec = this.barSecondsOf(f);
    return f.job ? Math.max(0, Math.ceil(sec - f.job.elapsedS)) : Math.ceil(sec);
  }

  private stepForge(f: ForgeInstance, dt: number): boolean {
    if (!f.running) return false;
    let work = dt, progressed = false, guard = 0;
    const sec = this.barSecondsOf(f);
    while (work > 1e-6 && guard++ < 10000) {
      if (!f.job) {
        const bar = this.currentBarOf(f);
        if (!bar || !this.hasAnyFuelOf(f) || !this.outputHasSpaceForBar(f, bar)) break;
        f.job = { elapsedS: 0, barTier: bar.tier };
      }
      const slice = Math.min(work, sec - f.job.elapsedS);
      f.job.elapsedS += slice;
      work -= slice;
      progressed = true;
      if (f.job.elapsedS >= sec - 1e-6) {
        if (!this.completeBarForge(f)) { f.job = null; break; }
        f.job = null;
      }
    }
    // Si el ciclo completó justo al consumir todo el `work` (5s = nº exacto de ticks)
    // y aún puede producir, deja el siguiente trabajo LISTO en este mismo tick. Así
    // `job` no queda null un tick (evita el parpadeo del fondo rojo / fuego entre ciclos).
    if (f.running && !f.job && this.canProduceForge(f)) {
      f.job = { elapsedS: 0, barTier: this.currentBarOf(f)!.tier };
    }
    return progressed;
  }

  private canProduceForge(f: ForgeInstance): boolean {
    const bar = this.currentBarOf(f);
    return !!bar && this.hasAnyFuelOf(f) && this.outputHasSpaceForBar(f, bar);
  }

  private completeBarForge(f: ForgeInstance): boolean {
    const bar = this.barByTier(f.job!.barTier);
    if (!bar) return false;
    if (!this.hasItem(f.mat, bar.mineral) || !this.hasAnyFuelOf(f) || !this.outputHasSpaceForBar(f, bar)) return false;
    this.consumeOne(f.mat, bar.mineral);
    // Talento «Ahorro de combustible»: probabilidad de no gastar la madera.
    if (Math.random() * 100 >= this.statOf(f, 'fuel')) this.consumeAnyFuelOf(f);
    const variant = barVariantName(bar, rollBarRarity(bar, this.statOf(f, 'rarity')));
    this.addOutputTo(f, variant);
    // Talento «Doble barra»: probabilidad de una barra extra (misma variante → misma pila).
    if (Math.random() * 100 < this.statOf(f, 'double')) this.addOutputTo(f, variant);
    f.producedCount++;
    this.gainExp(f, forgeExpPerBar(bar.tier));
    this.produced$.next(bar.name);
    return true;
  }

  // ── Nivel y habilidades ──────────────────────────────────────────────────────

  /** Suma EXP a la forja (solo con el talento «Mejoras de forjas») y sube de nivel. */
  private gainExp(f: ForgeInstance, amount: number): void {
    if (!this.globalTalents.forgeUpgradesUnlocked$.value) return;
    f.exp += amount;
    let need = forgeExpToNext(f.level);
    while (f.exp >= need) {
      f.exp -= need;
      f.level++;
      need = forgeExpToNext(f.level);
      this.levelUp$.next({ forgeId: f.id, level: f.level });
    }
  }

  private spentPointsOf(f: ForgeInstance): number {
    return f.skills.reduce((n, id) => n + (FORGE_SKILLS.find(s => s.id === id)?.cost ?? 0), 0);
  }

  /** Puntos libres de la forja: 1 por nivel subido menos lo gastado en habilidades. */
  private pointsOf(f: ForgeInstance): number {
    return Math.max(0, (f.level - 1) - this.spentPointsOf(f));
  }

  /** ¿Se puede desbloquear esta habilidad en la forja ACTIVA? */
  canUnlockSkill(id: string): boolean {
    const f = this.active;
    const s = FORGE_SKILLS.find(x => x.id === id);
    if (!s || f.skills.includes(id)) return false;
    if (!(s.requires ?? []).every(r => f.skills.includes(r))) return false;
    return this.pointsOf(f) >= s.cost;
  }

  /** Desbloquea una habilidad en la forja ACTIVA gastando sus puntos. */
  unlockSkill(id: string): void {
    if (!this.canUnlockSkill(id)) return;
    this.active.skills.push(id);
    this.emitActive(); this.changes$.next(); this.persist();
  }

  /** Desaprende un talento de la forja ACTIVA (devuelve su punto), si nada depende de él. */
  relockSkill(id: string): void {
    if (!this.canRelockSkill(id)) return;
    this.active.skills = this.active.skills.filter(x => x !== id);
    this.emitActive(); this.changes$.next(); this.persist();
  }

  canRelockSkill(id: string): boolean {
    const f = this.active;
    return f.skills.includes(id) && !FORGE_SKILLS.some(s => (s.requires ?? []).includes(id) && f.skills.includes(s.id));
  }

  /** ¿El talento es alcanzable en la forja ACTIVA (prerrequisitos aprendidos)? */
  skillReachable(id: string): boolean {
    const s = FORGE_SKILLS.find(x => x.id === id);
    return !!s && (s.requires ?? []).every(r => this.active.skills.includes(r));
  }

  /** Total (%) de un stat en una forja: suma de sus talentos aprendidos. */
  statOf(f: ForgeInstance, stat: ForgeStat): number {
    let v = 0;
    for (const id of f.skills) { const s = FORGE_SKILLS.find(x => x.id === id); if (s?.stat === stat) v += s.value; }
    return v;
  }

  /** Total (%) de un stat en la forja ACTIVA (para la UI). */
  activeStat(stat: ForgeStat): number { return this.statOf(this.active, stat); }

  /** Odds de rareza de la forja ACTIVA (barra de probabilidades de la ventana). */
  activeRarityOdds(bar: ForgeBar | null): { rarity: ItemRarity; pct: number }[] {
    return forgeRarityOdds(bar, this.statOf(this.active, 'rarity'));
  }

  /** Segundos por barra de una forja (talento «Velocidad de forja»). */
  private barSecondsOf(f: ForgeInstance): number {
    return SECONDS_PER_BAR / (1 + this.statOf(f, 'speed') / 100);
  }

  /** ¿La forja ACTIVA tiene esta habilidad? (para aplicar sus efectos). */
  hasSkill(id: string, f: ForgeInstance = this.active): boolean {
    return f.skills.includes(id);
  }

  /** Reinicia el contador de lote cuando se agotó (sin trabajo ni stock). */
  private normalize(f: ForgeInstance): void {
    if (!f.job && this.producibleNowOf(f) === 0) f.producedCount = 0;
  }

  private hasItem(cells: (InventoryItem | null)[], name: string): boolean {
    return cells.some(c => c?.name === name);
  }
  private hasAnyFuelOf(f: ForgeInstance): boolean {
    return f.fuel.some(c => isFuelItem(c));
  }
  private countOf(cells: (InventoryItem | null)[], name: string): number {
    return cells.reduce((n, c) => n + (c?.name === name ? (c.sum ?? 1) : 0), 0);
  }
  private fuelCountOf(f: ForgeInstance): number {
    return f.fuel.reduce((n, c) => n + (isFuelItem(c) ? (c!.sum ?? 1) : 0), 0);
  }

  /** Fracción (0..1) de la barra en curso de la forja ACTIVA, interpolada con reloj. */
  /** Letrero sobre el EDIFICIO de la forja (escena): la forja que está fundiendo (o la
   *  activa) → progreso vivo de la barra en curso y lo que hay hecho en su salida. */
  /** Forja que representa el EDIFICIO: la que está fundiendo o, si no, la activa. */
  private buildingForge(buildingId?: string): ForgeInstance | null {
    if (buildingId) return this.forges.find(x => x.buildingId === buildingId) ?? null;
    return this.forges.find(x => x.running && x.job) ?? this.active;
  }

  /** Tocar el edificio con barras hechas: pasan TODAS de la salida a la mochila (si no
   *  caben, al suelo). Devuelve cuántas unidades se recogieron (0 = no había nada). */
  collectOutput(buildingId?: string): number {
    const f = this.buildingForge(buildingId);
    if (!f) return 0;
    const inv = this.injector.get(InventoryService);
    let n = 0;
    this.zone.run(() => {
      for (let i = 0; i < f.out.length; i++) {
        const it = f.out[i];
        if (!it) continue;
        n += it.sum ?? 1;
        inv.addOrDropToWorld({ ...it, id: inv.generateId() });
        f.out[i] = null;
      }
      if (n) { this.emitActive(); this.emitForges(); this.changes$.next(); this.persist(); }
    });
    return n;
  }

  buildingStatus(buildingId?: string): { producing: boolean; frac: number; outIcon: string | null; outCount: number } {
    const f = this.buildingForge(buildingId);
    if (!f) return { producing: false, frac: 0, outIcon: null, outCount: 0 };
    let frac = 0;
    if (f.job) {
      let e = f.job.elapsedS;
      if (f.running) e += (Date.now() - f.lastTickMs) / 1000;
      frac = Math.max(0, Math.min(1, e / this.barSecondsOf(f)));
    }
    const made = f.out.filter((c): c is InventoryItem => !!c);
    const outCount = made.reduce((n, c) => n + (c.sum ?? 1), 0);
    return { producing: !!(f.running && f.job), frac, outIcon: made[0]?.icon ?? null, outCount };
  }

  liveUnitFraction(): number {
    const f = this.active;
    if (!f.job) return 0;
    let e = f.job.elapsedS;
    if (f.running) e += (Date.now() - f.lastTickMs) / 1000;
    return Math.max(0, Math.min(1, e / this.barSecondsOf(f)));
  }

  /** Fracción (0..1) del lote total de la forja ACTIVA. */
  liveTotalFraction(): number {
    const f = this.active;
    const producible = this.producibleNowOf(f);
    const total = f.producedCount + producible;
    if (total <= 0) return 0;
    const partial = f.job ? this.liveUnitFraction() : 0;
    return Math.max(0, Math.min(1, (f.producedCount + partial) / total));
  }

  private producibleNowOf(f: ForgeInstance): number {
    const bar = f.job ? this.barByTier(f.job.barTier) : this.currentBarOf(f);
    if (!bar) return 0;
    return Math.min(this.countOf(f.mat, bar.mineral), this.fuelCountOf(f));
  }

  private consumeAnyFuelOf(f: ForgeInstance): void {
    const i = f.fuel.findIndex(c => isFuelItem(c));
    if (i !== -1) this.decOne(f.fuel, i);
  }

  /** Hay sitio para CUALQUIER rareza que pueda salir de `bar` (cada una se apila en su
   *  casilla): si no, no se arranca la barra, así nunca se pierde una tirada. */
  private outputHasSpaceForBar(f: ForgeInstance, bar: ForgeBar): boolean {
    const names = forgeRarityOdds(bar, this.statOf(f, 'rarity')).filter(o => o.pct > 0).map(o => barVariantName(bar, o.rarity));
    const newCells = names.filter(n => !f.out.some(c => c?.mergeable && c.name === n)).length;
    return f.out.filter(c => c === null).length >= newCells;
  }

  private addOutputTo(f: ForgeInstance, name: string): void {
    const existing = f.out.find(c => c?.mergeable && c.name === name);
    if (existing) { existing.sum = (existing.sum ?? 1) + 1; return; }
    const idx = f.out.findIndex(c => c === null);
    if (idx !== -1) f.out[idx] = this.itemFromCatalog(name);
  }

  private consumeOne(cells: (InventoryItem | null)[], name: string): boolean {
    const i = cells.findIndex(c => c?.name === name);
    if (i === -1) return false;
    this.decOne(cells, i);
    return true;
  }

  private decOne(cells: (InventoryItem | null)[], i: number): void {
    const it = cells[i];
    if (!it) return;
    if (it.mergeable && (it.sum ?? 1) > 1) it.sum = (it.sum ?? 1) - 1;
    else cells[i] = null;
  }

  /** Refresca los observables de la forja ACTIVA. */
  private emitActive(): void {
    const f = this.active;
    const bar = f.job ? this.barByTier(f.job.barTier) : this.currentBarOf(f);
    const elapsed = f.job ? f.job.elapsedS : 0;
    const sec = this.barSecondsOf(f);
    const frac = Math.max(0, Math.min(1, elapsed / sec));
    const remaining = f.job ? Math.max(0, Math.ceil(sec - elapsed)) : Math.ceil(sec);

    this.normalize(f);
    const producible = this.producibleNowOf(f);
    const total = f.producedCount + producible;
    const totalProgress = total > 0 ? Math.min(1, (f.producedCount + frac) / total) : 0;
    const totalRemaining = Math.max(0, Math.ceil(producible * sec - elapsed));

    this.currentBar$.next(bar);
    this.ready$.next(this.canProduceForge(f));
    this.running$.next(f.running);
    this.progress$.next(frac);
    this.remaining$.next(remaining);
    this.totalProgress$.next(totalProgress);
    this.totalRemaining$.next(totalRemaining);
    this.producible$.next(producible);
    this.producing$.next(f.job && bar ? { item: this.itemFromCatalog(bar.name), progress: frac } : null);
    this.emitLevel();
  }

  /** Nivel de la forja activa (solo emite si cambia algo, el tick llama mucho). */
  private emitLevel(): void {
    const f = this.active;
    const cur = this.levelInfo$.value;
    const points = this.pointsOf(f);
    if (cur.level === f.level && cur.exp === f.exp && cur.points === points && cur.skills.length === f.skills.length) return;
    this.levelInfo$.next({ level: f.level, exp: f.exp, need: forgeExpToNext(f.level), points, skills: [...f.skills] });
  }

  private emitForges(): void {
    this.forges$.next(this.forges.map(f => ({ id: f.id, name: f.name, running: f.running })));
    this.activeId$.next(this.activeId);
    this.emitAnyProducing();
  }

  /** Emite si alguna forja está produciendo (en marcha + con trabajo), solo al cambiar. */
  private emitAnyProducing(): void {
    const v = this.forges.some(f => f.running && !!f.job);
    if (v !== this.anyProducing$.value) this.anyProducing$.next(v);
    const ids = this.forges.filter(f => f.running && !!f.job && f.buildingId).map(f => f.buildingId!).sort();
    if (ids.join('|') !== this.producingBuildings$.value.join('|')) this.producingBuildings$.next(ids);
  }

  private afterChange(): void {
    const f = this.active;
    if (f.job) {
      const bar = this.barByTier(f.job.barTier);
      if (!bar || !this.hasItem(f.mat, bar.mineral)) f.job = null;
    }
    if (f.running && !f.job && this.canProduceForge(f)) {
      f.job = { elapsedS: 0, barTier: this.currentBarOf(f)!.tier };
      f.lastTickMs = Date.now();
    }
    this.normalize(f);
    this.emitActive(); this.changes$.next(); this.persist();
  }

  // ── Persistencia ───────────────────────────────────────────────────────────

  private async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const saved = (await this.storage.get(STORAGE_KEY)) as ForgeSnapshot | null;
      if (saved?.forges?.length) this.buildForges(saved);
    } catch (e) {
      console.warn('[forge] no se pudo restaurar el estado guardado:', e);
    } finally {
      if (!this.forges.length) {
        const f = this.makeForge('Forja 1');
        this.forges = [f];
        this.activeId = f.id;
      }
      this.loaded = true;
      this.emitActive(); this.emitForges(); this.changes$.next();
    }
  }

  private validJob(job: any): Job | null {
    if (job && typeof job.elapsedS === 'number' && typeof job.barTier === 'number' && this.barByTier(job.barTier)) {
      return { elapsedS: job.elapsedS, barTier: job.barTier };
    }
    return null;
  }

  private normGrid(src?: (InventoryItem | null)[]): (InventoryItem | null)[] {
    const out: (InventoryItem | null)[] = Array(FORGE_SLOTS).fill(null);
    // Rehidrata los campos estáticos del catálogo (rareza, icono…): lo guardado puede
    // venir de antes de que el item los tuviera.
    if (src) for (let i = 0; i < FORGE_SLOTS; i++) out[i] = src[i] ? hydrateItem(src[i]!) : null;
    return out;
  }

  /** Reconstruye las forjas en memoria desde un snapshot (local o nube) + catch-up.
   *  `overrideElapsedS` = segundos calculados por el SERVIDOR (anti-trampa de reloj);
   *  si no se pasa, cae al cálculo local `now - lastSave` (modo offline). */
  private buildForges(snap: ForgeSnapshot, overrideElapsedS?: number): void {
    this.forges = snap.forges.map(s => ({
      id: s.id, name: s.name, buildingId: s.buildingId,
      mat: this.normGrid(s.mat), fuel: this.normGrid(s.fuel), out: this.normGrid(s.out),
      job: this.validJob(s.job), running: !!s.running, producedCount: s.producedCount ?? 0,
      level: Math.max(1, Math.floor(s.level ?? 1)), exp: Math.max(0, s.exp ?? 0),
      skills: Array.isArray(s.skills) ? s.skills.filter(id => FORGE_SKILLS.some(x => x.id === id)) : [],
      lastTickMs: Date.now(),
    }));
    this.activeId = snap.activeId && this.forges.some(f => f.id === snap.activeId)
      ? snap.activeId : this.forges[0].id;
    // Catch-up offline.
    const elapsed = overrideElapsedS != null
      ? Math.min(MAX_CATCHUP_S, Math.max(0, overrideElapsedS))
      : (snap.lastSave ? Math.min(MAX_CATCHUP_S, (Date.now() - snap.lastSave) / 1000) : 0);
    if (elapsed > 0) for (const f of this.forges) if (f.running) { this.stepForge(f, elapsed); this.normalize(f); }
  }

  /** Snapshot serializable de TODAS las forjas (mismo formato local y de cuenta). */
  private buildSnapshot(): ForgeSnapshot {
    return {
      forges: this.forges.map(f => ({
        id: f.id, name: f.name, buildingId: f.buildingId, mat: f.mat, fuel: f.fuel, out: f.out,
        job: f.job, running: f.running, producedCount: f.producedCount,
        level: f.level, exp: f.exp, skills: f.skills,
      })),
      activeId: this.activeId,
      lastSave: Date.now(),
    };
  }

  private persist(): void {
    this.storage.set(STORAGE_KEY, this.buildSnapshot());
  }

  // ── Sincronización de cuenta (Supabase: columna global_data.forges + server-time) ──

  /** Snapshot para subir a la nube (lo llama SaveService al guardar). */
  getAccountSnapshot(): ForgeSnapshot {
    return this.buildSnapshot();
  }

  /** Aplica el snapshot de la NUBE al loguear (modo conectado). La nube + el tiempo
   *  del SERVIDOR mandan: el estado local avanza con el reloj del cliente, que es
   *  trampeable, así que NO se respeta aquí (se reconstruye desde la nube de forma
   *  determinista con el tiempo real del servidor). `serverElapsedS` = segundos
   *  offline calculados por el servidor (claim_forge_offline); si es null, cae al
   *  reloj local como respaldo. Espera a que el estado local esté cargado. */
  async syncFromCloud(cloud: ForgeSnapshot | null, serverElapsedS?: number | null): Promise<void> {
    if (!cloud?.forges?.length) return;
    await this.loadPromise;
    this.buildForges(cloud, serverElapsedS ?? undefined);
    this.persist();
    this.emitActive(); this.emitForges(); this.changes$.next();
  }

  private itemFromCatalog(name: string): InventoryItem {
    const e = ITEM_CATALOG.find(x => x.name === name);
    if (!e) return { id: `forge-${Date.now()}`, name, mergeable: true, sum: 1 };
    return this.toInventoryItem(e);
  }

  private toInventoryItem(e: LootEntry): InventoryItem {
    return {
      id: `forge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: e.name,
      category: e.category,
      icon: e.icon,
      iconSheet: e.iconSheet,
      iconFrame: e.iconFrame,
      iconFrameSize: e.iconFrameSize,
      iconFrameCols: e.iconFrameCols,
      iconContentSize: e.iconContentSize,
      mergeable: e.mergeable,
      sum: e.mergeable ? 1 : undefined,
      order: e.order,
      description: e.description,
      stats: e.stats,
      rarity: e.rarity,   // borde de rareza en la bandeja / inventario (barras "superior" = verde)
    };
  }
}

export interface ForgeSnapshot {
  forges: {
    id: string; name: string;
    buildingId?: string;
    mat: (InventoryItem | null)[];
    fuel: (InventoryItem | null)[];
    out: (InventoryItem | null)[];
    job: Job | null;
    running: boolean;
    producedCount: number;
    level?: number;
    exp?: number;
    skills?: string[];
  }[];
  activeId: string;
  lastSave: number;
}
