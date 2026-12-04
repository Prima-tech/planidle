import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Subject, interval } from 'rxjs';
import { InventoryService } from './inventory.service';
import { StorageService } from './storage.service';
import { ITEM_CATALOG, hydrateItem } from '../physics/griddrops';
import { MINING_TIERS } from '../scenes/gamescene/harvest-config';

// ── Cueva automática: taladros, raíles y gólems ─────────────────────────────────
// La automatización de la minería vive EN EL MAPA de la caverna, no en una ventana:
//  · TALADROS sobre las vetas (zonas «minerales»/«gemas» del mapa): sacan mena solos, pero
//    solo si una vía de RAÍLES los une con la TOLVA de la entrada (las vagonetas van y vienen).
//  · PUESTOS DE GÓLEM: en cada uno se forja un gólem (el mineral del núcleo decide su fuerza)
//    que pica por su cuenta en esa cámara; trabaja un rato y descansa.
//  · Todo cae en la TOLVA, que tiene tope: hay que pasar a recoger.
//  · Sorpresas: a veces llega una GEODA en una vagoneta (se abre a mano) y, con el juego
//    abierto, un DERRUMBE puede cortar una vía (se despeja tocándolo; con gólems, lo quitan solos).
// Aquí está la economía (por tiempo: también produce con el juego cerrado, hasta llenar la
// tolva). Lo que se ve en la caverna lo pinta scenes/gamescene/cave-works.ts.
// Es de CUENTA: global_data.account.caveWorks. Un estado por caverna.

export type CaveTool = 'drill' | 'rail' | 'post' | 'remove';
export type CaveVein = 'ore' | 'gem';
export interface CaveDrill { id: number; x: number; y: number; kind: CaveVein; lvl: number; }
export interface CaveGolem { name: string; core: number; lvl: number; born: number; }
export interface CavePost { id: number; x: number; y: number; golem?: CaveGolem | null; }
export interface CaveBlock { x: number; y: number; at: number; }
export interface CaveState {
  /** Mena y gema que da esta caverna (las fija el mapa al entrar). */
  ore: string;
  gem: string | null;
  /** Tier de mena del mapa (limita los núcleos de gólem que se pueden forjar aquí). */
  tier: number;
  hopper: { x: number; y: number };
  drills: CaveDrill[];
  /** Casillas con raíl, «x,y». */
  rails: string[];
  posts: CavePost[];
  /** Lo que hay en la tolva: nombre de objeto → unidades. */
  store: Record<string, number>;
  storeLvl: number;
  /** Mejoras del cofre de la mina (además de la capacidad, que es `storeLvl`). */
  up: { speed: number; luck: number };
  geodes: number;
  block: CaveBlock | null;
  /** Fracciones de unidad pendientes por productor («d3», «p1»). */
  frac: Record<string, number>;
  nextId: number;
  /** Último instante contabilizado (ms). */
  at: number;
}
export interface CaveWorksSnapshot { caves: Record<string, CaveState>; }
export interface CaveCost { name: string; qty: number; }
export type CaveSelection = { type: 'hopper' } | { type: 'drill'; id: number } | { type: 'post'; id: number };
export type CaveEvent =
  | { type: 'geode' } | { type: 'block'; x: number; y: number } | { type: 'cleared' }
  | { type: 'layout' } | { type: 'collected' };
/** Lo que la escena sabe de una casilla al colocar. */
export interface CaveTileCtx { walkable: boolean; vein: CaveVein | null; }
export interface CaveMapInfo { ore: string; gem: string | null; tier: number; hopper: { x: number; y: number }; }

const STORAGE_KEY = 'cave_works_v1';
const PLANK = 'Tabla';
/** Menas por minuto de un taladro a nivel 1. */
const DRILL_RATE: Record<CaveVein, number> = { ore: 2, gem: 0.5 };
export const DRILL_MAX_LVL = 10;
export const GOLEM_MAX_LVL = 10;
export const STORE_MAX_LVL = 10;
/** Un gólem trabaja 30 min y descansa 10. */
const GOLEM_WORK_MS = 30 * 60_000;
const GOLEM_REST_MS = 10 * 60_000;
const GOLEM_CORE_QTY = 25;
/** Probabilidad de geoda por unidad que llega a la tolva, y cuántas caben esperando. */
const GEODE_CHANCE = 0.012;
const GEODE_MAX = 3;
/** «Imán de geodas» del cofre: lo que suma a la probabilidad cada nivel. */
const GEODE_LUCK_STEP = 0.004;
export type ChestUpgradeId = 'cap' | 'speed' | 'luck';
export interface ChestUpgradeView { id: ChestUpgradeId; icon: string; lvl: number; max: number; cost: CaveCost[]; }
const CHEST_UP_MAX: Record<ChestUpgradeId, number> = { cap: 10, speed: 10, luck: 5 };
const CHEST_UP_ICON: Record<ChestUpgradeId, string> = { cap: 'cube-outline', speed: 'cog-outline', luck: 'diamond-outline' };
/** Derrumbes: solo con el juego abierto; de media uno cada 15 min de vías en marcha. */
const BLOCK_CHANCE_PER_S = 1 / 900;
/** Con gólems en la caverna, el derrumbe se despeja solo pasado este tiempo. */
const BLOCK_GOLEM_CLEAR_MS = 120_000;
/** Tope de producción con el juego cerrado (además del tope de la tolva). */
const OFFLINE_CAP_MS = 12 * 3_600_000;
const GOLEM_NAMES = ['Bruto', 'Terrón', 'Musgo', 'Canto', 'Pedrusco', 'Risco', 'Grava', 'Pizarra', 'Guijo', 'Basalto', 'Escoria', 'Losa'];

const key = (x: number, y: number) => `${x},${y}`;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

@Injectable({ providedIn: 'root' })
export class CaveWorksService {
  private storage = inject(StorageService);
  private inventory = inject(InventoryService);
  private zone = inject(NgZone);

  private caves: Record<string, CaveState> = {};
  private loadPromise: Promise<void>;
  /** Caverna en la que está el jugador (null fuera de una caverna). */
  readonly current$ = new BehaviorSubject<string | null>(null);
  readonly buildMode$ = new BehaviorSubject<boolean>(false);
  readonly tool$ = new BehaviorSubject<CaveTool>('rail');
  /** Cambió algo que se ve en las ventanas. */
  readonly changes$ = new Subject<void>();
  /** Avisos para la escena (redibujar vías, geoda, derrumbe…). Fuera de la zona de Angular. */
  readonly event$ = new Subject<CaveEvent>();
  selected: CaveSelection | null = null;
  private routes = new Map<number, { x: number; y: number }[] | null>();

  constructor() {
    this.loadPromise = this.load();
    this.zone.runOutsideAngular(() => interval(1000).subscribe(() => this.tick()));
  }

  // ── Entrar / salir de una caverna ──────────────────────────────────────────

  enter(mapId: string, info: CaveMapInfo): void {
    const s = this.caves[mapId] ?? (this.caves[mapId] = this.fresh(info));
    s.ore = info.ore; s.gem = info.gem; s.tier = info.tier; s.hopper = { ...info.hopper };
    this.routes.clear();
    this.advance(s, Date.now(), false);
    this.zone.run(() => { this.current$.next(mapId); this.changes$.next(); });
  }

  leave(): void {
    this.routes.clear();
    this.selected = null;
    this.zone.run(() => { this.buildMode$.next(false); this.current$.next(null); });
  }

  get state(): CaveState | null { const id = this.current$.value; return id ? this.caves[id] ?? null : null; }

  private fresh(info: CaveMapInfo): CaveState {
    return {
      ore: info.ore, gem: info.gem, tier: info.tier, hopper: { ...info.hopper },
      drills: [], rails: [], posts: [], store: {}, storeLvl: 0, up: { speed: 0, luck: 0 }, geodes: 0, block: null, frac: {}, nextId: 1, at: Date.now(),
    };
  }

  // ── Lectura ────────────────────────────────────────────────────────────────

  storeCap(s = this.state): number { return s ? 60 + 40 * s.storeLvl : 0; }
  storeTotal(s = this.state): number { return s ? Object.values(s.store).reduce((a, b) => a + b, 0) : 0; }
  storeFull(s = this.state): boolean { return this.storeTotal(s) >= this.storeCap(s); }

  /** Multiplicador de «Engranajes» del cofre: +10 % de todo lo que llega por nivel. */
  prodMult(s = this.state): number { return 1 + 0.1 * (s?.up?.speed ?? 0); }
  drillRate(d: CaveDrill, s = this.state): number { return DRILL_RATE[d.kind] * (1 + 0.3 * (d.lvl - 1)) * this.prodMult(s); }
  drillItem(d: CaveDrill, s = this.state): string { return d.kind === 'gem' ? (s?.gem ?? s?.ore ?? '') : (s?.ore ?? ''); }
  golemRate(g: CaveGolem, s = this.state): number { return (1 + 0.5 * g.core) * (1 + 0.2 * (g.lvl - 1)) * this.prodMult(s); }
  coreName(tier: number): string { return MINING_TIERS[tier]?.dropName ?? ''; }
  /** Núcleos que se pueden forjar en esta caverna: del tier 1 al del mapa. */
  cores(s = this.state): number[] { return s ? Array.from({ length: Math.max(1, s.tier) }, (_, i) => i + 1) : []; }

  /** ¿Trabaja o descansa?, y cuánto le queda de energía (0-1) o de descanso. */
  golemStatus(g: CaveGolem, now = Date.now()): { working: boolean; energy: number } {
    const t = Math.max(0, now - g.born) % (GOLEM_WORK_MS + GOLEM_REST_MS);
    return t < GOLEM_WORK_MS
      ? { working: true, energy: 1 - t / GOLEM_WORK_MS }
      : { working: false, energy: (t - GOLEM_WORK_MS) / GOLEM_REST_MS };
  }

  /** Vía del taladro hasta la tolva (de la casilla junto al taladro a la casilla junto a la
   *  tolva), o null si no llega. Un derrumbe corta la casilla que tapa. */
  routeOf(d: CaveDrill, s = this.state): { x: number; y: number }[] | null {
    if (!s) return null;
    if (s === this.state && this.routes.has(d.id)) return this.routes.get(d.id)!;
    const route = this.findRoute(d, s);
    if (s === this.state) this.routes.set(d.id, route);
    return route;
  }

  private findRoute(d: CaveDrill, s: CaveState): { x: number; y: number }[] | null {
    const rails = new Set(s.rails);
    if (s.block) rails.delete(key(s.block.x, s.block.y));
    const goal = (x: number, y: number) => Math.abs(x - s.hopper.x) + Math.abs(y - s.hopper.y) === 1;
    const prev = new Map<string, string | null>();
    const queue: { x: number; y: number }[] = [];
    for (const [dx, dy] of DIRS) {
      const x = d.x + dx, y = d.y + dy, k = key(x, y);
      if (rails.has(k)) { prev.set(k, null); queue.push({ x, y }); }
    }
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      if (goal(c.x, c.y)) {
        const path: { x: number; y: number }[] = [];
        let k: string | null = key(c.x, c.y);
        while (k) { const [x, y] = k.split(',').map(Number); path.unshift({ x, y }); k = prev.get(k) ?? null; }
        return path;
      }
      for (const [dx, dy] of DIRS) {
        const x = c.x + dx, y = c.y + dy, k = key(x, y);
        if (!rails.has(k) || prev.has(k)) continue;
        prev.set(k, key(c.x, c.y));
        queue.push({ x, y });
      }
    }
    return null;
  }

  /** Producción por minuto ahora mismo, por objeto. */
  ratesPerMin(s = this.state): { name: string; perMin: number }[] {
    if (!s) return [];
    const out: Record<string, number> = {};
    for (const d of s.drills) if (this.routeOf(d, s)) out[this.drillItem(d, s)] = (out[this.drillItem(d, s)] ?? 0) + this.drillRate(d, s);
    for (const p of s.posts) if (p.golem && this.golemStatus(p.golem).working) out[s.ore] = (out[s.ore] ?? 0) + this.golemRate(p.golem, s);
    return Object.entries(out).map(([name, perMin]) => ({ name, perMin }));
  }

  /** Estilo (ngStyle) para pintar el icono de un objeto a `size` px, venga de PNG suelto o de hoja. */
  iconStyle(name: string, size = 24): Record<string, string> {
    const e: any = ITEM_CATALOG.find(v => v.name === name);
    if (!e) return { width: `${size}px`, height: `${size}px` };
    if (e.iconSheet != null) {
      const cols = e.iconFrameCols ?? 12, frame = e.iconFrame ?? 0;
      return {
        'background-image': `url(${e.iconSheet})`, 'background-size': `${cols * size}px auto`,
        'background-position': `-${(frame % cols) * size}px -${Math.floor(frame / cols) * size}px`,
        width: `${size}px`, height: `${size}px`,
      };
    }
    return {
      'background-image': `url(${e.icon})`, 'background-size': 'contain', 'background-repeat': 'no-repeat',
      'background-position': 'center', width: `${size}px`, height: `${size}px`,
    };
  }
  have(name: string): number { return this.inventory.countByName(name); }
  canAfford(cost: CaveCost[]): boolean { return cost.every(c => this.have(c.name) >= c.qty); }
  private pay(cost: CaveCost[]): boolean {
    if (!this.canAfford(cost)) return false;
    for (const c of cost) this.inventory.consumeByName(c.name, c.qty);
    return true;
  }
  private give(name: string, qty: number): void {
    if (qty <= 0 || !ITEM_CATALOG.some(e => e.name === name)) return;
    this.inventory.addOrDropToWorld(hydrateItem({ id: this.inventory.generateId(), name, sum: qty }));
  }

  // ── Costes ─────────────────────────────────────────────────────────────────

  toolCost(tool: CaveTool, s = this.state): CaveCost[] {
    const ore = s?.ore ?? '';
    if (tool === 'drill') return [{ name: ore, qty: 10 }, { name: PLANK, qty: 4 }];
    if (tool === 'rail')  return [{ name: ore, qty: 1 }];
    if (tool === 'post')  return [{ name: ore, qty: 6 }, { name: PLANK, qty: 2 }];
    return [];
  }
  drillUpgradeCost(d: CaveDrill, s = this.state): CaveCost[] { return [{ name: s?.ore ?? '', qty: 15 * d.lvl }]; }
  storeUpgradeCost(s = this.state): CaveCost[] { return [{ name: s?.ore ?? '', qty: 20 * ((s?.storeLvl ?? 0) + 1) }, { name: PLANK, qty: 5 }]; }
  golemCost(core: number): CaveCost[] { return [{ name: this.coreName(core), qty: GOLEM_CORE_QTY }]; }
  golemUpgradeCost(g: CaveGolem): CaveCost[] { return [{ name: this.coreName(g.core), qty: 15 * g.lvl }]; }

  // ── Construir ──────────────────────────────────────────────────────────────

  setBuildMode(on: boolean): void { this.zone.run(() => this.buildMode$.next(on && !!this.state)); }
  setTool(t: CaveTool): void { this.zone.run(() => this.tool$.next(t)); }

  /** ¿Hay vías, taladros, puestos o la tolva en ese rectángulo de casillas? (para que las
   *  rocas del mapa no reaparezcan encima). */
  blocksSpawn(mapId: string, x: number, y: number, w = 1, h = 1): boolean {
    const s = this.caves[mapId];
    if (!s) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (this.occupied(s, i, j)) return true;
    return false;
  }

  private occupied(s: CaveState, x: number, y: number): 'hopper' | 'drill' | 'post' | 'rail' | null {
    if (s.hopper.x === x && s.hopper.y === y) return 'hopper';
    if (s.drills.some(d => d.x === x && d.y === y)) return 'drill';
    if (s.posts.some(p => p.x === x && p.y === y)) return 'post';
    if (s.rails.includes(key(x, y))) return 'rail';
    return null;
  }

  /** Motivo (clave i18n) por el que no se puede colocar, o null si se puede. */
  placeError(tool: CaveTool, x: number, y: number, ctx: CaveTileCtx): string | null {
    const s = this.state;
    if (!s) return 'CAVE.ERR_NOWHERE';
    const occ = this.occupied(s, x, y);
    if (tool === 'remove') return occ && occ !== 'hopper' ? null : 'CAVE.ERR_NOTHING';
    if (occ) return 'CAVE.ERR_TAKEN';
    if (!ctx.walkable) return 'CAVE.ERR_WALL';
    if (tool === 'drill' && !ctx.vein) return 'CAVE.ERR_NO_VEIN';
    if (tool === 'drill' && ctx.vein === 'gem' && !s.gem) return 'CAVE.ERR_NO_VEIN';
    if (!this.canAfford(this.toolCost(tool, s))) return 'CAVE.ERR_COST';
    return null;
  }

  /** Coloca (o quita) en la casilla. Devuelve la clave del motivo si no se pudo. */
  place(tool: CaveTool, x: number, y: number, ctx: CaveTileCtx): string | null {
    const s = this.state;
    const err = this.placeError(tool, x, y, ctx);
    if (err || !s) return err;
    if (tool === 'remove') return this.removeAt(s, x, y);
    if (!this.pay(this.toolCost(tool, s))) return 'CAVE.ERR_COST';
    if (tool === 'drill') s.drills.push({ id: s.nextId++, x, y, kind: ctx.vein!, lvl: 1 });
    else if (tool === 'rail') s.rails.push(key(x, y));
    else if (tool === 'post') s.posts.push({ id: s.nextId++, x, y, golem: null });
    this.layoutChanged();
    return null;
  }

  private removeAt(s: CaveState, x: number, y: number): string | null {
    const occ = this.occupied(s, x, y);
    if (occ === 'rail') {
      s.rails = s.rails.filter(k => k !== key(x, y));
      if (s.block && s.block.x === x && s.block.y === y) s.block = null;
      this.give(s.ore, 1);
    } else if (occ === 'drill') {
      const d = s.drills.find(v => v.x === x && v.y === y)!;
      s.drills = s.drills.filter(v => v !== d);
      delete s.frac['d' + d.id];
      this.give(s.ore, 5);   // se recupera la mitad de la mena
    } else if (occ === 'post') {
      const p = s.posts.find(v => v.x === x && v.y === y)!;
      if (p.golem) return 'CAVE.ERR_HAS_GOLEM';
      s.posts = s.posts.filter(v => v !== p);
      this.give(s.ore, 3);
    } else return 'CAVE.ERR_NOTHING';
    if (this.selected && this.selected.type !== 'hopper') this.selected = null;
    this.layoutChanged();
    return null;
  }

  private layoutChanged(): void {
    this.routes.clear();
    this.event$.next({ type: 'layout' });
    this.commit();
  }

  // ── Mejoras, gólems, tolva ─────────────────────────────────────────────────

  drill(id: number): CaveDrill | null { return this.state?.drills.find(d => d.id === id) ?? null; }
  post(id: number): CavePost | null { return this.state?.posts.find(p => p.id === id) ?? null; }

  upgradeDrill(id: number): boolean {
    const d = this.drill(id);
    if (!d || d.lvl >= DRILL_MAX_LVL || !this.pay(this.drillUpgradeCost(d))) return false;
    d.lvl++;
    this.commit();
    return true;
  }

  /** Menú de mejoras del cofre: capacidad, engranajes (+10 % de producción) e imán de geodas. */
  chestUpgrades(s = this.state): ChestUpgradeView[] {
    if (!s) return [];
    return (['cap', 'speed', 'luck'] as ChestUpgradeId[]).map(id => {
      const lvl = id === 'cap' ? s.storeLvl : s.up[id];
      const cost: CaveCost[] = id === 'cap' ? this.storeUpgradeCost(s)
        : id === 'speed' ? [{ name: s.ore, qty: 25 * (lvl + 1) }, { name: PLANK, qty: 3 }]
        : [{ name: s.ore, qty: 30 * (lvl + 1) }, ...(s.gem ? [{ name: s.gem, qty: 2 * (lvl + 1) }] : [])];
      return { id, icon: CHEST_UP_ICON[id], lvl, max: CHEST_UP_MAX[id], cost };
    });
  }

  upgradeChest(id: ChestUpgradeId): boolean {
    const s = this.state, u = this.chestUpgrades(s).find(v => v.id === id);
    if (!s || !u || u.lvl >= u.max || !this.pay(u.cost)) return false;
    if (id === 'cap') s.storeLvl++; else s.up[id]++;
    this.commit();
    return true;
  }
  /** Probabilidad de geoda por unidad, en %. */
  geodePct(s = this.state): number { return 100 * (GEODE_CHANCE + GEODE_LUCK_STEP * (s?.up?.luck ?? 0)); }

  upgradeStore(): boolean {
    const s = this.state;
    if (!s || s.storeLvl >= STORE_MAX_LVL || !this.pay(this.storeUpgradeCost(s))) return false;
    s.storeLvl++;
    this.commit();
    return true;
  }

  forgeGolem(postId: number, core: number): boolean {
    const s = this.state, p = this.post(postId);
    if (!s || !p || p.golem || !this.cores(s).includes(core) || !this.pay(this.golemCost(core))) return false;
    const used = new Set(s.posts.map(v => v.golem?.name));
    const free = GOLEM_NAMES.filter(n => !used.has(n));
    const pool = free.length ? free : GOLEM_NAMES;
    p.golem = { name: pool[Math.floor(Math.random() * pool.length)], core, lvl: 1, born: Date.now() };
    this.layoutChanged();
    return true;
  }

  upgradeGolem(postId: number): boolean {
    const g = this.post(postId)?.golem;
    if (!g || g.lvl >= GOLEM_MAX_LVL || !this.pay(this.golemUpgradeCost(g))) return false;
    g.lvl++;
    this.commit();
    return true;
  }

  /** Deshace el gólem (no devuelve nada): deja el puesto libre para forjar otro. */
  dismissGolem(postId: number): void {
    const s = this.state, p = this.post(postId);
    if (!s || !p?.golem) return;
    p.golem = null;
    delete s.frac['p' + p.id];
    this.layoutChanged();
  }

  /** Pasa todo lo de la tolva a la mochila. Devuelve cuántas unidades. */
  collect(): number {
    const s = this.state;
    if (!s) return 0;
    let n = 0;
    for (const [name, qty] of Object.entries(s.store)) { this.give(name, qty); n += qty; }
    s.store = {};
    if (n) { this.event$.next({ type: 'collected' }); this.commit(); }
    return n;
  }

  /** Abre una geoda: gemas del mapa (o un buen puñado de mena si la caverna no tiene gemas). */
  openGeode(): { name: string; qty: number } | null {
    const s = this.state;
    if (!s || s.geodes <= 0) return null;
    s.geodes--;
    const gem = !!s.gem && Math.random() < 0.7;
    const reward = gem ? { name: s.gem!, qty: 2 + Math.floor(Math.random() * 4) } : { name: s.ore, qty: 12 + Math.floor(Math.random() * 14) };
    this.give(reward.name, reward.qty);
    this.commit();
    return reward;
  }

  clearBlock(): void {
    const s = this.state;
    if (!s?.block) return;
    s.block = null;
    this.routes.clear();
    this.event$.next({ type: 'cleared' });
    this.commit();
  }

  select(sel: CaveSelection | null): void { this.zone.run(() => { this.selected = sel; this.changes$.next(); }); }

  // ── Producción por tiempo ──────────────────────────────────────────────────

  private tick(): void {
    const now = Date.now();
    let changed = false;
    for (const s of Object.values(this.caves)) changed = this.advance(s, now, s === this.state) || changed;
    if (changed) this.zone.run(() => this.changes$.next());
    if (changed && now % 20_000 < 1000) this.persist();
  }

  /** Suma lo producido desde `s.at`. `live` = el jugador está en esta caverna (derrumbes). */
  private advance(s: CaveState, now: number, live: boolean): boolean {
    const dt = Math.min(Math.max(0, now - s.at), OFFLINE_CAP_MS);
    const t0 = now - dt;
    s.at = now;
    if (dt <= 0) return false;
    let changed = false;

    // Derrumbe pendiente: con gólems se despeja solo.
    if (s.block && s.posts.some(p => p.golem) && now - s.block.at > BLOCK_GOLEM_CLEAR_MS) {
      s.block = null;
      if (live) { this.routes.clear(); this.event$.next({ type: 'cleared' }); }
      changed = true;
    }

    const cap = this.storeCap(s);
    let space = cap - this.storeTotal(s);
    const add = (id: string, name: string, units: number) => {
      const total = (s.frac[id] ?? 0) + units;
      const whole = Math.min(Math.floor(total), Math.max(0, space));
      // Con la tolva llena no se acumula trabajo: se pierde, como una vagoneta que no descarga.
      s.frac[id] = space > whole ? total - Math.floor(total) : 0;
      if (whole <= 0) return;
      s.store[name] = (s.store[name] ?? 0) + whole;
      space -= whole;
      changed = true;
      if (s.geodes < GEODE_MAX) {
        for (let i = 0, n = Math.min(whole, 200); i < n && s.geodes < GEODE_MAX; i++) {
          if (Math.random() < GEODE_CHANCE + GEODE_LUCK_STEP * (s.up?.luck ?? 0)) { s.geodes++; if (live) this.event$.next({ type: 'geode' }); }
        }
      }
    };

    const min = dt / 60_000;
    const active: { x: number; y: number }[][] = [];
    for (const d of s.drills) {
      const route = this.routeOf(d, s);
      if (!route) continue;
      active.push(route);
      add('d' + d.id, this.drillItem(d, s), this.drillRate(d, s) * min);
    }
    for (const p of s.posts) {
      const g = p.golem;
      if (!g) continue;
      const worked = this.workedMs(g, now) - this.workedMs(g, t0);
      if (worked > 0) add('p' + p.id, s.ore, this.golemRate(g, s) * worked / 60_000);
    }

    // Derrumbe nuevo: solo en vivo y con la tolva recibiendo.
    if (live && !s.block && active.length && dt < 5000 && Math.random() < BLOCK_CHANCE_PER_S * (dt / 1000)) {
      const route = active[Math.floor(Math.random() * active.length)];
      const t = route[Math.floor(Math.random() * route.length)];
      s.block = { x: t.x, y: t.y, at: now };
      this.routes.clear();
      this.event$.next({ type: 'block', x: t.x, y: t.y });
      changed = true;
    }
    return changed;
  }

  /** Milisegundos que ha trabajado un gólem desde que se forjó hasta `t`. */
  private workedMs(g: CaveGolem, t: number): number {
    const e = Math.max(0, t - g.born), cycle = GOLEM_WORK_MS + GOLEM_REST_MS;
    return Math.floor(e / cycle) * GOLEM_WORK_MS + Math.min(e % cycle, GOLEM_WORK_MS);
  }

  /** Solo admin/pruebas: provoca un derrumbe en una casilla con raíl. */
  debugBlock(x: number, y: number): void {
    const s = this.state;
    if (!s || !s.rails.includes(key(x, y))) return;
    s.block = { x, y, at: Date.now() };
    this.routes.clear();
    this.event$.next({ type: 'block', x, y });
    this.commit();
  }

  // ── Persistencia (local + cuenta) ──────────────────────────────────────────

  private commit(): void { this.persist(); this.zone.run(() => this.changes$.next()); }
  private persist(): void { this.storage.set(STORAGE_KEY, this.getSnapshot()); }

  private async load(): Promise<void> {
    try {
      const saved = (await this.storage.get(STORAGE_KEY)) as CaveWorksSnapshot | null;
      if (saved) this.apply(saved);
    } catch (e) { console.warn('[cave] no se pudo restaurar', e); }
  }

  private apply(snap: CaveWorksSnapshot): void {
    const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
    const caves: Record<string, CaveState> = {};
    for (const [id, raw] of Object.entries(snap?.caves ?? {})) {
      const r = raw as Partial<CaveState>;
      if (!r || typeof r.ore !== 'string' || !r.hopper) continue;
      caves[id] = {
        ore: r.ore, gem: r.gem ?? null, tier: Math.max(1, Math.floor(num(r.tier, 1))),
        hopper: { x: num(r.hopper.x), y: num(r.hopper.y) },
        drills: (r.drills ?? []).map(d => ({ id: num(d.id), x: num(d.x), y: num(d.y), kind: d.kind === 'gem' ? 'gem' : 'ore', lvl: Math.min(DRILL_MAX_LVL, Math.max(1, Math.floor(num(d.lvl, 1)))) })),
        rails: (r.rails ?? []).filter(k => typeof k === 'string'),
        posts: (r.posts ?? []).map(p => ({
          id: num(p.id), x: num(p.x), y: num(p.y),
          golem: p.golem ? { name: String(p.golem.name), core: Math.max(1, Math.floor(num(p.golem.core, 1))), lvl: Math.min(GOLEM_MAX_LVL, Math.max(1, Math.floor(num(p.golem.lvl, 1)))), born: Math.min(Date.now(), num(p.golem.born, Date.now())) } : null,
        })),
        store: Object.fromEntries(Object.entries(r.store ?? {}).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, Math.floor(num(v))])),
        storeLvl: Math.min(STORE_MAX_LVL, Math.max(0, Math.floor(num(r.storeLvl)))),
        up: { speed: Math.min(CHEST_UP_MAX.speed, Math.max(0, Math.floor(num(r.up?.speed)))), luck: Math.min(CHEST_UP_MAX.luck, Math.max(0, Math.floor(num(r.up?.luck)))) },
        geodes: Math.min(GEODE_MAX, Math.max(0, Math.floor(num(r.geodes)))),
        block: r.block ? { x: num(r.block.x), y: num(r.block.y), at: num(r.block.at, Date.now()) } : null,
        frac: {}, nextId: Math.max(1, Math.floor(num(r.nextId, 1))),
        // Un reloj adelantado no regala producción.
        at: Math.min(Date.now(), num(r.at, Date.now())),
      };
    }
    this.caves = caves;
    this.routes.clear();
  }

  getSnapshot(): CaveWorksSnapshot { return JSON.parse(JSON.stringify({ caves: this.caves })); }

  /** Lo de la nube manda (como la mesa de trabajo). */
  async restore(s: CaveWorksSnapshot | null | undefined, otherAccount = false): Promise<void> {
    await this.loadPromise;
    if (!s && otherAccount) s = { caves: {} };
    if (!s) return;
    const here = this.current$.value, live = here ? this.caves[here] : null;
    this.apply(s);
    // Si la restauración llega con el jugador ya dentro de una caverna sin estado guardado, se conserva el suyo.
    if (here && live && !this.caves[here]) this.caves[here] = live;
    this.event$.next({ type: 'layout' });
    this.commit();
  }
}
