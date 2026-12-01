import type { LootEntry } from '../physics/griddrops';

/**
 * Skill de AGRICULTURA: cultivos del huerto de Asgard.
 * Ciclo: comprar semilla (pestaña Semillas, con oro) → plantar en una parcela → crece en
 * tiempo real (también sin jugar) → cosechar = hortalizas al inventario + EXP de Agricultura.
 *
 * Los sprites de las fases salen de `assets/sprites/farm/plants.png` (pack de granja):
 * cada fase es un rectángulo de esa hoja. La ÚLTIMA fase es la planta madura.
 */
export type CropId = 'carrot' | 'cabbage' | 'tomato' | 'pumpkin' | 'corn';

export interface CropDef {
  id: CropId;
  /** Nombre del item cosechado (también es la clave del catálogo). */
  name: string;
  /** Nombre del item semilla. */
  seed: string;
  /** Nivel de Agricultura necesario para plantarlo. */
  level: number;
  /** Segundos de crecimiento (sin regar). */
  growS: number;
  /** EXP de Agricultura por cosecha. */
  xp: number;
  /** Unidades por cosecha (al azar entre min y max). */
  min: number;
  max: number;
  /** Precio de una semilla en oro. */
  seedPrice: number;
  /** Fases de crecimiento en plants.png: [x, y, w, h]. */
  stages: [number, number, number, number][];
}

export const CROPS: CropDef[] = [
  { id: 'carrot',  name: 'Zanahoria', seed: 'Semilla de zanahoria', level: 1,  growS: 120,  xp: 5,  min: 1, max: 3, seedPrice: 5,
    stages: [[0, 80, 16, 32], [16, 80, 16, 32], [32, 80, 16, 32]] },
  { id: 'cabbage', name: 'Col',       seed: 'Semilla de col',       level: 3,  growS: 300,  xp: 12, min: 1, max: 2, seedPrice: 15,
    stages: [[0, 48, 32, 32], [32, 48, 32, 32], [64, 48, 32, 32], [96, 48, 32, 32]] },
  { id: 'tomato',  name: 'Tomate',    seed: 'Semilla de tomate',    level: 5,  growS: 600,  xp: 25, min: 2, max: 4, seedPrice: 30,
    stages: [[256, 0, 32, 48], [288, 0, 32, 48], [320, 0, 32, 48], [352, 0, 32, 48]] },
  { id: 'pumpkin', name: 'Calabaza',  seed: 'Semilla de calabaza',  level: 8,  growS: 1200, xp: 45, min: 1, max: 1, seedPrice: 60,
    stages: [[128, 48, 32, 32], [160, 48, 32, 32], [192, 48, 32, 32]] },
  { id: 'corn',    name: 'Maíz',      seed: 'Semilla de maíz',      level: 12, growS: 1800, xp: 70, min: 2, max: 3, seedPrice: 100,
    stages: [[384, 0, 32, 48], [416, 0, 32, 48], [448, 0, 32, 48], [480, 0, 32, 48]] },
];

export const CROP_BY_ID: Record<CropId, CropDef> = Object.fromEntries(CROPS.map(c => [c.id, c])) as Record<CropId, CropDef>;

/** Parcelas del huerto: 4 de serie, +4 a Agricultura 5 y +4 a Agricultura 10. */
export const MAX_PLOTS = 12;
export const PLOT_UNLOCKS: { level: number; plots: number }[] = [
  { level: 1, plots: 4 }, { level: 5, plots: 8 }, { level: 10, plots: 12 },
];
/** Regar quita este porcentaje del tiempo que le queda (una vez por siembra). */
export const WATER_CUT = 0.25;

export const cropIcon = (id: CropId) => `assets/icon/farming/${id}.png`;
export const seedIcon = (id: CropId) => `assets/icon/farming/seed_${id}.png`;
/** Claves de textura (Phaser) de los iconos, para cuando caen al suelo. */
export const cropTexture = (id: CropId) => `farm_icon_${id}`;
export const seedTexture = (id: CropId) => `farm_seed_${id}`;

/** Items de la granja para el catálogo (ITEM_CATALOG). */
export const FARM_CATALOG: LootEntry[] = CROPS.flatMap(c => [
  {
    name: c.seed, category: 'Semilla', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: seedTexture(c.id), icon: seedIcon(c.id), scale: 2, order: 6,
    description: `Semilla para el huerto de Asgard. Da ${c.name} (Agricultura nivel ${c.level}).`,
  } as LootEntry,
  {
    name: c.name, category: 'Cultivo', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: cropTexture(c.id), icon: cropIcon(c.id), scale: 2, order: 6,
    description: `${c.name} recién cosechada del huerto.`,
  } as LootEntry,
]);

// ── Productos de los animales del corral ─────────────────────────────────────
// Cada animal productor genera 1 unidad cada `everyMin` minutos de reloj real (también
// sin jugar). Se acumulan en el corral hasta `PRODUCT_CAP_PER_ANIMAL` por animal y se
// recogen desde la ventana Granja.
export type ProductId = 'egg' | 'milk';

export interface ProductDef {
  id: ProductId;
  name: string;      // nombre del item
  icon: string;
  everyMin: number;
  /** Animales (id de FARM_ANIMALS) que lo producen. */
  animals: string[];
}

export const PRODUCTS: ProductDef[] = [
  { id: 'egg',  name: 'Huevo', icon: 'assets/icon/farming/egg.png',  everyMin: 5,  animals: ['hen', 'duck', 'turkey'] },
  { id: 'milk', name: 'Leche', icon: 'assets/icon/farming/milk.png', everyMin: 10, animals: ['cow', 'buffalo'] },
];
export const PRODUCT_CAP_PER_ANIMAL = 10;
export const productTexture = (id: ProductId) => `farm_prod_${id}`;

FARM_CATALOG.push(
  { name: 'Huevo', category: 'Producto', type: 'item', chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: productTexture('egg'), icon: 'assets/icon/farming/egg.png', scale: 2, order: 6,
    description: 'Huevo fresco del corral de Asgard.' } as LootEntry,
  { name: 'Leche', category: 'Producto', type: 'item', chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: productTexture('milk'), icon: 'assets/icon/farming/milk.png', scale: 2, order: 6,
    description: 'Leche recién ordeñada del corral de Asgard.' } as LootEntry,
);

/** Precio en oro de cada animal en el establo (vender devuelve la mitad). */
export const FARM_ANIMAL_PRICE: Record<string, number> = {
  chick: 10, duckling: 15, hen: 40, duck: 40, drake: 40, rooster: 50, turkey: 60,
  lamb: 60, piglet: 60, cat: 50, dog: 80, sheep: 100, calf: 120, buffalo_cub: 150,
  donkey: 150, cow: 200, bull: 250, buffalo: 300,
};
export const farmAnimalPrice = (id: string) => FARM_ANIMAL_PRICE[id] ?? 50;

// ── Frutos de los arbustos del mapa ──────────────────────────────────────────
// Los arbustos con fruto se colocan en dradis (categoría «Arbustos con fruto») y en el
// juego son interactivos (scenes/gamescene/fruit-bushes.ts): sueltan 1–3 frutos al suelo.
export const FRUIT_ITEMS = {
  red:  { name: 'Bayas', icon: 'assets/icon/farming/bayas.png' },
  dark: { name: 'Moras', icon: 'assets/icon/farming/moras.png' },
} as const;

FARM_CATALOG.push(
  { name: FRUIT_ITEMS.red.name, category: 'Fruto', type: 'item', chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'fruit_icon_red', icon: FRUIT_ITEMS.red.icon, scale: 2, order: 6,
    description: 'Bayas rojas recogidas de un arbusto silvestre.' } as LootEntry,
  { name: FRUIT_ITEMS.dark.name, category: 'Fruto', type: 'item', chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'fruit_icon_dark', icon: FRUIT_ITEMS.dark.icon, scale: 2, order: 6,
    description: 'Moras maduras recogidas de un zarzal silvestre.' } as LootEntry,
);
