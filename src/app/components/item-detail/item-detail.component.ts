import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { CityBuildService } from 'src/app/services/city-build.service';
import { InventoryItem } from 'src/app/services/inventory.service';
import { itemDescription } from 'src/app/physics/griddrops';
import { BAG_SLOTS_BY_NAME } from 'src/app/services/inventory-unlock.service';
import { PET_MAX_LEVEL, petExpNeeded, petPickupRange } from 'src/app/pnj/pet/pet-config';

/** Etiquetas i18n por stat. Exportado para que la tienda (build-shop) muestre el
 *  mismo detalle de stats que el inventario. */
export const STAT_LABELS: Record<string, string> = {
  damage:        'ITEM_STAT.DAMAGE',
  damagePercent: 'ITEM_STAT.DAMAGE_PERCENT',
  magicDamage:   'ITEM_STAT.MAGIC_DAMAGE',
  magicDamagePercent: 'ITEM_STAT.MAGIC_DAMAGE_PERCENT',
  hp:            'ITEM_STAT.HP',
  hpPercent:     'ITEM_STAT.HP_PERCENT',
  healing:  'ITEM_STAT.HEALING',
  defense:  'ITEM_STAT.DEFENSE',
  speed:    'ITEM_STAT.SPEED',
  critical: 'ITEM_STAT.CRITICAL',
  stamina:  'ITEM_STAT.STAMINA',
  miningPower:           'ITEM_STAT.MINING_POWER',
  miningEfficiency:      'ITEM_STAT.MINING_EFFICIENCY',
  woodcuttingPower:      'ITEM_STAT.WOODCUTTING_POWER',
  woodcuttingEfficiency: 'ITEM_STAT.WOODCUTTING_EFFICIENCY',
  inventorySlots:        'INVENTORY.BAG_SLOTS',
};

/** Stats que se muestran como porcentaje (sufijo '%'). */
export function isPercentStat(key: string): boolean {
  return key === 'damagePercent' || key === 'hpPercent' || key === 'magicDamagePercent';
}

@Component({
  selector: 'app-item-detail',
  templateUrl: './item-detail.component.html',
  styleUrls: ['./item-detail.component.scss'],
  standalone: false,
})
export class ItemDetailComponent {
  @Input() item: InventoryItem | null = null;
  @Input() panelStyle: { [key: string]: string } = {};
  /** Lado por el que sale la flechita que apunta a la casilla (null = sin flecha). */
  @Input() arrowSide: 'left' | 'right' | null = null;
  /** Altura (px desde arriba del panel) a la que apunta la flechita. */
  @Input() arrowY = 22;
  /** Objeto equipado en el hueco equivalente: el bocadillo muestra la diferencia por stat. */
  @Input() deltaAgainst?: InventoryItem | null;
  /** Ítem con el que comparar (el seleccionado en el inventario). Activa los deltas. */
  @Input() compareWith?: InventoryItem | null;
  /** true → muestra el botón "Usar" para consumibles (solo desde el inventario). */
  @Input() canUse = false;
  /** true → botón "Equipar" en la propia ficha (herramientas, sin comparador). */
  @Input() canEquip = false;
  /** true → la guía resalta ese botón "Equipar" (misión de equipar en curso). */
  @Input() guideEquip = false;
  /** Emite al pulsar "Equipar" (solo en modo comparador). */
  @Output() equip = new EventEmitter<void>();
  /** Emite al pulsar "Usar" (consumibles). */
  @Output() use = new EventEmitter<void>();
  /** Emite al pulsar "Aprender" (recetas de construcción). */
  @Output() learn = new EventEmitter<void>();

  private cityBuild = inject(CityBuildService);
  private translate = inject(TranslateService);

  /** Descripción del item: dato ESTÁTICO del catálogo de la app (no se guarda en el
   *  save ni se sincroniza). Se resuelve por nombre; fallback al valor guardado para
   *  items antiguos/mock que no estén en el catálogo. */
  get description(): string {
    if (!this.item) return '';
    return itemDescription(this.item.name) ?? this.item.description ?? '';
  }

  /** Consumible: cualquier item con curación (poción de vida). */
  get consumable(): boolean {
    return !!this.item?.stats?.['healing'];
  }

  /** Receta de construcción: al aprenderla desbloquea un construible del panel
   *  Construir de Asgard. El item se gasta al aprenderla. */
  get isRecipe(): boolean {
    return !!this.item?.teachesBuild;
  }

  /** ¿Esta receta ya está aprendida? (entonces el botón se desactiva). */
  get recipeLearned(): boolean {
    return this.isRecipe && this.cityBuild.isLearned(this.item!.teachesBuild!);
  }

  /** Mascota: tiene petId. Muestra el bloque de nivel propio. */
  get isPet(): boolean {
    return !!this.item?.petId;
  }

  /** Nombre del personaje al que está vinculada la mascota (vacío si no lo está). */
  get boundCharName(): string {
    return this.item?.boundCharName ?? '';
  }

  /** Nivel actual de la mascota (1 por defecto). */
  get petLevel(): number {
    return this.item?.petLevel ?? 1;
  }

  readonly petMaxLevel = PET_MAX_LEVEL;

  get petIsMaxLevel(): boolean {
    return this.petLevel >= this.petMaxLevel;
  }

  /** Exp acumulada hacia el siguiente nivel. */
  get petExp(): number {
    return this.item?.petExp ?? 0;
  }

  /** Exp necesaria para el siguiente nivel (0 si ya está al máximo). */
  get petExpNeeded(): number {
    return this.petIsMaxLevel ? 0 : petExpNeeded(this.petLevel);
  }

  /** Rango de recogida actual de la mascota (px) según su nivel. */
  get petPickupRange(): number {
    return petPickupRange(this.petLevel);
  }

  /** Progreso 0..1 de la barra de exp (lleno al nivel máximo). */
  get petExpRatio(): number {
    if (this.petIsMaxLevel) return 1;
    const need = this.petExpNeeded;
    return need > 0 ? Math.min(1, this.petExp / need) : 0;
  }

  statLabel(key: string): string {
    return STAT_LABELS[key] ?? key;
  }

  /** Stats que representan un porcentaje → se muestran con sufijo '%'. */
  isPercentStat(key: string): boolean {
    return isPercentStat(key);
  }

  /** Diferencia del ítem nuevo (compareWith) respecto a este, para un stat. */
  statDelta(key: string): number {
    return (this.compareWith?.stats?.[key] ?? 0) - (this.item?.stats?.[key] ?? 0);
  }

  private slotsOf(it: InventoryItem | null | undefined): number {
    if (!it) return 0;
    return it.inventorySlots ?? BAG_SLOTS_BY_NAME[it.name] ?? 0;
  }

  /** Huecos de inventario que añade una mochila (con fallback por nombre para saves antiguos). */
  get bagSlots(): number {
    return this.slotsOf(this.item);
  }

  /** Diferencia de huecos del ítem nuevo respecto a este. */
  get bagSlotsDelta(): number {
    return this.slotsOf(this.compareWith) - this.slotsOf(this.item);
  }

  // ── Rareza ──
  rarityOf(it: InventoryItem | null | undefined): string { return it?.rarity || 'common'; }
  rarityKey(it: InventoryItem | null | undefined): string { return 'BUILD.RARITY_' + this.rarityOf(it).toUpperCase(); }

  // ── Filas de stats ──

  /** Stats numéricos de un objeto (incluye los huecos de mochila como un stat más). */
  private statsOf(it: InventoryItem | null | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(it?.stats ?? {})) if (typeof v === 'number') out[k] = v;
    const bag = this.slotsOf(it);
    if (bag > 0) out['inventorySlots'] = bag;
    return out;
  }

  private fmt(key: string, v: number, sign = false): string {
    const n = Math.round(v * 10) / 10;
    return (sign && n > 0 ? '+' : '') + n + (isPercentStat(key) ? '%' : '');
  }

  /** Bocadillo: una fila por stat con su valor y la diferencia contra lo equipado. */
  get tipRows(): { labelKey: string; valueLabel: string; delta: number | null; deltaLabel: string }[] {
    const mine = this.statsOf(this.item);
    const ref = this.deltaAgainst ? this.statsOf(this.deltaAgainst) : null;
    return Object.entries(mine).map(([k, v]) => {
      const delta = ref ? v - (ref[k] ?? 0) : null;
      return {
        labelKey: this.statLabel(k),
        valueLabel: (k === 'inventorySlots' ? '+' : '') + this.fmt(k, v),
        delta,
        deltaLabel: delta === null ? '' : this.fmt(k, Math.abs(delta)),
      };
    });
  }

  /** Duelo: unión de stats de lo equipado (item) y lo nuevo (compareWith), con barras
   *  escaladas al mayor de los dos. */
  get duelRows(): { key: string; labelKey: string; oldLabel: string; newLabel: string; oldPct: number; newPct: number; delta: number }[] {
    const a = this.statsOf(this.item), b = this.statsOf(this.compareWith);
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
    return keys.map(k => {
      const o = a[k] ?? 0, n = b[k] ?? 0, max = Math.max(Math.abs(o), Math.abs(n)) || 1;
      return {
        key: k,
        labelKey: this.statLabel(k),
        oldLabel: this.fmt(k, o), newLabel: this.fmt(k, n),
        oldPct: Math.abs(o) / max * 100, newPct: Math.abs(n) / max * 100,
        delta: n - o,
      };
    });
  }

  /** Veredicto del duelo: mejora, empeora, mixto o igual (con el stat que más cambia). */
  get verdict(): { kind: 'up' | 'down' | 'mixed' | 'same'; key: string; params: Record<string, string> } {
    const rows = this.duelRows;
    const best = rows.filter(r => r.delta > 0).sort((x, y) => y.delta - x.delta)[0];
    const worst = rows.filter(r => r.delta < 0).sort((x, y) => x.delta - y.delta)[0];
    const name = (r: { labelKey: string }) => this.translate.instant(r.labelKey);
    if (best && worst) return { kind: 'mixed', key: 'ITEM_DETAIL.VERDICT_MIXED', params: { up: name(best), down: name(worst) } };
    if (best) return { kind: 'up', key: 'ITEM_DETAIL.VERDICT_UP', params: { stat: name(best), v: this.fmt(best.key, best.delta, true) } };
    if (worst) return { kind: 'down', key: 'ITEM_DETAIL.VERDICT_DOWN', params: { stat: name(worst), v: this.fmt(worst.key, worst.delta, true) } };
    return { kind: 'same', key: 'ITEM_DETAIL.VERDICT_SAME', params: {} };
  }

  getSheetPos(frame: number = 0, cols: number = 12, frameSize: number = 32, contentSize?: number): string {
    const cs    = contentSize ?? frameSize;
    const scale = 32 / cs;
    const col   = frame % cols;
    const row   = Math.floor(frame / cols);
    return `-${col * frameSize * scale}px -${row * frameSize * scale}px`;
  }

  getSheetBgSize(cols: number = 12, frameSize: number = 32, contentSize?: number): string {
    const cs = contentSize ?? frameSize;
    return `${cols * frameSize * (32 / cs)}px auto`;
  }
}
