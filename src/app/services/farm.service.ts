import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { InventoryItem, InventoryService } from './inventory.service';
import { PlayerStateService } from './player-state.service';
import { GatheringSkillsService } from './gathering-skills.service';
import { CityBuildService } from './city-build.service';
import { farmAnimalPrice } from './farm-config';
import {
  CROPS, CROP_BY_ID, CropDef, CropId, PLOT_UNLOCKS, PRODUCTS, PRODUCT_CAP_PER_ANIMAL, ProductDef, ProductId,
  WATER_CUT, cropIcon, seedIcon,
} from './farm-config';

/** Una parcela sembrada. Los tiempos son de reloj real (crece también sin jugar). */
export interface PlotState {
  crop: CropId;
  plantedAt: number;   // ms (Date.now) de la siembra
  growMs: number;      // duración total (se acorta al regar)
  watered?: boolean;
}

export interface FarmSnapshot {
  /** Siembra de cada tierra de labranza construida (id del edificio → parcela). */
  beds?: Record<string, PlotState>;
  /** Animales del corral por tipo (id de FARM_ANIMALS → cantidad). */
  animals?: Record<string, number>;
  /** Productos acumulados en el corral (sin recoger) y fracción en curso. */
  products?: Record<string, number>;
  /** Última vez (ms) que se contó la producción. */
  productsAt?: number;
}

/** Máximo de animales en el corral (rendimiento: cada uno es un sprite que pasea). */
export const MAX_FARM_ANIMALS = 40;

/** Lo que la escena/ventana necesitan para pintar una parcela. */
export interface PlotView {
  index: number;
  /** id del edificio «tierra de labranza». */
  bedId: string;
  unlocked: boolean;
  /** Nivel de Agricultura que la desbloquea (si está bloqueada). */
  unlockLevel: number;
  state: PlotState | null;
  crop: CropDef | null;
  /** 0..1 */
  progress: number;
  ready: boolean;
  remainingS: number;
}

/**
 * Huerto y corral del personaje (skill de Agricultura). Estado por PERSONAJE: viaja en el
 * GameSnapshot (`farm`). Las parcelas son las TIERRAS DE LABRANZA construidas en Asgard
 * (Construir → Granja); como las construcciones son de cuenta, cada personaje tiene su
 * propia siembra en ellas. La EXP y el nivel son la skill 'farming' de GatheringSkillsService.
 */
@Injectable({ providedIn: 'root' })
export class FarmService {
  private inventory = inject(InventoryService);
  private playerState = inject(PlayerStateService);
  private skills = inject(GatheringSkillsService);
  private cityBuild = inject(CityBuildService);

  /** Siembra por id de tierra de labranza. */
  private beds: Record<string, PlotState> = {};
  /** Tierras de labranza construidas (ids, en orden de construcción). */
  private bedIds: string[] = [];

  /** Cualquier cambio de parcelas → auto-save y refresco de la escena/ventana. */
  readonly changes$ = new Subject<void>();
  /** Estado para la UI (emite en cada cambio de siembra o de tierras). */
  readonly plots$ = new BehaviorSubject<number>(0);
  /** Cosecha hecha (la escena pinta el «+N Tomate» sobre la parcela). */
  readonly harvested$ = new Subject<{ bedId: string; crop: CropDef; qty: number; xp: number }>();

  readonly crops = CROPS;
  readonly products = PRODUCTS;
  /** Oro actual (cacheado de playerState.coins$). */
  coins = 0;

  constructor() {
    this.playerState.coins$.subscribe(c => this.coins = c);
    // Cuántas tierras de labranza se pueden construir: según el nivel de Agricultura.
    this.cityBuild.limitProviders['farmland'] = () => this.unlockedPlots();
  }

  /** La escena de Asgard pasa las tierras de labranza construidas (ids, en orden) al
   *  cargar y cada vez que se construye/borra/mueve una. Si se borra una sembrada, su
   *  siembra se pierde. */
  setBeds(ids: string[]): void {
    const same = ids.length === this.bedIds.length && ids.every((id, i) => id === this.bedIds[i]);
    if (same) return;
    this.bedIds = [...ids];
    let dropped = false;
    for (const id of Object.keys(this.beds)) if (!ids.includes(id)) { delete this.beds[id]; dropped = true; }
    this.plots$.next(this.plots$.value + 1);
    if (dropped) this.changes$.next();
  }

  // ── Nivel y parcelas ──────────────────────────────────────────────────────

  get level(): number { return this.skills.progress('farming').level; }

  /** Parcelas que se pueden usar (y construir) con el nivel de Agricultura. */
  unlockedPlots(level = this.level): number {
    let n = 0;
    for (const u of PLOT_UNLOCKS) if (level >= u.level) n = u.plots;
    return n;
  }

  /** Nivel que desbloquea la parcela `index`. */
  unlockLevelOf(index: number): number {
    return PLOT_UNLOCKS.find(u => index < u.plots)?.level ?? PLOT_UNLOCKS[PLOT_UNLOCKS.length - 1].level;
  }

  get bedCount(): number { return this.bedIds.length; }

  view(index: number, now = Date.now()): PlotView {
    const bedId = this.bedIds[index];
    const state = this.beds[bedId] ?? null;
    const crop = state ? CROP_BY_ID[state.crop] ?? null : null;
    const elapsed = state ? now - state.plantedAt : 0;
    const progress = state ? Math.min(1, Math.max(0, elapsed / state.growMs)) : 0;
    return {
      index, bedId,
      unlocked: index < this.unlockedPlots(),
      unlockLevel: this.unlockLevelOf(index),
      state, crop, progress,
      ready: !!state && progress >= 1,
      remainingS: state ? Math.max(0, Math.ceil((state.growMs - elapsed) / 1000)) : 0,
    };
  }

  views(now = Date.now()): PlotView[] {
    return this.bedIds.map((_, i) => this.view(i, now));
  }

  viewOfBed(bedId: string, now = Date.now()): PlotView | null {
    const i = this.bedIds.indexOf(bedId);
    return i >= 0 ? this.view(i, now) : null;
  }

  readyCount(now = Date.now()): number {
    return this.views(now).filter(v => v.unlocked && v.ready).length;
  }

  // ── Semillas ──────────────────────────────────────────────────────────────

  seedsOf(crop: CropDef): number { return this.inventory.countByName(crop.seed); }
  canUseCrop(crop: CropDef): boolean { return this.level >= crop.level; }

  canBuy(crop: CropDef, qty = 1): boolean {
    return this.canUseCrop(crop) && this.coins >= crop.seedPrice * qty
      && this.inventory.hasSpaceFor({ name: crop.seed, mergeable: true });
  }

  /** Compra semillas con oro → al inventario. */
  buySeeds(crop: CropDef, qty = 1): boolean {
    if (!this.canBuy(crop, qty)) return false;
    this.playerState.addCoins(-crop.seedPrice * qty);
    this.inventory.addDroppedItem(this.makeItem(crop.seed, seedIcon(crop.id), 'Semilla', qty));
    return true;
  }

  // ── Plantar / regar / cosechar ────────────────────────────────────────────

  canPlant(index: number, crop: CropDef): boolean {
    const id = this.bedIds[index];
    return !!id && index < this.unlockedPlots() && !this.beds[id]
      && this.canUseCrop(crop) && this.seedsOf(crop) > 0;
  }

  plant(index: number, crop: CropDef): boolean {
    if (!this.canPlant(index, crop)) return false;
    if (!this.inventory.consumeByName(crop.seed, 1)) return false;
    this.beds[this.bedIds[index]] = { crop: crop.id, plantedAt: Date.now(), growMs: crop.growS * 1000 };
    this.emit();
    return true;
  }

  /** Planta la misma semilla en todas las parcelas libres que pueda. Devuelve cuántas. */
  plantAll(crop: CropDef): number {
    let n = 0;
    for (let i = 0; i < Math.min(this.unlockedPlots(), this.bedIds.length); i++) if (this.plant(i, crop)) n++;
    return n;
  }

  canWater(index: number): boolean {
    const v = this.view(index);
    return !!v.state && !v.ready && !v.state.watered;
  }

  /** Regar: quita un 25% del tiempo que le queda (una vez por siembra). */
  water(index: number): boolean {
    if (!this.canWater(index)) return false;
    const p = this.beds[this.bedIds[index]];
    const remaining = Math.max(0, p.plantedAt + p.growMs - Date.now());
    p.growMs -= Math.floor(remaining * WATER_CUT);
    p.watered = true;
    this.emit();
    return true;
  }

  harvest(index: number): number {
    const v = this.view(index);
    if (!v.unlocked || !v.ready || !v.crop) return 0;
    const crop = v.crop;
    const qty = crop.min + Math.floor(Math.random() * (crop.max - crop.min + 1));
    this.inventory.addOrDropToWorld(this.makeItem(crop.name, cropIcon(crop.id), 'Cultivo', qty));
    this.skills.addXp('farming', crop.xp);
    delete this.beds[v.bedId];
    this.harvested$.next({ bedId: v.bedId, crop, qty, xp: crop.xp });
    this.emit();
    return qty;
  }

  harvestAll(): number {
    let n = 0;
    for (let i = 0; i < this.bedIds.length; i++) if (this.harvest(i) > 0) n++;
    return n;
  }

  private makeItem(name: string, icon: string, category: string, qty: number): InventoryItem {
    return {
      id: this.inventory.generateId(),
      name, icon, category,
      mergeable: true, sum: qty, order: 6,
    };
  }

  private emit(): void {
    this.plots$.next(this.plots$.value + 1);
    this.changes$.next();
  }

  // ── Animales de granja (menú Granja de la botonera) ───────────────────────

  /** Cuántos animales de cada tipo (id de FARM_ANIMALS) tiene el personaje. */
  private animals: Record<string, number> = {};
  readonly animals$ = new BehaviorSubject<Record<string, number>>({});

  animalCount(id: string): number { return this.animals[id] ?? 0; }
  get totalAnimals(): number { return Object.values(this.animals).reduce((a, b) => a + b, 0); }
  canAddAnimal(): boolean { return this.totalAnimals < MAX_FARM_ANIMALS; }

  priceOf(id: string): number { return farmAnimalPrice(id); }
  sellPriceOf(id: string): number { return Math.floor(farmAnimalPrice(id) / 2); }
  canBuyAnimal(id: string): boolean { return this.canAddAnimal() && this.coins >= this.priceOf(id); }

  /** Compra un animal en el establo (oro) → al corral. */
  buyAnimal(id: string): boolean {
    if (!this.canBuyAnimal(id)) return false;
    this.playerState.addCoins(-this.priceOf(id));
    return this.addAnimal(id);
  }

  /** Vende un animal de ese tipo por la mitad de su precio. */
  sellAnimal(id: string): boolean {
    if (!this.removeAnimal(id)) return false;
    this.playerState.addCoins(this.sellPriceOf(id));
    return true;
  }

  /** Mete un animal en el corral (sin cobrar: lo usa buyAnimal y el admin). */
  addAnimal(id: string): boolean {
    if (!this.canAddAnimal()) return false;
    this.settleProducts();
    this.animals[id] = this.animalCount(id) + 1;
    this.emitAnimals();
    return true;
  }

  /** Quita un animal de ese tipo del corral (sin pagar: lo usa sellAnimal). */
  removeAnimal(id: string): boolean {
    const n = this.animalCount(id);
    if (n <= 0) return false;
    this.settleProducts();
    if (n === 1) delete this.animals[id]; else this.animals[id] = n - 1;
    this.emitAnimals();
    return true;
  }

  private emitAnimals(): void {
    this.animals$.next({ ...this.animals });
    this.changes$.next();
  }

  // ── Productos (huevos, leche) ─────────────────────────────────────────────

  /** Acumulado por producto (con decimales: la parte entera es lo recogible). */
  private stock: Record<string, number> = {};
  private stockAt = Date.now();

  /** Animales que producen `p` ahora mismo. */
  producers(p: ProductDef): number {
    return p.animals.reduce((n, id) => n + this.animalCount(id), 0);
  }

  /** Cuenta lo producido desde la última vez (antes de cambiar animales o recoger). */
  private settleProducts(now = Date.now()): void {
    const mins = Math.max(0, now - this.stockAt) / 60000;
    for (const p of PRODUCTS) {
      const n = this.producers(p);
      const cap = n * PRODUCT_CAP_PER_ANIMAL;
      const cur = this.stock[p.id] ?? 0;
      this.stock[p.id] = n > 0 ? Math.min(cap, cur + (mins / p.everyMin) * n) : cur;
    }
    this.stockAt = now;
  }

  /** Unidades listas para recoger de un producto. */
  ready(p: ProductDef, now = Date.now()): number {
    this.settleProducts(now);
    return Math.floor(this.stock[p.id] ?? 0);
  }

  /** Recoge un producto (o todos) al inventario. Devuelve cuántas unidades. */
  collect(id?: ProductId): number {
    this.settleProducts();
    let total = 0;
    for (const p of PRODUCTS) {
      if (id && p.id !== id) continue;
      const n = Math.floor(this.stock[p.id] ?? 0);
      if (n <= 0) continue;
      this.inventory.addOrDropToWorld(this.makeItem(p.name, p.icon, 'Producto', n));
      this.stock[p.id] -= n;
      total += n;
    }
    if (total) this.changes$.next();
    return total;
  }

  // ── Ciclo de vida (SaveService) ───────────────────────────────────────────

  restoreFromSnapshot(snap: FarmSnapshot | null | undefined): void {
    this.beds = {};
    for (const [id, p] of Object.entries(snap?.beds ?? {})) if (p && CROP_BY_ID[p.crop]) this.beds[id] = { ...p };
    this.animals = {};
    for (const [id, n] of Object.entries(snap?.animals ?? {})) if (n > 0) this.animals[id] = Math.floor(n);
    this.stock = { ...(snap?.products ?? {}) };
    this.stockAt = snap?.productsAt ?? Date.now();
    this.animals$.next({ ...this.animals });
    this.plots$.next(this.plots$.value + 1);
  }

  getSnapshot(): FarmSnapshot {
    this.settleProducts();
    return {
      beds: Object.fromEntries(Object.entries(this.beds).map(([k, v]) => [k, { ...v }])),
      animals: { ...this.animals },
      products: { ...this.stock },
      productsAt: this.stockAt,
    };
  }

  clearAll(): void {
    this.beds = {};
    this.animals = {};
    this.stock = {};
    this.stockAt = Date.now();
    this.animals$.next({});
    this.emit();
  }
}
