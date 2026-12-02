import { InteractionContext } from 'src/app/services/interaction.service';
import { GatheringSkillId } from 'src/app/services/gathering-skills.service';
import { WOOD_TIERS } from './tree-species';

// Recursos recolectables del mundo (rocas → pico, árboles → hacha). Config
// compartida entre la escena de juego (genera/golpea nodos) y el modelo de
// ganancias AFK (offline-gains), que estima recolección por hora.

export type HarvestKindId = 'rock' | 'tree' | 'gem';

export interface HarvestKind {
  texture: string;            // textura precargada del recurso
  toolCategory: string;       // categoría del item-herramienta requerido
  toolSlotId: string;         // slot de GatheringEquipment + slot de la capa LPC
  context: InteractionContext;// contexto del botón de acción ('mine' | 'chop')
  footprintW: number;         // ancho de la huella en tiles (colisión)
  footprintH: number;         // alto de la huella en tiles (colisión)
  scale: number;              // escala visual del sprite
  offsetY: number;            // ajuste vertical (px) para asentar la base en la huella
  count: number;              // cuántos generar por mapa
  debris: number[];           // colores de los escombros al golpear
  skill: GatheringSkillId;    // skill de recolección que progresa
  xp: number;                 // XP otorgada al recolectar (destruir) el nodo
  // Recurso soltado al destruir el nodo (nombre en ITEM_CATALOG). A futuro la
  // cantidad/probabilidad la escalarán talentos y variables de la skill.
  drop?: { name: string; min: number; max: number };
}

// ── Tiers de minería ─────────────────────────────────────────────────────────
// Cada mapa minero define su tier (MapConfig.mineTier, default 1). El tier decide
// el sprite de la mena en el mundo, el item que suelta y el icono del minimapa.
export interface MiningTier {
  rockTexture: string;   // textura del sprite del nodo en el mundo (preload en gamescene)
  dropName:    string;   // item que suelta (nombre en ITEM_CATALOG)
  mmFrame?:    number;   // frame del icono en el minimapa (Icons.png 16px); sin él → punto (árboles)
  scale?:      number;   // escala visual; si falta usa la del HarvestKind (sprites de distinto tamaño)
  shadow?:     boolean;  // true → elipse de sombra bajo la base (sprites sin sombra pintada)
  // Eficiencia de minado requerida para 100% de acierto. El jugador acierta el golpe
  // con prob = min(1, eficienciaJugador / efficiency); los fallos muestran "MISS" y no
  // cuentan para destruir la mena. Solo aplica a minería (rocas/gemas), no a árboles.
  efficiency?: number;
  // Vida de minado de la mena: cada golpe ACERTADO le resta la "fuerza de minado" del
  // jugador; al llegar a 0 se destruye. (Tier 1 = 20.) Solo minería (rocas/gemas).
  mineHp?: number;
}
export const MINING_TIERS: Record<number, MiningTier> = {
  // Tier 0 = roca de PIEDRA (no es mena): suelta "Piedra". Solo la usan sitios fijos de
  // Asgard (HOGAR_NODE_SPOTS con tier 0); ningún mapa tiene mineTier 0.
  0: { rockTexture: 'rock_stone', dropName: 'Piedra', mmFrame: 150, efficiency: 5, mineHp: 15, scale: 2, shadow: true },   // eff 5 = el Pico de Hierro no falla nunca; 3 golpes
  1: { rockTexture: 'rock_tier3', dropName: 'Mineral de Cobre',  mmFrame: 150, efficiency: 10,   mineHp: 20 }, // cobre (mena/icono del antiguo tier 3)
  2: { rockTexture: 'rock_tier2', dropName: 'Mineral de Bronce', mmFrame: 30,  efficiency: 50,   mineHp: 60 },  // bronce
  3: { rockTexture: 'rock_tier1', dropName: 'Mineral de Hierro', mmFrame: 33,  efficiency: 150,  mineHp: 150 },  // hierro (mena/icono del antiguo tier 1)
  4: { rockTexture: 'rock_tier4', dropName: 'Mineral Tier 4', mmFrame: 273, efficiency: 300,  mineHp: 300 },  // Icons #82
  5: { rockTexture: 'rock_tier5', dropName: 'Mineral Tier 5', mmFrame: 270, efficiency: 500,  mineHp: 500 },  // Icons #80
  6: { rockTexture: 'rock_tier6', dropName: 'Mineral Tier 6', mmFrame: 390, efficiency: 750,  mineHp: 750 },  // Icons #120
  7: { rockTexture: 'rock_tier7', dropName: 'Mineral Tier 7', mmFrame: 393, efficiency: 1050, mineHp: 1100 },  // Icons #122
  8: { rockTexture: 'rock_tier8', dropName: 'Mineral Tier 8', mmFrame: 153, efficiency: 1400, mineHp: 1500 },  // Icons #42
  9: { rockTexture: 'rock_tier9', dropName: 'Mineral Tier 9', mmFrame: 510, efficiency: 1800, mineHp: 2000 },  // Icons #160
  10:{ rockTexture: 'rock_tier10', dropName: 'Mineral Tier 10', mmFrame: 513, efficiency: 2250, mineHp: 2600 }, // Icons #162
};
export function miningTier(tier?: number): MiningTier {
  return MINING_TIERS[tier ?? 1] ?? MINING_TIERS[1];
}

// ── Tiers de gemas ───────────────────────────────────────────────────────────
// Nodo independiente de la minería normal. Solo spawnea en mapas con `gemTier`
// definido (sin él, `gemTier()` devuelve null y no se generan gemas en ese mapa).
export const GEM_TIERS: Record<number, MiningTier> = {
  1: { rockTexture: 'rock_gem1', dropName: 'Gema Tier 1', mmFrame: 594, efficiency: 10,   mineHp: 20 },  // Icons #196
  2: { rockTexture: 'rock_gem2', dropName: 'Gema Tier 2', mmFrame: 54,  efficiency: 50,   mineHp: 60 },   // Icons #16
  3: { rockTexture: 'rock_gem3', dropName: 'Gema Tier 3', mmFrame: 114, efficiency: 150,  mineHp: 150 },  // Icons #36
  4: { rockTexture: 'rock_gem4', dropName: 'Gema Tier 4', mmFrame: 474, efficiency: 300,  mineHp: 300 },  // Icons #156
  5: { rockTexture: 'rock_gem5', dropName: 'Gema Tier 5', mmFrame: 174, efficiency: 500,  mineHp: 500 },  // Icons #56
  6: { rockTexture: 'rock_gem6', dropName: 'Gema Tier 6', mmFrame: 414, efficiency: 750,  mineHp: 750 },  // Icons #136
  7: { rockTexture: 'rock_gem7', dropName: 'Gema Tier 7', mmFrame: 234, efficiency: 1050, mineHp: 1100 },  // Icons #76
  8: { rockTexture: 'rock_gem8', dropName: 'Gema Tier 8', mmFrame: 534, efficiency: 1400, mineHp: 1500 },  // Icons #176
  9: { rockTexture: 'rock_gem9', dropName: 'Gema Tier 9', mmFrame: 354, efficiency: 1800, mineHp: 2000 },  // Icons #116
  10:{ rockTexture: 'rock_gem10', dropName: 'Gema Tier 10', mmFrame: 294, efficiency: 2250, mineHp: 2600 }, // Icons #96
};
export function gemTier(tier?: number): MiningTier | null {
  return tier ? (GEM_TIERS[tier] ?? null) : null;
}

// ── Tiers de árboles ─────────────────────────────────────────────────────────
// Como la minería: cada mapa tiene treeTier (default 1). Los árboles no llevan
// icono de minimapa (mmFrame), así que en el radar siguen siendo un punto verde.
// La madera, la vida y el nivel de Tala de cada tier salen de WOOD_TIERS (tree-species.ts):
// ahí manda el TIPO de árbol. Esta tabla solo le pone sprite a los árboles sueltos que se
// plantan a mano (los sitios fijos de Asgard); los del mapa usan su propio dibujo. Sin
// `efficiency`: la tala no falla golpes, lo que la limita es el nivel y la energía.
const TREE_SPRITES: Record<number, { rockTexture: string; scale?: number }> = {
  1: { rockTexture: 'tree_tier1' },
  2: { rockTexture: 'tree_tier2', scale: 3.7 },
  3: { rockTexture: 'tree_tier3', scale: 3 },
};
export const TREE_TIERS: Record<number, MiningTier> = Object.fromEntries(
  Object.values(WOOD_TIERS).map(w => [w.tier, {
    ...(TREE_SPRITES[w.tier] ?? TREE_SPRITES[3]), dropName: w.dropName, mineHp: w.hp,
  }]));
export function treeTier(tier?: number): MiningTier {
  return TREE_TIERS[tier ?? 1] ?? TREE_TIERS[1];
}

// Config por tipo de recurso. Añadir aquí nuevos recolectables (caña→peces, etc.).
export const HARVEST_KINDS: Record<HarvestKindId, HarvestKind> = {
  rock: {
    texture: 'rock_tier1', toolCategory: 'Pico', toolSlotId: 'pickaxe', context: 'mine',
    footprintW: 2, footprintH: 2, scale: 3, offsetY: 0, count: 3,
    debris: [0x9a9a9a, 0x6f6f6f, 0xbdbdbd, 0x808080],
    skill: 'mining', xp: 1,   // XP base por piedra (1 tipo por ahora); modificadores futuros la escalan
    drop: { name: 'Mineral de Cobre', min: 1, max: 1 },   // fallback (el tier del mapa lo sobreescribe)
  },
  tree: {
    texture: 'tree_tier1', toolCategory: 'Hacha', toolSlotId: 'axe', context: 'chop',
    footprintW: 2, footprintH: 2, scale: 5, offsetY: 0, count: 3,
    debris: [0x6b4a2b, 0x8a5a2b, 0x4e7a32, 0x3c6b28],   // madera + hojas
    skill: 'woodcutting', xp: 1,   // XP base por árbol; modificadores futuros la escalan
    drop: { name: 'Madera', min: 1, max: 1 },   // suelta 1 madera al talar (tier del mapa)
  },
  // Gemas: se minan con pico (como las rocas) pero son un nodo aparte y solo
  // aparecen en mapas con `gemTier`. Textura/drop/icono salen de GEM_TIERS.
  gem: {
    texture: 'rock_gem1', toolCategory: 'Pico', toolSlotId: 'pickaxe', context: 'mine',
    footprintW: 2, footprintH: 2, scale: 3, offsetY: 0, count: 3,
    debris: [0x7fe0d0, 0x49b6ff, 0xb06ee0, 0xffffff],   // brillos de gema
    skill: 'mining', xp: 1,
    drop: { name: 'Gema Tier 1', min: 1, max: 1 },
  },
};

/** Tipo de recurso asociado a una actividad de recolección. */
export function harvestKindForSkill(skill: GatheringSkillId): HarvestKindId {
  return skill === 'woodcutting' ? 'tree' : 'rock';
}
