// Tala de los árboles del mapa. TODOS los árboles pintados en el mapa (capa «Objetos»
// del .tmj) se pueden talar; lo que decide qué da cada uno y quién puede talarlo es su
// TIPO (el dibujo), no el mapa:
//   tipo de árbol → tier de madera → nivel de Tala que pide, vida, XP y madera que suelta.
// Lo limita la ENERGÍA DE TALA (ChopEnergyService): cada árbol talado gasta 1.
// Al talarlo queda un tocón y vuelve a crecer a los TREE_REGROW_MS.

export interface WoodTier {
  tier: number;
  /** Nivel de la skill de Tala necesario para talarlo. */
  level: number;
  /** Vida del árbol: cada golpe le resta la fuerza de tala del hacha. */
  hp: number;
  /** XP de Tala al talarlo. */
  xp: number;
  /** Madera que suelta (nombre en ITEM_CATALOG). */
  dropName: string;
}

export const WOOD_TIERS: Record<number, WoodTier> = {
  1: { tier: 1, level: 1,  hp: 20,  xp: 10,  dropName: 'Madera' },
  2: { tier: 2, level: 3,  hp: 30,  xp: 16,  dropName: 'Madera Tier 2' },
  3: { tier: 3, level: 6,  hp: 40,  xp: 25,  dropName: 'Madera Tier 3' },
  4: { tier: 4, level: 10, hp: 50,  xp: 38,  dropName: 'Madera Tier 4' },
  5: { tier: 5, level: 15, hp: 60,  xp: 55,  dropName: 'Madera Tier 5' },
  6: { tier: 6, level: 21, hp: 75,  xp: 80,  dropName: 'Madera Tier 6' },
  7: { tier: 7, level: 28, hp: 90,  xp: 115, dropName: 'Madera Tier 7' },
  8: { tier: 8, level: 36, hp: 110, xp: 160, dropName: 'Madera Tier 8' },
};
export const MAX_WOOD_TIER = 8;

export function woodTier(tier?: number): WoodTier {
  return WOOD_TIERS[tier ?? 1] ?? WOOD_TIERS[1];
}

/** Tier de cada tipo de árbol, por «<bioma>/<nombre del PNG>» (la parte de la clave de
 *  textura tras «mapobj:»). Los pequeños y claros son los primeros; los abetos grandes y
 *  los frondosos de montaña, los últimos. Un árbol que no esté aquí NO se tala. */
export const TREE_SPECIES: Record<string, number> = {
  // Bosque (mundo 1)
  'forest/Tree14': 1, 'forest/Tree12': 1,   // redondos pequeños, verde claro
  'forest/Tree9':  2, 'forest/Tree10': 2,   // redondo mediano · abeto pequeño
  'forest/Tree3':  3, 'forest/Tree8':  3,   // redondo grande · abeto mediano
  'forest/Tree7':  4, 'forest/Tree13': 4,   // abeto oscuro · oliva de copa doble
  'forest/Tree6':  5, 'forest/Tree2':  5,   // oliva grande · abeto grande verde
  'forest/Tree1':  6,                       // abeto grande oscuro
  'forest/Tree4':  7, 'forest/Tree5':  7,   // frondosos de hoja grande (montaña y lagos)
  'forest/Tree11': 8,                       // frondoso mediano de raíces claras
  // Pradera
  'grasslands/Tree5': 1, 'grasslands/Tree2': 2, 'grasslands/Tree1': 3,
};

/** Tocones que deja un árbol talado (PNG del mismo bioma; se usa el primero cargado). */
const STUMPS = ['Broken_tree4', 'Broken_tree6', 'Broken_tree2', 'Broken_tree5'];

/** Tier de madera del árbol con esa clave de textura («mapobj:forest/Tree1»), o null. */
export function woodTierOfTexture(textureKey: string): WoodTier | null {
  const tier = TREE_SPECIES[textureKey.replace(/^mapobj:/, '')];
  return tier ? woodTier(tier) : null;
}

/** Claves de textura candidatas para el tocón de un árbol (mismo bioma). */
export function stumpKeysFor(textureKey: string): string[] {
  const biome = textureKey.replace(/^mapobj:/, '').split('/')[0];
  return STUMPS.map(s => `mapobj:${biome}/${s}`);
}

/** Lo que tarda un árbol talado en volver a crecer. */
export const TREE_REGROW_MS = 5 * 60_000;

/** Energía de tala: puntos con los que se EMPIEZA (el tope sube con desbloqueos, ver
 *  ChopEnergyService.max) y lo que tarda en recuperarse cada punto (también con el juego cerrado). */
export const CHOP_ENERGY_MAX = 5;
export const CHOP_ENERGY_REGEN_MS = 3 * 60_000;
