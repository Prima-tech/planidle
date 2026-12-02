import { Injectable, NgZone, inject } from '@angular/core';
import { Subject, interval } from 'rxjs';
import { InventoryService } from './inventory.service';
import { StorageService } from './storage.service';
import { ITEM_CATALOG, hydrateItem } from '../physics/griddrops';
import { MINING_TIERS } from '../scenes/gamescene/harvest-config';

// ── Mina automática (idle con reinicio) ─────────────────────────────────────────
// La mina tiene MINEROS, que se van contratando uno tras otro con POLVO (la moneda propia de
// la mina). Cada minero es una barra que se llena: al llenarse da un golpe y suelta polvo. Con
// polvo se contrata al siguiente minero, se sube de nivel a los que hay y se compran las
// mejoras del capataz (ritmo, crítico, toque).
// Los mineros NO dan mena. La MENA se consigue al BAJAR DE PISO (el reinicio): con bastante
// polvo juntado en el piso se puede bajar; se pierden el polvo, los mineros y las mejoras del
// capataz, y a cambio se ganan FÓSILES (mejoras permanentes) y MENAS del tier del piso que se
// deja (piso N = tier N), que van directas a la mochila.
// Es de CUENTA (como la mesa de trabajo): global_data.account.mine.

/** Icono del polvo (ya existía en el pack de minería). */
export const MINE_DUST_ICON = 'assets/icon/resources/mining/polvo.png';
/** Tier más alto de mena que da la mina. */
const MAX_ORE_TIER = 8;

/** Un puesto de minero: lo que cuesta contratarlo y lo que rinde a nivel 1. */
export interface MinerDef { unlock: number; dust: number; hitS: number; levelCost: number; }
/** Arranque LENTO a propósito (lo pidió el usuario): el primero da 1 de polvo cada 6 s. Cada
 *  minero cuesta ~10× el anterior, rinde ~8× y golpea más despacio. */
export const MINERS: MinerDef[] = [
  { unlock: 0,           dust: 1,         hitS: 6,  levelCost: 15 },
  { unlock: 60,          dust: 6,         hitS: 9,  levelCost: 70 },
  { unlock: 700,         dust: 50,        hitS: 13, levelCost: 800 },
  { unlock: 8_000,       dust: 450,       hitS: 18, levelCost: 9_000 },
  { unlock: 100_000,     dust: 4_500,     hitS: 25, levelCost: 110_000 },
  { unlock: 1_200_000,   dust: 50_000,    hitS: 34, levelCost: 1_300_000 },
  { unlock: 15_000_000,  dust: 600_000,   hitS: 45, levelCost: 16_000_000 },
  { unlock: 200_000_000, dust: 8_000_000, hitS: 60, levelCost: 220_000_000 },
];
const LEVEL_GROWTH = 1.15;
/** Cada cuántos niveles se DOBLA el polvo de un minero. */
export const MINE_MILESTONE = 10;
const CRIT_MULT = 5;

/** Mejoras del capataz: valen para todos los mineros y se pierden al bajar de piso. */
export type MineUpgradeId = 'speed' | 'crit' | 'tap';
export interface MineUpgradeDef { id: MineUpgradeId; max: number; baseCost: number; growth: number; icon: string; }
export const MINE_UPGRADES: MineUpgradeDef[] = [
  { id: 'speed', max: 40, baseCost: 60,  growth: 1.32, icon: 'speedometer-outline' },  // golpes un 5 % más rápidos por nivel
  { id: 'crit',  max: 25, baseCost: 150, growth: 1.35, icon: 'flash-outline' },        // +2 % de golpe crítico (polvo ×5)
  { id: 'tap',   max: 15, baseCost: 40,  growth: 1.45, icon: 'hand-left-outline' },    // el toque a mano adelanta más
];

export type MinePermId = 'prod' | 'start' | 'ore' | 'fossil' | 'offline';
export interface MinePermDef {
  id: MinePermId;
  max: number;
  /** Fósiles que cuesta subir del nivel `lvl` al siguiente. */
  cost: (lvl: number) => number;
  icon: string;
}
export const MINE_PERMS: MinePermDef[] = [
  { id: 'prod',    max: 20, cost: l => 1 + l,     icon: 'trending-up-outline' },   // +50 % polvo por nivel
  { id: 'start',   max: 4,  cost: l => 3 + 3 * l, icon: 'people-outline' },        // empieza cada piso con un minero más
  { id: 'ore',     max: 10, cost: l => 2 + l,     icon: 'cube-outline' },          // +25 % menas al bajar por nivel
  { id: 'fossil',  max: 5,  cost: l => 2 + l,     icon: 'diamond-outline' },       // +10 % fósiles por nivel
  { id: 'offline', max: 6,  cost: l => 2 + l,     icon: 'moon-outline' },          // +2 h de polvo con el juego cerrado
];

export interface MinerState { lvl: number; prog: number; }
export interface MineSnapshot {
  /** Piso en el que se trabaja (1 = el primero). Se baja uno con cada reinicio. */
  dig: number;
  fossils: number;
  perm: Partial<Record<MinePermId, number>>;
  /** Un estado por puesto de MINERS. lvl 0 = sin contratar. */
  miners: MinerState[];
  up: Partial<Record<MineUpgradeId, number>>;
  /** Polvo en mano (se gasta). */
  dust: number;
  /** Polvo juntado en este piso (cuenta para bajar; no baja al gastar). */
  mined: number;
  /** Último instante contabilizado (ms). Lo que pasa con el juego cerrado se suma al volver. */
  at: number;
  /** Rocas rotas en la cantera (el panel del orco). No se pierde al bajar de piso. */
  rocks?: number;
}
/** Un golpe de minero (para los números que saltan en la ventana). */
export interface MineHit { miner: number; dust: number; crit: boolean; manual: boolean; }
/** Lo que da bajar de piso. */
export interface MineDigReward { fossils: number; ore: number; oreName: string; }

const STORAGE_KEY = 'mine_state_v1';
/** Cantera (MinePitComponent): segundos de producción de polvo que da una roca al romperse,
 *  probabilidad de roca de oro (premio ×5) y cada cuántas rocas sale el FILÓN (premio ×10). */
const ROCK_BONUS_S = 4;
export const GOLD_ROCK_CHANCE = 8;
export const ROCK_VEIN_EVERY = 10;
export type RockKind = 'normal' | 'gold' | 'vein';
const TICK_MS = 100;

/** Número corto de juego idle: 950 · 1,25K · 3,4M · 12B… */
export function mineFmt(v: number): string {
  if (!isFinite(v)) return '∞';
  const n = Math.floor(v);
  if (n < 1000) return String(n);
  const units = ['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  let u = -1, x = n;
  while (x >= 1000 && u < units.length - 1) { x /= 1000; u++; }
  return x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0).replace('.', ',') + units[u];
}

@Injectable({ providedIn: 'root' })
export class MineService {
  private storage = inject(StorageService);
  private inventory = inject(InventoryService);
  private zone = inject(NgZone);

  private s: MineSnapshot = this.fresh(1, 0, {});
  private loadPromise: Promise<void>;
  private ticks = 0;
  private dirty = false;
  /** Cambió algo que se ve (la ventana se repinta). Como mucho unas pocas veces por segundo. */
  readonly changes$ = new Subject<void>();
  /** Cada golpe (fuera de la zona de Angular: la ventana pinta los números a mano). */
  readonly hit$ = new Subject<MineHit>();
  /** Polvo juntado con el juego cerrado, para avisarlo al abrir la ventana (una vez). */
  private offline: { dust: number; hours: number } | null = null;

  constructor() {
    this.loadPromise = this.load();
    this.zone.runOutsideAngular(() => interval(TICK_MS).subscribe(() => this.tick()));
  }

  /** Piso recién empezado: el primer minero ya contratado (y los que regale «Cuadrilla»). */
  private fresh(dig: number, fossils: number, perm: MineSnapshot['perm']): MineSnapshot {
    const hired = 1 + (perm.start ?? 0);
    return {
      dig, fossils, perm,
      miners: MINERS.map((_, i) => ({ lvl: i < hired ? 1 : 0, prog: 0 })),
      up: {}, dust: 0, mined: 0, at: Date.now(),
    };
  }

  // ── Lectura ────────────────────────────────────────────────────────────────

  get dig(): number { return this.s.dig; }
  get fossils(): number { return this.s.fossils; }
  get dust(): number { return this.s.dust; }
  get mined(): number { return this.s.mined; }
  perm(id: MinePermId): number { return this.s.perm[id] ?? 0; }
  upLevel(id: MineUpgradeId): number { return this.s.up[id] ?? 0; }

  /** Mineros contratados (índices). */
  get hired(): number[] { return this.s.miners.map((m, i) => (m.lvl > 0 ? i : -1)).filter(i => i >= 0); }
  /** Siguiente puesto por contratar, o null si ya están todos. */
  get nextMiner(): number | null { const i = this.s.miners.findIndex(m => m.lvl <= 0); return i < 0 ? null : i; }
  minerLevel(i: number): number { return this.s.miners[i]?.lvl ?? 0; }

  /** Segundos que tarda un golpe del minero `i`. */
  hitS(i: number, speed = this.upLevel('speed')): number { return MINERS[i].hitS / (1 + 0.05 * speed); }
  /** Polvo de un golpe normal. Se dobla cada MINE_MILESTONE niveles. */
  dustPerHit(i: number, lvl = this.minerLevel(i)): number {
    return MINERS[i].dust * lvl * Math.pow(2, Math.floor(lvl / MINE_MILESTONE)) * (1 + 0.5 * this.perm('prod'));
  }
  critChance(lvl = this.upLevel('crit')): number { return Math.min(100, 2 * lvl); }
  /** Fracción de golpe que adelanta un toque del jugador. */
  tapBoost(lvl = this.upLevel('tap')): number { return Math.min(1, 0.25 + 0.05 * lvl); }
  /** Polvo medio por segundo de un minero (con críticos). */
  dustRate(i: number): number {
    if (this.minerLevel(i) <= 0) return 0;
    return (this.dustPerHit(i) * (1 + (this.critChance() / 100) * (CRIT_MULT - 1))) / this.hitS(i);
  }
  get totalDustRate(): number { return this.s.miners.reduce((n, _, i) => n + this.dustRate(i), 0); }
  /** Niveles que le faltan al minero para su siguiente ×2. */
  toMilestone(i: number): number { return MINE_MILESTONE - (this.minerLevel(i) % MINE_MILESTONE); }

  /** Fracción (0..1) del golpe en curso, para la barra (la ventana la interpola en cada fotograma). */
  liveProg(i: number): number {
    const m = this.s.miners[i];
    if (!m || m.lvl <= 0) return 0;
    return Math.min(1, m.prog + (Date.now() - this.s.at) / 1000 / this.hitS(i));
  }

  // ── Contratar y subir de nivel ─────────────────────────────────────────────

  canHire(i: number): boolean { return i === this.nextMiner && this.s.dust >= MINERS[i].unlock; }
  hire(i: number): boolean {
    if (!this.canHire(i)) return false;
    this.s.dust -= MINERS[i].unlock;
    this.s.miners[i] = { lvl: 1, prog: 0 };
    this.commit();
    return true;
  }

  /** Polvo que cuesta subir `count` niveles seguidos al minero `i`. */
  levelCost(i: number, count = 1): number {
    const first = MINERS[i].levelCost * Math.pow(LEVEL_GROWTH, this.minerLevel(i) - 1);
    return Math.ceil((first * (Math.pow(LEVEL_GROWTH, Math.max(1, count)) - 1)) / (LEVEL_GROWTH - 1));
  }
  /** Cuántos niveles seguidos se pueden pagar ahora (tope: `limit`). */
  levelsAffordable(i: number, limit = Infinity): number {
    if (this.minerLevel(i) <= 0) return 0;
    const first = MINERS[i].levelCost * Math.pow(LEVEL_GROWTH, this.minerLevel(i) - 1);
    const n = Math.floor(Math.log((this.s.dust * (LEVEL_GROWTH - 1)) / first + 1) / Math.log(LEVEL_GROWTH));
    return Math.max(0, Math.min(n, limit));
  }
  /** Sube hasta `count` niveles (los que alcance el polvo). Devuelve cuántos subió. */
  levelUp(i: number, count = 1): number {
    const n = this.levelsAffordable(i, count);
    if (n <= 0) return 0;
    this.s.dust -= this.levelCost(i, n);
    this.s.miners[i].lvl += n;
    this.commit();
    return n;
  }

  // ── Mejoras del capataz (se pierden al bajar de piso) ──────────────────────

  private def(id: MineUpgradeId): MineUpgradeDef { return MINE_UPGRADES.find(u => u.id === id)!; }
  isMaxed(id: MineUpgradeId): boolean { return this.upLevel(id) >= this.def(id).max; }
  upgradeCost(id: MineUpgradeId, count = 1): number {
    const d = this.def(id), l = this.upLevel(id);
    const n = Math.max(1, Math.min(count, d.max - l));
    return Math.ceil((d.baseCost * Math.pow(d.growth, l) * (Math.pow(d.growth, n) - 1)) / (d.growth - 1));
  }
  upgradesAffordable(id: MineUpgradeId, limit = Infinity): number {
    const d = this.def(id), l = this.upLevel(id);
    const n = Math.floor(Math.log((this.s.dust * (d.growth - 1)) / (d.baseCost * Math.pow(d.growth, l)) + 1) / Math.log(d.growth));
    return Math.max(0, Math.min(n, d.max - l, limit));
  }
  upgrade(id: MineUpgradeId, count = 1): number {
    const n = this.upgradesAffordable(id, count);
    if (n <= 0) return 0;
    this.s.dust -= this.upgradeCost(id, n);
    this.s.up[id] = this.upLevel(id) + n;
    this.commit();
    return n;
  }

  // ── Picar a mano ───────────────────────────────────────────────────────────

  /** Toque del jugador en un minero: le adelanta el golpe. */
  tap(i: number): void {
    const m = this.s.miners[i];
    if (!m || m.lvl <= 0) return;
    m.prog += this.tapBoost();
    if (m.prog >= 1) { m.prog -= 1; this.strike(i, true); this.dirty = true; }
  }

  /** Un golpe: polvo, con su tirada de crítico. */
  private strike(i: number, manual: boolean): void {
    const crit = Math.random() * 100 < this.critChance();
    const dust = this.dustPerHit(i) * (crit ? CRIT_MULT : 1);
    this.s.dust += dust;
    this.s.mined += dust;
    this.hit$.next({ miner: i, dust, crit, manual });
  }

  // ── Cantera: la roca que pica el orco ──────────────────────────────────────

  get rocks(): number { return this.s.rocks ?? 0; }
  /** Imagen de la roca del piso (la misma mena que da al bajar). */
  get rockImage(): string {
    const key = MINING_TIERS[Math.min(this.s.dig, MAX_ORE_TIER)].rockTexture.replace(/^rock_/, '');
    return `assets/sprites/map/skills/rocks/${key}_rock.png`;
  }
  /** Polvo que daría romper una roca ahora. */
  rockBonus(mult = 1): number { return Math.max(2, this.totalDustRate * ROCK_BONUS_S) * mult; }
  /** Se rompió una roca de la cantera: premio de polvo (×mult: 5 de oro, 10 el filón). Devuelve lo ganado. */
  breakRock(mult = 1): number {
    const bonus = this.rockBonus(mult);
    this.s.dust += bonus;
    this.s.mined += bonus;
    this.s.rocks = this.rocks + 1;
    this.commit();
    return bonus;
  }

  // ── Bajar de piso (el reinicio): da fósiles y MENAS ────────────────────────

  /** Polvo que hay que juntar en este piso para poder bajar. */
  get digNeed(): number { return Math.round(3000 * Math.pow(7, this.s.dig - 1)); }
  get canDig(): boolean { return this.s.mined >= this.digNeed; }
  /** Nombre (catálogo) de la mena del piso actual: el piso N da el tier N (tope: el último tier). */
  get oreName(): string { return MINING_TIERS[Math.min(this.s.dig, MAX_ORE_TIER)].dropName; }
  get oreEntry() { return ITEM_CATALOG.find(e => e.name === this.oreName); }
  /** Lo que daría bajar con `mined` de polvo juntado (por defecto, lo de ahora o el mínimo).
   *  Crece con el LOGARITMO: el polvo sube exponencialmente y con otra curva se dispararía. */
  reward(mined = Math.max(this.s.mined, this.digNeed)): MineDigReward {
    const k = 1 + Math.log10(Math.max(1, mined / this.digNeed));
    return {
      fossils: Math.max(1, Math.floor((1 + this.s.dig) * k * (1 + 0.1 * this.perm('fossil')))),
      ore: Math.max(1, Math.floor(20 * (2 * k - 1) * (1 + 0.25 * this.perm('ore')))),
      oreName: this.oreName,
    };
  }

  /** Baja un piso. Devuelve lo ganado, o null si aún no se puede. */
  digDeeper(): MineDigReward | null {
    if (!this.canDig) return null;
    const r = this.reward(this.s.mined);
    const entry = this.oreEntry;
    // La mena va directa a la mochila, en un solo montón (al suelo si no cabe).
    if (entry) this.inventory.addOrDropToWorld(hydrateItem({ id: this.inventory.generateId(), name: entry.name, sum: r.ore }));
    const rocks = this.s.rocks;
    this.s = this.fresh(this.s.dig + 1, this.s.fossils + r.fossils, this.s.perm);
    this.s.rocks = rocks;
    this.commit();
    return r;
  }

  // ── Mejoras permanentes (fósiles) ──────────────────────────────────────────

  permDef(id: MinePermId): MinePermDef { return MINE_PERMS.find(p => p.id === id)!; }
  permCost(id: MinePermId): number { return this.permDef(id).cost(this.perm(id)); }
  permMaxed(id: MinePermId): boolean { return this.perm(id) >= this.permDef(id).max; }
  canBuyPerm(id: MinePermId): boolean { return !this.permMaxed(id) && this.s.fossils >= this.permCost(id); }
  buyPerm(id: MinePermId): boolean {
    if (!this.canBuyPerm(id)) return false;
    this.s.fossils -= this.permCost(id);
    this.s.perm[id] = this.perm(id) + 1;
    // «Cuadrilla» contrata ya al siguiente minero del piso en curso.
    if (id === 'start') { const n = this.nextMiner; if (n !== null) this.s.miners[n] = { lvl: 1, prog: 0 }; }
    this.commit();
    return true;
  }
  /** Horas de polvo que se acumulan con el juego cerrado. */
  get offlineHours(): number { return 8 + 2 * this.perm('offline'); }

  // ── Tiempo ─────────────────────────────────────────────────────────────────

  /** Avanza hasta ahora. Con el juego abierto, golpe a golpe (números que saltan); un salto
   *  grande (juego cerrado, pestaña dormida) se resuelve de una vez con la media. */
  private advance(now = Date.now()): void {
    const dt = Math.max(0, now - this.s.at) / 1000;
    this.s.at = now;
    if (dt <= 0) return;
    if (dt > 5) {
      const secs = Math.min(dt, this.offlineHours * 3600);
      const dust = this.totalDustRate * secs;
      this.s.dust += dust;
      this.s.mined += dust;
      this.dirty = true;
      if (dt > 60 && dust >= 1) this.offline = { dust: (this.offline?.dust ?? 0) + dust, hours: (this.offline?.hours ?? 0) + secs / 3600 };
      return;
    }
    this.s.miners.forEach((m, i) => {
      if (m.lvl <= 0) return;
      m.prog += dt / this.hitS(i);
      let guard = 0;
      while (m.prog >= 1 && guard++ < 200) { m.prog -= 1; this.strike(i, false); this.dirty = true; }
    });
  }

  /** Lo juntado con el juego cerrado; al leerlo se olvida. */
  takeOffline(): { dust: number; hours: number } | null { const o = this.offline; this.offline = null; return o; }

  private tick(): void {
    this.advance();
    this.ticks++;
    // La ventana se repinta como mucho ~3 veces por segundo (las barras van aparte, por fotograma).
    if (this.dirty && this.ticks % 3 === 0) { this.dirty = false; this.zone.run(() => this.changes$.next()); }
    if (this.ticks % 300 === 0) this.persist();
  }

  // ── Persistencia (local + cuenta) ──────────────────────────────────────────

  private commit(): void { this.persist(); this.changes$.next(); }
  private persist(): void { this.storage.set(STORAGE_KEY, this.getSnapshot()); }

  private async load(): Promise<void> {
    try {
      const saved = (await this.storage.get(STORAGE_KEY)) as MineSnapshot | null;
      if (saved) this.apply(saved);
    } catch (e) { console.warn('[mine] no se pudo restaurar', e); }
  }

  /** Acepta también guardados de versiones anteriores de la mina (por pisos con almacén):
   *  conserva piso, fósiles y las mejoras permanentes que sigan existiendo. */
  private apply(s: Partial<MineSnapshot>): void {
    const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? Math.max(0, v) : d);
    const perm: MineSnapshot['perm'] = {};
    for (const p of MINE_PERMS) { const v = Math.floor(num((s.perm as any)?.[p.id])); if (v > 0) perm[p.id] = Math.min(v, p.max); }
    const base = this.fresh(Math.max(1, Math.floor(num(s.dig, 1))), Math.floor(num(s.fossils)), perm);
    if (Array.isArray(s.miners)) {
      base.miners = base.miners.map((m, i) => {
        const o = s.miners![i];
        return o ? { lvl: Math.max(m.lvl, Math.floor(num(o.lvl))), prog: Math.min(1, num(o.prog)) } : m;
      });
      // Los mineros se contratan en orden: sin huecos.
      const firstGap = base.miners.findIndex(m => m.lvl <= 0);
      if (firstGap >= 0) base.miners.forEach((m, i) => { if (i > firstGap) m.lvl = 0; });
      for (const u of MINE_UPGRADES) { const v = Math.floor(num((s.up as any)?.[u.id])); if (v > 0) base.up[u.id] = Math.min(v, u.max); }
      base.dust = num(s.dust);
      base.mined = num(s.mined);
      // Un reloj adelantado no regala producción: nunca más tarde que ahora.
      base.at = Math.min(Date.now(), num(s.at, Date.now()));
    }
    base.rocks = Math.floor(num(s.rocks));
    this.s = base;
    this.advance();
  }

  getSnapshot(): MineSnapshot {
    return { ...this.s, perm: { ...this.s.perm }, up: { ...this.s.up }, miners: this.s.miners.map(m => ({ ...m })) };
  }

  /** Lo de la nube manda (como la mesa de trabajo). */
  async restore(s: MineSnapshot | null | undefined, otherAccount = false): Promise<void> {
    await this.loadPromise;
    // El dispositivo venía de OTRA cuenta y esta no tiene mina guardada: empieza de cero.
    if (!s && otherAccount) s = this.fresh(1, 0, {});
    if (!s) return;
    this.apply(s);
    this.commit();
  }
}
