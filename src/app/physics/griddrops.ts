import { COIN_DROP, coinMetalFor } from '../utils/coins';
import { InventoryItem, InventoryService, ItemRarity } from '../services/inventory.service';
import { PlayerStateService } from '../services/player-state.service';
import { CharacterStatsService } from '../services/character-stats.service';
import { WorldService } from '../services/world.service';
import { MapDominionService } from '../services/map-dominion.service';
import { Player } from '../pnj/player/player';
import { PET_REGISTRY, PET_ICON_FRAME, PetConfig } from '../pnj/pet/pet-config';
import { ENEMY_REGISTRY, tierExp } from '../enemy/enemy-config';
import { mapEnemyScale } from '../scenes/gamescene/map-config';
import { REGISTRY_KEYS } from '../scenes/game-registry';
import { FARM_CATALOG } from '../services/farm-config';

export interface LootEntry {
  name: string;
  category?: string;       // tipo de slot para EquipmentService (ej. 'Casco', 'Arma')
  type: 'currency' | 'item' | 'special';   // 'special' = moneda de pago (specialCoins)
  chance: number;
  minQty: number;
  maxQty: number;
  mergeable: boolean;
  texture: string;
  frame?: number;
  icon?: string;
  iconSheet?: string;
  iconFrame?: number;
  iconFrameSize?: number;    // tamaño físico del frame en px (por defecto 32)
  iconFrameCols?: number;    // columnas en el sheet (por defecto 12)
  iconContentSize?: number;  // tamaño real del arte dentro del frame (si difiere de iconFrameSize)
  animKey?: string;
  scale: number;
  order: number;
  description?: string;
  rarity?: ItemRarity;       // fondo de la casilla (sin definir = 'common', gris)
  stats?: Record<string, number>;
  inventorySlots?: number;   // bolsas: celdas de inventario que desbloquea al equiparse
  petId?: string;            // mascotas: id en PET_REGISTRY
  weaponKind?: 'melee' | 'ranged';  // armas: 'ranged' (bastones) → ataque básico a distancia con proyectil
  teachesBuild?: string;     // recetas: `type` del construible que desbloquea al "Aprender"
  /** Objeto original (soltado desde inventario/equipo/cofre): al recogerlo vuelve tal cual. */
  sourceItem?: InventoryItem;
  /** Tirado a mano por el jugador: cae lejos, la mascota no lo trae y no se recoge
   *  hasta que el jugador se aleja y vuelve a pasar por encima. */
  thrown?: boolean;
}

// EXP por kill DERIVADA del tier del enemigo (TIER_EXP en enemy-config, misma tabla
// que su vida/daño); élite ×5, oblivion ×14. Los enemigos sin tier (animales) dan 3.
// En mapas que reescalan a otro tier (Dunaris) se multiplica por mapEnemyScale().exp.
const EXP_ELITE_MULT    = 5;
const EXP_OBLIVION_MULT = 14;

export const EXP_REWARDS: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  for (const [type, cfg] of Object.entries(ENEMY_REGISTRY)) {
    if (cfg.tier == null) { out[type] = 3; continue; }   // animales de caza
    const base = cfg.exp ?? tierExp(cfg.tier);
    out[type] = type.endsWith('_oblivion') ? base * EXP_OBLIVION_MULT
              : type.endsWith('_elite')    ? base * EXP_ELITE_MULT
              : base;
  }
  return out;
})();

const COIN = (min: number, max: number): LootEntry => ({
  name: 'Oro', type: 'currency', chance: 1.0, minQty: min, maxQty: max,
  mergeable: true, texture: 'drop_coin_copper', icon: 'assets/sprites/resources/coin_copper.png',
  animKey: 'coin_spin_copper', scale: 3, order: 10,
});
// No todos sueltan de todo: un enemigo NORMAL suelta oro el 40 % de las veces y su material
// el 35 %; el élite, oro siempre y material el 70 %; el oblivion, todo siempre (MAT_ELITE/MAT_OBLIVION).
const COIN_CHANCE = 0.4;
const MAT_CHANCE = 0.35;
const MAT_ELITE = (e: LootEntry): LootEntry => ({ ...e, chance: 0.7 });
const MAT_OBLIVION = (e: LootEntry): LootEntry => ({ ...e, chance: 1 });
// Oro por kill coherente con el tier del enemigo (misma curva que vida/EXP):
// base [tier, 2·tier+1]; élite [4t, 8t]; oblivion [10t, 20t].
const COIN_TIER          = (t: number) => ({ ...COIN(t, t * 2 + 1), chance: COIN_CHANCE });
const COIN_TIER_ELITE    = (t: number) => COIN(t * 4, t * 8);
const COIN_TIER_OBLIVION = (t: number) => COIN(t * 10, t * 20);

// Moneda de pago (especial): se recoge en `specialCoins` (no en oro). El sprite del
// drop usa la moneda de la Marca (17px) (sin texture precargada → spawnDrop lo carga al vuelo).
export const PAYMENT_COIN: LootEntry = {
  name: 'Moneda de Pago', type: 'special', chance: 1.0, minQty: 1, maxQty: 1,
  mergeable: true, texture: 'mark_coin', icon: 'assets/icon/mark_coin.png',
  scale: 2.5, order: 9,
};

// ── Drops específicos de enemigo (materiales apilables) ──────────────────────
// Cuelgan de la carpeta `drop/` del propio enemigo:
//   assets/sprites/enemy/<tipo>/drop/<archivo>.png
// No llevan `texture` precargada: el PNG `icon` se carga al vuelo en spawnDrop
// (fallback `icondrop:`). Se acumulan en el inventario (mergeable) y servirán de
// material de crafteo. Para añadir uno: meter el PNG en la carpeta `drop/` del
// enemigo, crear su entrada con `_enemyMaterial` y sumarla a su LOOT_TABLE.
const _enemyMaterial = (
  name: string, enemyFolder: string, file: string, chance: number, description: string,
  dropDir = 'drop',   // subcarpeta del drop (casi siempre 'drop'; el orc usa 'orc')
  scale = 2.5,        // tamaño del drop en el suelo
): LootEntry => ({
  name,
  category: 'Material',
  type: 'item',
  chance, minQty: 1, maxQty: 1, mergeable: true,
  texture: `enemydrop:${enemyFolder}/${file}`,   // clave inexistente → spawnDrop resuelve por `icon`
  icon: `assets/sprites/enemy/${enemyFolder}/${dropDir}/${file}.png`,
  scale, order: 6,
  description,
});

const SLIME_EYE = _enemyMaterial(
  'Ojo de Slime', 'slime4', 'eyes', MAT_CHANCE,
  'Un ojo gelatinoso arrancado a un slime. Material de crafteo.',
  'drop', 1.6, // más pequeño que el resto de materiales (2.5)
);
const GNOLL_SKIN = _enemyMaterial(
  'Piel de Gnoll', 'gnoll1', 'skin', MAT_CHANCE,
  'Piel curtida de un gnoll. Material de crafteo.',
);
const GOLEM_STONE = _enemyMaterial(
  'Piedra de Gólem', 'golem1', 'stone', MAT_CHANCE,
  'Fragmento de roca del núcleo de un gólem. Material de crafteo.',
);
const GOOBLING1_EAR = _enemyMaterial(
  'Oreja de Goobling', 'goobling1', 'ear', MAT_CHANCE,
  'Oreja puntiaguda de un goobling. Material de crafteo.',
);
const GOOBLING2_NAIL = _enemyMaterial(
  'Garra de Goobling', 'goobling2', 'nail', MAT_CHANCE,
  'Garra afilada de un goobling. Material de crafteo.',
);
const LIZARD_TAIL = _enemyMaterial(
  'Cola de Lagarto', 'lizard1', 'tail', MAT_CHANCE,
  'Cola escamosa de un lagarto. Material de crafteo.',
);
const RAT_REMAINS = _enemyMaterial(
  'Cola de Rata', 'rats1', 'Icon39', MAT_CHANCE,
  'Despojo correoso de una rata. Material de crafteo.',
);
const ORC_FINGER = _enemyMaterial(
  'Dedo de Orco', 'orc1', 'finger', MAT_CHANCE,
  'Dedo cercenado de un orco. Material de crafteo.', 'orc',
);

// ── Drops comunes (compartidos por TODOS los enemigos) ───────────────────────
// Se añaden a la tabla propia de cada enemigo en rollDrops(). De momento vacío:
// el Oro va por enemigo (cantidades distintas). Rellenar aquí para soltar botín
// común sin tocar tabla por tabla.
export const COMMON_DROPS: LootEntry[] = [];

// Poción de orco (sabor propio del orco, fuera de la curva de oro)
const ORC_POTION = (chance: number, minQty: number, maxQty: number): LootEntry => ({
  name: 'Poción', type: 'item', chance, minQty, maxQty, mergeable: true,
  texture: 'heal_01', icon: 'assets/icon/resources/potions/heal_01.png', scale: 3, order: 5,
  description: 'Restaura puntos de vida al usarla.', stats: { healing: 6 },
});

export const LOOT_TABLES: Record<string, LootEntry[]> = {
  // Oro en proporción a su vida (30 % del tier 1): 1 de oro el 40 % de las veces.
  slime4:             [ { ...COIN(1, 1), chance: COIN_CHANCE }, SLIME_EYE ],
  slime4_elite:       [ COIN_TIER_ELITE(1),    MAT_ELITE(SLIME_EYE) ],
  slime4_oblivion:    [ COIN_TIER_OBLIVION(1), MAT_OBLIVION(SLIME_EYE) ],
  slime4_big:         [ COIN_TIER_ELITE(1),    MAT_ELITE(SLIME_EYE) ],
  slime5:             [ COIN_TIER(2) ],
  slime5_elite:       [ COIN_TIER_ELITE(2) ],
  slime5_oblivion:    [ COIN_TIER_OBLIVION(2) ],
  orc1:               [ COIN_TIER(3),          ORC_POTION(0.4, 1, 1), ORC_FINGER ],
  orc1_elite:         [ COIN_TIER_ELITE(3),    ORC_POTION(0.8, 1, 2), MAT_ELITE(ORC_FINGER) ],
  orc1_oblivion:      [ COIN_TIER_OBLIVION(3), ORC_POTION(1.0, 2, 4), MAT_OBLIVION(ORC_FINGER) ],
  goobling2:          [ COIN_TIER(7),          GOOBLING2_NAIL ],
  goobling2_elite:    [ COIN_TIER_ELITE(7),    MAT_ELITE(GOOBLING2_NAIL) ],
  goobling2_oblivion: [ COIN_TIER_OBLIVION(7), MAT_OBLIVION(GOOBLING2_NAIL) ],
  gnoll1:             [ COIN_TIER(5),          GNOLL_SKIN ],
  gnoll1_elite:       [ COIN_TIER_ELITE(5),    MAT_ELITE(GNOLL_SKIN) ],
  gnoll1_oblivion:    [ COIN_TIER_OBLIVION(5), MAT_OBLIVION(GNOLL_SKIN) ],
  golem1:             [ COIN_TIER(8),          GOLEM_STONE ],
  golem1_elite:       [ COIN_TIER_ELITE(8),    MAT_ELITE(GOLEM_STONE) ],
  golem1_oblivion:    [ COIN_TIER_OBLIVION(8), MAT_OBLIVION(GOLEM_STONE) ],
  rats1:              [ COIN_TIER(2),          RAT_REMAINS ],
  rats1_elite:        [ COIN_TIER_ELITE(2),    MAT_ELITE(RAT_REMAINS) ],
  rats1_oblivion:     [ COIN_TIER_OBLIVION(2), MAT_OBLIVION(RAT_REMAINS) ],
  lizard1:            [ COIN_TIER(6),          LIZARD_TAIL ],
  lizard1_elite:      [ COIN_TIER_ELITE(6),    MAT_ELITE(LIZARD_TAIL) ],
  lizard1_oblivion:   [ COIN_TIER_OBLIVION(6), MAT_OBLIVION(LIZARD_TAIL) ],
  goobling1:          [ COIN_TIER(4),          GOOBLING1_EAR ],
  goobling1_elite:    [ COIN_TIER_ELITE(4),    MAT_ELITE(GOOBLING1_EAR) ],
  goobling1_oblivion: [ COIN_TIER_OBLIVION(4), MAT_OBLIVION(GOOBLING1_EAR) ],
  default: [
    { name: 'Oro',    type: 'currency', chance: 0.4,  minQty: 1, maxQty: 2,  mergeable: true,  texture: 'drop_coin_copper',   icon: 'assets/sprites/resources/coin_copper.png', animKey: 'coin_spin_copper', scale: 3, order: 10 },
  ],
};

// Botas: hojas LPC universales en equip/foot. Icono dedicado en foot/icons; el
// drop reutiliza la hoja precargada (foot0N_main) en idle_down (312).
const FOOT_ICONS = 'assets/sprites/player/equip/foot/icons';
const _boots = (prefix: string, file: string, name: string, hpPercent: number): LootEntry => ({
  name,
  category: 'Botas',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: `${prefix}_main`, frame: 312, scale: 2.5, order: 2,
  icon: `${FOOT_ICONS}/${file}_icon.png`,
  stats: { hpPercent },
});

// Armaduras en % de vida (hpPercent): el número del sprite ES el tier (01→04).
// Set completo por tier: T1 +18% · T2 +28% · T3 +40% · T4 +58% (crecimiento ~×1.45,
// la misma curva incremental que los enemigos). El % escala con el personaje, así
// las promociones futuras (volver a nivel 1) no rompen el equilibrio.
const BOOTS_CATALOG: LootEntry[] = [
  _boots('foot01', 'foot_01', 'Botas de Marfil',   3),
  _boots('foot02', 'foot_02', 'Botas de Amatista', 5),
  _boots('foot03', 'foot_03', 'Botas Carmesí',     7),
  _boots('foot04', 'foot_04', 'Botas de Cobalto',  10),
];

// Pantalones: hojas LPC universales en equip/lets_final. Icono dedicado en
// lets_final/icons; el drop reutiliza la hoja precargada (legs0N_main) idle_down.
const LEGS_ICONS = 'assets/sprites/player/equip/lets_final/icons';
const _legs = (prefix: string, file: string, name: string, hpPercent: number): LootEntry => ({
  name,
  category: 'Pantalones',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: `${prefix}_main`, frame: 312, scale: 2.5, order: 2,
  icon: `${LEGS_ICONS}/${file}_icon.png`,
  stats: { hpPercent },
});

const PANTS_CATALOG: LootEntry[] = [
  _legs('legs01', 'legs_01', 'Grebas de Cuero',     5),
  _legs('legs02', 'legs_02', 'Grebas de Obsidiana', 8),
  _legs('legs03', 'legs_03', 'Grebas Doradas',      11),
  _legs('legs04', 'legs_04', 'Grebas de Cobalto',   16),
];

// Armaduras: hojas LPC universales en equip/torso. Icono dedicado recortado en
// torso/icons; el drop reutiliza la hoja precargada (torso0N_main) en idle_down (312).
const TORSO_ICONS = 'assets/sprites/player/equip/torso/icons';
const _armour = (prefix: string, file: string, name: string, hpPercent: number): LootEntry => ({
  name,
  category: 'Armadura',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: `${prefix}_main`, frame: 312, scale: 2.5, order: 2,
  icon: `${TORSO_ICONS}/${file}_icon.png`,
  stats: { hpPercent },
});

const ARMOUR_CATALOG: LootEntry[] = [
  _armour('torso01', 'torso_01', 'Coraza de Marfil',    6),
  _armour('torso02', 'torso_02', 'Coraza de Obsidiana', 9),
  _armour('torso03', 'torso_03', 'Coraza de Cobalto',   13),
  _armour('torso04', 'torso_04', 'Coraza Dorada',       19),
];

// Cascos: hojas LPC universales en equip/helms. Icono dedicado recortado en
// helms/icons; el drop reutiliza la hoja precargada (helm0N_main) en idle_down (312).
const HELM_ICONS = 'assets/sprites/player/equip/helms/icons';
const _helmet = (prefix: string, file: string, name: string, hpPercent: number): LootEntry => ({
  name,
  category: 'Casco',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: `${prefix}_main`, frame: 312, scale: 2.5, order: 2,
  icon: `${HELM_ICONS}/${file}_icon.png`,
  stats: { hpPercent },
});

const HELMET_CATALOG: LootEntry[] = [
  _helmet('helm01', 'helm_01', 'Yelmo de Hierro',   4),
  _helmet('helm02', 'helm_02', 'Yelmo de Plata',    6),
  _helmet('helm03', 'helm_03', 'Casco de Cuero',    9),
  _helmet('helm04', 'helm_04', 'Capacete de Cuero', 13),
  _helmet('helm05', 'helm_05', 'Yelmo Vikingo',     15),
  _helmet('helm06', 'helm_06', 'Yelmo del Berserker', 20),
];


// Espadas (progresión 2026-12-03): daño plano + % por número de sprite (01→06). El arma
// es el gran salto de poder de cada tramo del mundo 1 (ver TIER_* en enemy-config):
// Daga (1-1) · Cimitarra (para 1-3) · Hoja Ardiente (1-5) · Sable Rúnico (1-6) ·
// Colmillo Carmesí (1-8) · Matadragones (fin del mundo 1). Se fabrican en la mesa de
// trabajo con barras y materiales del tramo (WORKBENCH_RECIPES).
// Arte en assets/sprites/player/equip/weapons/swords. El icono del
// panel/inventario usa un PNG recortado dedicado (icons/), mientras que el sprite
// del drop en el mundo reutiliza la hoja LPC ya precargada (sword0X_main).
const SWORD_ICONS = 'assets/sprites/player/equip/weapons/swords/icons';
const WEAPON_CATALOG: LootEntry[] = [
  {
    name: 'Daga Oxidada', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword01_main', frame: 130, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_01_icon.png`,
    description: 'Una hoja corta y mellada, comida por el óxido. Apenas corta.',
    stats: { damage: 4 },
  },
  {
    name: 'Cimitarra Dorada', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword02_main', frame: 624, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_02_icon.png`,
    description: 'Sable curvo de filo dorado.',
    stats: { damage: 6, damagePercent: 15 },
  },
  {
    name: 'Hoja Ardiente', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword03_main', frame: 624, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_03_icon.png`,
    description: 'Hoja curva forjada en brasas vivas.',
    stats: { damage: 9, damagePercent: 35 },
  },
  {
    name: 'Sable Rúnico', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword04_main', frame: 624, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_04_icon.png`,
    description: 'Sable de acero grabado con runas antiguas.',
    stats: { damage: 13, damagePercent: 60 },
  },
  {
    name: 'Colmillo Carmesí', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword05_main', frame: 624, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_01_icon.png`,
    description: 'Cimitarra demoníaca de filo carmesí, sedienta de sangre.',
    stats: { damage: 18, damagePercent: 90 },
  },
  {
    name: 'Matadragones', category: 'Arma', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'sword06_main', frame: 240, scale: 2.5, order: 2,
    icon: `${SWORD_ICONS}/sword_01_icon.png`,
    description: 'Una losa de hierro bruto más que una espada. Pesada, tosca, brutal.',
    stats: { damage: 25, damagePercent: 130 },
  },
];

// Bastones de mago: arte en assets/sprites/player/equip/weapons/staff/staff. Como
// las espadas, el icono usa un PNG recortado dedicado (icons/) y el sprite del drop
// en el mundo reutiliza la hoja LPC ya precargada (staff0X_main, idle_down = frame
// 240 = 10×24cols). Otorgan % de daño mágico (magicDamagePercent, multiplica la
// base 10+INT): escalera por número de sprite (01→04): 10/15/21/28.
const STAFF_ICONS = 'assets/sprites/player/equip/weapons/staff/staff/icons';
const STAFF_CATALOG: LootEntry[] = [
  {
    name: 'Bastón Nudoso', category: 'Arma', type: 'item', weaponKind: 'ranged',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'staff01_main', frame: 240, scale: 2.5, order: 2,
    icon: `${STAFF_ICONS}/staff_01_icon.png`,
    description: 'Bastón retorcido de madera nudosa, canaliza maná básico.',
    stats: { magicDamagePercent: 10 },
  },
  {
    name: 'Báculo de Roble', category: 'Arma', type: 'item', weaponKind: 'ranged',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'staff02_main', frame: 240, scale: 2.5, order: 2,
    icon: `${STAFF_ICONS}/staff_02_icon.png`,
    description: 'Báculo de roble macizo coronado con resina ambarina.',
    stats: { magicDamagePercent: 15 },
  },
  {
    name: 'Cayado Arcano', category: 'Arma', type: 'item', weaponKind: 'ranged',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'staff03_main', frame: 240, scale: 2.5, order: 2,
    icon: `${STAFF_ICONS}/staff_03_icon.png`,
    description: 'Cayado grabado con sellos arcanos que arden en rojo.',
    stats: { magicDamagePercent: 21 },
  },
  {
    name: 'Vara de Cristal', category: 'Arma', type: 'item', weaponKind: 'ranged',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'staff04_main', frame: 240, scale: 2.5, order: 2,
    icon: `${STAFF_ICONS}/staff_04_icon.png`,
    description: 'Vara rematada con un cristal que amplifica el maná.',
    stats: { magicDamagePercent: 28 },
  },
];

// Herramientas de recolección. Se equipan en su slot (categoría) de la pestaña de
// equipo secundaria: pico → slot 'pickaxe' ('Pico'); hacha → slot 'axe' ('Hacha').
// Icono recortado dedicado (icons/); el sprite del drop reutiliza la hoja LPC ya
// precargada (tool0X_main) en un frame de walk limpio (117 = walk_left). En el panel
// de invocación caen en la pestaña Misc.
const PICK_ICONS = 'assets/sprites/player/equip/tools/picks/icons';
const AXE_ICONS  = 'assets/sprites/player/equip/tools/axes/icons';
const TOOLS_CATALOG: LootEntry[] = [
  {
    name: 'Pico de Hierro', category: 'Pico', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'pick01_main', frame: 117, scale: 2.5, order: 4,
    icon: `${PICK_ICONS}/pick_01_icon.png`,
    stats: { miningEfficiency: 5, miningPower: 5 },   // +5 eficiencia, +5 fuerza de minado
    description: 'Un pico de hierro robusto para picar mineral. +5 eficiencia, +5 fuerza de minado.',
  },
  {
    name: 'Hacha de Hierro', category: 'Hacha', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: false,
    texture: 'axe01_main', frame: 117, scale: 2.5, order: 4,
    icon: `${AXE_ICONS}/axe_01_icon.png`,
    stats: { woodcuttingEfficiency: 10, woodcuttingPower: 5 },   // +10 eficiencia, +5 fuerza de tala
    description: 'Un hacha de hierro afilada para talar árboles. +10 eficiencia, +5 fuerza de tala.',
  },
];

// Bolsas: se equipan en el slot 'backpack' (categoría 'Mochila') de la pestaña de
// equipo secundaria. Iconos sueltos en assets/icon/bags. La `texture` es la clave
// Phaser precargada en gamescene (preload) para el sprite del drop al invocarlas.
const _bag = (textureKey: string, file: string, name: string, slots: number, desc: string): LootEntry => ({
  name,
  category: 'Mochila',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: textureKey,
  icon: `assets/icon/bags/${file}`,
  scale: 2, order: 4,
  inventorySlots: slots,
  description: `${desc} Desbloquea ${slots} slots de inventario.`,
});

const BAGS_CATALOG: LootEntry[] = [
  _bag('bag_1', 'bag_01.png', 'Bolsa de Cuero',          4,  'Una bolsa sencilla de cuero curtido.'),
  _bag('bag_2', 'bag_02.png', 'Morral del Viajero',      8,  'Morral resistente para largas jornadas.'),
  _bag('bag_3', 'bag_3.png',  'Zurrón Reforzado',        12, 'Zurrón con costuras reforzadas.'),
  _bag('bag_4', 'bag_4.png',  'Mochila del Aventurero',  16, 'Amplia mochila para todo tipo de botín.'),
];

// ── Recursos (apilables) ─────────────────────────────────────────────────────
// Imagen suelta como icono (no spritesheet). `texture` debe estar precargada en
// gamescene.preload(); `icon` es la imagen para inventario/panel.

const RESOURCES_CATALOG: LootEntry[] = [
  {
    name: 'Piedra',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'piedra_icon',   // drop en el suelo = el mismo icono del inventario
    icon: 'assets/icon/resources/piedra.png',
    scale: 2, order: 6,
    description: 'Piedra recogida del suelo. Material de construcción.',
  },
  {
    name: 'Madera',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera',
    icon: 'assets/icon/resources/madera.png',
    scale: 2, order: 6,
    description: 'Madera recolectada. Material de construcción.',
  },
  // Cae a veces cuando una bandada de pájaros sale volando (ambient-fx). Material para
  // recetas futuras.
  {
    name: 'Pluma', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'pluma_icon', icon: 'assets/icon/resources/pluma.png',
    scale: 2.6, order: 6, description: 'Pluma que soltó un pájaro al echar a volar. Servirá para fabricar.',
  },
  // Recolectable del suelo de algunos mapas (GameScene.MAP_FORAGE; 1-1: 3 a la vez,
  // reaparecen en otro sitio al minuto). Material para recetas futuras.
  {
    name: 'Seta marrón', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'seta_marron', icon: 'assets/icon/resources/seta_marron.png',
    scale: 2.5, order: 6, description: 'Seta del bosque recogida del suelo. Servirá para cocinar y fabricar.',
  },
  {
    name: 'Madera Tier 2', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier2', icon: 'assets/icon/resources/madera_t2.png',
    scale: 2, order: 6, description: 'Madera de tier 2 obtenida al talar árboles tier 2.',
  },
  {
    name: 'Madera Tier 3', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier3', icon: 'assets/icon/resources/madera_t3.png',
    scale: 2, order: 6, description: 'Madera de tier 3 obtenida al talar árboles tier 3.',
  },
  {
    name: 'Madera Tier 4', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier4', icon: 'assets/icon/resources/madera_t4.png',
    scale: 2, order: 6, description: 'Madera de tier 4 obtenida al talar árboles tier 4.',
  },
  {
    name: 'Madera Tier 5', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier5', icon: 'assets/icon/resources/madera_t5.png',
    scale: 2, order: 6, description: 'Madera de tier 5 obtenida al talar árboles tier 5.',
  },
  {
    name: 'Madera Tier 6', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier6', icon: 'assets/icon/resources/madera_t6.png',
    scale: 2, order: 6, description: 'Madera de tier 6 obtenida al talar árboles tier 6.',
  },
  {
    name: 'Madera Tier 7', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier7', icon: 'assets/icon/resources/madera_t7.png',
    scale: 2, order: 6, description: 'Madera de tier 7 obtenida al talar árboles tier 7.',
  },
  {
    name: 'Madera Tier 8', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'madera_tier8', icon: 'assets/icon/resources/madera_t8.png',
    scale: 2, order: 6, description: 'Madera de tier 8 obtenida al talar árboles tier 8.',
  },
  // Tablas: lo que saca la mesa de leñador de la madera de cada tier (SAWMILL_RECIPES).
  {
    name: 'Tabla', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla', icon: 'assets/icon/resources/tabla_t1.png',
    scale: 2, order: 6, description: 'Tabla serrada en la mesa de leñador a partir de madera.',
  },
  {
    name: 'Tabla Tier 2', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier2', icon: 'assets/icon/resources/tabla_t2.png',
    scale: 2, order: 6, description: 'Tabla de tier 2 serrada en la mesa de leñador a partir de madera de tier 2.',
  },
  {
    name: 'Tabla Tier 3', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier3', icon: 'assets/icon/resources/tabla_t3.png',
    scale: 2, order: 6, description: 'Tabla de tier 3 serrada en la mesa de leñador a partir de madera de tier 3.',
  },
  {
    name: 'Tabla Tier 4', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier4', icon: 'assets/icon/resources/tabla_t4.png',
    scale: 2, order: 6, description: 'Tabla de tier 4 serrada en la mesa de leñador a partir de madera de tier 4.',
  },
  {
    name: 'Tabla Tier 5', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier5', icon: 'assets/icon/resources/tabla_t5.png',
    scale: 2, order: 6, description: 'Tabla de tier 5 serrada en la mesa de leñador a partir de madera de tier 5.',
  },
  {
    name: 'Tabla Tier 6', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier6', icon: 'assets/icon/resources/tabla_t6.png',
    scale: 2, order: 6, description: 'Tabla de tier 6 serrada en la mesa de leñador a partir de madera de tier 6.',
  },
  {
    name: 'Tabla Tier 7', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier7', icon: 'assets/icon/resources/tabla_t7.png',
    scale: 2, order: 6, description: 'Tabla de tier 7 serrada en la mesa de leñador a partir de madera de tier 7.',
  },
  {
    name: 'Tabla Tier 8', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'tabla_tier8', icon: 'assets/icon/resources/tabla_t8.png',
    scale: 2, order: 6, description: 'Tabla de tier 8 serrada en la mesa de leñador a partir de madera de tier 8.',
  },
  // Mineral del tier 1 (lo sueltan las piedras al minar). Icono = Icons.png #23
  // (rejilla 32px → frame 17); sprite del drop = ese mismo frame del spritesheet.
  {
    name: 'Mineral de Hierro',   // (era 'Mineral Tier 1'; ahora cae en el tier 3 = hierro)
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'icons_sheet', frame: 17,
    iconSheet: 'assets/icon/icons/Icons.png', iconFrame: 17, iconFrameSize: 32, iconFrameCols: 15,
    scale: 2, order: 6,
    description: 'Mineral de hierro obtenido al minar.',
  },
  {
    name: 'Mineral de Bronce',   // (tier 2)
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier2',
    icon: 'assets/icon/resources/mining/tier2_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de bronce obtenido al minar.',
  },
  {
    name: 'Mineral de Cobre',    // (era 'Mineral Tier 3'; ahora cae en el tier 1 = cobre)
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier3',
    icon: 'assets/icon/resources/mining/tier3_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de cobre obtenido al minar.',
  },
  {
    name: 'Mineral Tier 4',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier4',
    icon: 'assets/icon/resources/mining/tier4_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 4 obtenido al minar menas del mapa 1-4.',
  },
  {
    name: 'Mineral Tier 5',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier5',
    icon: 'assets/icon/resources/mining/tier5_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 5 obtenido al minar menas del mapa 1-5.',
  },
  {
    name: 'Mineral Tier 6',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier6',
    icon: 'assets/icon/resources/mining/tier6_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 6 obtenido al minar menas del mapa 1-6.',
  },
  {
    name: 'Mineral Tier 7',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier7',
    icon: 'assets/icon/resources/mining/tier7_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 7 obtenido al minar menas del mapa 1-7.',
  },
  {
    name: 'Mineral Tier 8',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier8',
    icon: 'assets/icon/resources/mining/tier8_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 8 obtenido al minar menas del mapa 1-8.',
  },
  {
    name: 'Mineral Tier 9',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier9',
    icon: 'assets/icon/resources/mining/tier9_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 9 obtenido al minar menas.',
  },
  {
    name: 'Mineral Tier 10',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'mineral_tier10',
    icon: 'assets/icon/resources/mining/tier10_drop.png',
    scale: 2, order: 6,
    description: 'Mineral de tier 10 obtenido al minar menas.',
  },
  // Barras de metal: producidas en la forja a partir de su mineral + combustible.
  // (No se sueltan en el suelo; `texture` es nominal, solo van al inventario/salida.)
  {
    name: 'Barra de Cobre', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar1', icon: 'assets/icon/resources/forge/bar1.png',
    scale: 2, order: 7, description: 'Barra de cobre forjada a partir de Mineral de Cobre.',
  },
  {
    name: 'Barra de Bronce', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar2', icon: 'assets/icon/resources/forge/bar2.png',
    scale: 2, order: 7, description: 'Barra de bronce forjada a partir de Mineral de Bronce.',
  },
  {
    name: 'Barra de Hierro', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar3', icon: 'assets/icon/resources/forge/bar3.png',
    scale: 2, order: 7, description: 'Barra de hierro forjada a partir de Mineral de Hierro.',
  },
  {
    name: 'Barra Tier 4', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar4', icon: 'assets/icon/resources/forge/bar4.png',
    scale: 2, order: 7, description: 'Barra de tier 4 forjada a partir de Mineral Tier 4.',
  },
  {
    name: 'Barra Tier 5', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar5', icon: 'assets/icon/resources/forge/bar5.png',
    scale: 2, order: 7, description: 'Barra de tier 5 forjada a partir de Mineral Tier 5.',
  },
  {
    name: 'Barra Tier 6', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar6', icon: 'assets/icon/resources/forge/bar6.png',
    scale: 2, order: 7, description: 'Barra de tier 6 forjada a partir de Mineral Tier 6.',
  },
  {
    name: 'Barra Tier 7', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar7', icon: 'assets/icon/resources/forge/bar7.png',
    scale: 2, order: 7, description: 'Barra de tier 7 forjada a partir de Mineral Tier 7.',
  },
  {
    name: 'Barra Tier 8', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar8', icon: 'assets/icon/resources/forge/bar8.png',
    scale: 2, order: 7, description: 'Barra de tier 8 forjada a partir de Mineral Tier 8.',
  },
  {
    name: 'Barra Tier 9', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar9', icon: 'assets/icon/resources/forge/bar9.png',
    scale: 2, order: 7, description: 'Barra de tier 9 forjada a partir de Mineral Tier 9.',
  },
  {
    name: 'Barra Tier 10', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'forge_bar10', icon: 'assets/icon/resources/forge/bar10.png',
    scale: 2, order: 7, description: 'Barra de tier 10 forjada a partir de Mineral Tier 10.',
  },
  {
    name: 'Gema Tier 1',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier1',
    icon: 'assets/icon/resources/gems/gem1_drop.png',
    scale: 2, order: 6,
    description: 'Gema de tier 1 obtenida al minar nodos de gema en 1-1.',
  },
  {
    name: 'Gema Tier 2', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier2', icon: 'assets/icon/resources/gems/gem2_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 2 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 3', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier3', icon: 'assets/icon/resources/gems/gem3_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 3 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 4', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier4', icon: 'assets/icon/resources/gems/gem4_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 4 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 5', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier5', icon: 'assets/icon/resources/gems/gem5_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 5 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 6', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier6', icon: 'assets/icon/resources/gems/gem6_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 6 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 7', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier7', icon: 'assets/icon/resources/gems/gem7_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 7 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 8', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier8', icon: 'assets/icon/resources/gems/gem8_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 8 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 9', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier9', icon: 'assets/icon/resources/gems/gem9_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 9 obtenida al minar nodos de gema.',
  },
  {
    name: 'Gema Tier 10', category: 'Recurso', type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'gem_tier10', icon: 'assets/icon/resources/gems/gem10_drop.png',
    scale: 2, order: 6, description: 'Gema de tier 10 obtenida al minar nodos de gema.',
  },
  {
    name: 'Carbón',
    category: 'Recurso',
    type: 'item',
    chance: 1, minQty: 1, maxQty: 1, mergeable: true,
    texture: 'crushed_stone',
    icon: 'assets/icon/resources/coal.png',
    scale: 2, order: 6,
    description: 'Carbón. Combustible para la fundición (y producto de fundir madera).',
  },
];

// ── Recetas de construcción ──────────────────────────────────────────────────
// Un item por construible de `BUILDABLES` (city-build.service). NINGÚN edificio se
// puede levantar de serie: hay que conseguir su item y pulsar "Aprender" en su ficha
// del inventario (gasta el item y desbloquea su receta para siempre, a nivel cuenta).
//
// PLACEHOLDER de iconos: todos recortan Icons.png (hoja 15×10 de frames de 32px) con
// un frame distinto solo para distinguirlos. Cambia `iconFrame` (o pon `icon` con un
// PNG suelto) cuando tengas el arte definitivo.
const _recipe = (name: string, buildType: string, iconFrame: number, desc: string): LootEntry => ({
  name,
  category: 'Receta',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: 'icons_sheet', frame: iconFrame,
  iconSheet: 'assets/icon/icons/Icons.png', iconFrame, iconFrameSize: 32, iconFrameCols: 15,
  scale: 2, order: 5,
  teachesBuild: buildType,
  description: desc,
});

const RECIPES_CATALOG: LootEntry[] = [
  _recipe('Cofre de ciudad',       'town_chest',       0,  'Planos de un cofre de ciudad: almacén compartido entre personajes.'),
  _recipe('Tienda',                'shop',             3,  'Planos de una tienda: compra y vende objetos con su propio oro.'),
  // Icono = el propio sprite de la forja del mapa (recorte 48×48 de forge_off), no la hoja Icons.
  {
    ..._recipe('Fragua',           'forge',            6,  'Planos de una fragua: produce con el tiempo, incluso sin jugar.'),
    texture: 'forge_off', frame: 0, scale: 1,
    icon: 'assets/icon/recipes/forge.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  _recipe('Forja',                 'smelter',          9,  'Planos de una forja: funde minerales y madera.'),
  _recipe('Mesa de alquimia',      'alchemy_table',    12, 'Planos de una mesa de alquimia.'),
  _recipe('Alambique',             'alembic',          20, 'Planos de un alambique.'),
  // Icono = el propio sprite del banco del mapa (34×25 centrado en 34×34), no la hoja Icons.
  {
    ..._recipe('Mesa de trabajo',  'workbench',        23, 'Planos de un banco de trabajo.'),
    texture: 'workbench', frame: 0, scale: 2,
    icon: 'assets/icon/recipes/workbench.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  // Icono = el propio sprite de la mesa de leñador (34×25 centrado en 34×34).
  {
    ..._recipe('Mesa de leñador',  'sawmill',          23, 'Planos de una mesa de leñador: sierra la madera en tablas.'),
    texture: 'sawmill', frame: 0, scale: 2,
    icon: 'assets/icon/recipes/sawmill.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  _recipe('Telar',                 'loom',             26, 'Planos de un telar.'),
  _recipe('Mesa de encantamientos','enchanting_table', 30, 'Planos de una mesa de encantamientos.'),
  _recipe('Secadero',              'drying_rack',      33, 'Planos de un secadero.'),
  _recipe('Mesa de carnicero',     'butcher_table',    36, 'Planos de una mesa de carnicero.'),
  {
    ..._recipe('Valla',            'fence',            0,  'Planos de una valla: cerca el corral y el huerto.'),
    texture: 'farm_fence', frame: 1, scale: 2,
    icon: 'assets/icon/recipes/fence.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  {
    ..._recipe('Tierra de labranza', 'farmland',       0,  'Planos de una tierra de labranza: una parcela para plantar en el huerto.'),
    texture: 'farmland', frame: 0, scale: 1,
    icon: 'assets/icon/recipes/farmland.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  {
    ..._recipe('Molino',           'windmill',         0,  'Planos de un molino: allí se compran las semillas del huerto.'),
    texture: 'farm_windmill', frame: 0, scale: 0.25,
    icon: 'assets/icon/recipes/windmill.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  {
    ..._recipe('Establo',          'stable',           0,  'Planos de un establo: allí se compran los animales de granja.'),
    texture: 'farm_stable', frame: 0, scale: 0.3,
    icon: 'assets/icon/recipes/stable.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
  {
    ..._recipe('Casa principal',   'main_house',       0,  'Planos de la casa principal: por dentro es mucho más grande de lo que parece.'),
    texture: 'main_house', frame: 0, scale: 0.3,
    icon: 'assets/icon/recipes/main_house.png',
    iconSheet: undefined, iconFrame: undefined, iconFrameSize: undefined, iconFrameCols: undefined,
  },
];

// ── Pociones (consumibles) ───────────────────────────────────────────────────
// Cualquier item con stats.healing es consumible: al usarlo cura esa vida.
// Iconos 32×32 sueltos; `texture` precargada en gamescene.preload().
const _potion = (texKey: string, file: string, name: string, heal: number): LootEntry => ({
  name,
  category: 'Poción',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: true,
  texture: texKey,
  icon: `assets/icon/resources/potions/${file}`,
  scale: 2, order: 5,
  description: `Restaura ${heal} de vida al usarla.`,
  stats: { healing: heal },
});

/** Poción de maná: `stats.mana` = maná que restaura. */
const _manaPotion = (texKey: string, file: string, name: string, mana: number): LootEntry => ({
  ..._potion(texKey, file, name, 0),
  description: `Restaura ${mana} de maná al usarla.`,
  stats: { mana },
});

const POTIONS_CATALOG: LootEntry[] = [
  _potion('heal_01', 'heal_01.png', 'Poción de Vida Pequeña', 50),
  _manaPotion('mana_01', 'mana_01.png', 'Poción de Maná Pequeña', 50),
  _potion('heal_01', 'heal_01.png', 'Poción de Vida Menor', 30),
  _potion('heal_02', 'heal_02.png', 'Poción de Vida',       75),
  _potion('heal_03', 'heal_03.png', 'Poción de Vida Mayor',  150),
];

// ── Mascotas ─────────────────────────────────────────────────────────────────
// Se equipan en el slot 'pet' (categoría 'Mascota') de la pestaña secundaria.
// `texture` es la clave del spritesheet precargado en gamescene (frame 0 = idle)
// para el sprite del drop; `iconSheet` recorta ese mismo frame en el inventario.
const _pet = (cfg: PetConfig): LootEntry => ({
  name: cfg.name,
  category: 'Mascota',
  type: 'item',
  chance: 1, minQty: 1, maxQty: 1, mergeable: false,
  texture: cfg.textureKey,
  frame: PET_ICON_FRAME,
  iconSheet: cfg.sheetPath,
  iconFrame: PET_ICON_FRAME,
  iconFrameSize: cfg.frameWidth,
  iconFrameCols: cfg.cols,
  scale: 2.5, order: 7,
  description: `Mascota: ${cfg.name}. Equípala en la pestaña secundaria para que te acompañe.`,
  petId: cfg.id,
});

const PETS_CATALOG: LootEntry[] = Object.values(PET_REGISTRY).map(_pet);

/** Sufijo del nombre de la variante de calidad de una barra de la fragua (la común no
 *  lleva). Cada variante es un item propio (se apila aparte y se guarda por nombre). */
export const BAR_RARITY_SUFFIX: Partial<Record<ItemRarity, string>> = {
  uncommon: 'superior', rare: 'refinada', epic: 'épica', legendary: 'legendaria',
};

/** Variantes de calidad de las barras (`Barra de Cobre superior`, verde…): mismas que
 *  la barra base, con su rareza. Las produce la fragua según forgeRarityOdds. */
const BAR_VARIANTS_CATALOG: LootEntry[] = RESOURCES_CATALOG
  .filter(e => e.name.startsWith('Barra '))
  .flatMap(e => (Object.entries(BAR_RARITY_SUFFIX) as [ItemRarity, string][]).map(([rarity, suffix]) => ({
    ...e,
    name: `${e.name} ${suffix}`,
    rarity,
    description: `${e.description} De calidad ${suffix}.`,
  })));

/** Variantes de calidad de las tablas (`Tabla superior`, verde…): mismos sufijos que las
 *  barras. Las saca la mesa de leñador según la racha (SawmillService.rarityOdds). */
const PLANK_VARIANTS_CATALOG: LootEntry[] = RESOURCES_CATALOG
  .filter(e => e.name.startsWith('Tabla'))
  .flatMap(e => (Object.entries(BAR_RARITY_SUFFIX) as [ItemRarity, string][]).map(([rarity, suffix]) => ({
    ...e,
    name: `${e.name} ${suffix}`,
    rarity,
    description: `${e.description} De calidad ${suffix}.`,
  })));

const _catalogSeen = new Set<string>();
export const ITEM_CATALOG: LootEntry[] = [
  ...Object.values(LOOT_TABLES)
    .flat()
    .filter(e => {
      if (e.type !== 'item' || _catalogSeen.has(e.name)) return false;
      _catalogSeen.add(e.name);
      return true;
    }),
  ...BOOTS_CATALOG,
  ...PANTS_CATALOG,
  ...ARMOUR_CATALOG,
  ...HELMET_CATALOG,
  ...WEAPON_CATALOG,
  ...STAFF_CATALOG,
  ...TOOLS_CATALOG,
  ...BAGS_CATALOG,
  ...RESOURCES_CATALOG,
  ...BAR_VARIANTS_CATALOG,
  ...PLANK_VARIANTS_CATALOG,
  ...RECIPES_CATALOG,
  ...POTIONS_CATALOG,
  ...PETS_CATALOG,
  ...FARM_CATALOG,
];

const CATALOG_BY_NAME = new Map(ITEM_CATALOG.map(e => [e.name, e]));

/** Descripción (estática) de un item por su nombre, leída del catálogo de la app.
 *  Las descripciones NO se persisten en el save ni se envían al backend: son datos
 *  locales del juego, así que se resuelven aquí al mostrarlas (ver app-item-detail). */
export function itemDescription(name: string): string | undefined {
  return CATALOG_BY_NAME.get(name)?.description;
}

// Modelo de persistencia de items: solo se guarda la IDENTIDAD (id, name) y el ESTADO
// DINÁMICO (apilado, progreso/vínculo de mascota). Todo lo demás (icono, categoría,
// stats, descripción, ranura, tipo de arma…) son datos ESTÁTICOS del catálogo de la
// app: no se guardan ni se envían al backend; se rehidratan al cargar (hydrateItem).

/** Versión ligera para persistir: identidad + campos dinámicos. Un item que no está
 *  en el catálogo (mock/legado) no se puede rehidratar, así que se guarda entero. */
export function slimItem(item: InventoryItem): InventoryItem {
  if (!CATALOG_BY_NAME.has(item.name)) return item;
  const slim: InventoryItem = { id: item.id, name: item.name };
  if (item.sum           !== undefined) slim.sum           = item.sum;
  if (item.petLevel      !== undefined) slim.petLevel      = item.petLevel;
  if (item.petExp        !== undefined) slim.petExp        = item.petExp;
  if (item.boundCharId   !== undefined) slim.boundCharId   = item.boundCharId;
  if (item.boundCharName !== undefined) slim.boundCharName = item.boundCharName;
  return slim;
}

/** Rehidrata un item guardado con sus campos estáticos del catálogo (por nombre),
 *  conservando identidad y estado dinámico. Fuera del catálogo: se deja tal cual. */
export function hydrateItem(item: InventoryItem): InventoryItem {
  const cat = CATALOG_BY_NAME.get(item.name);
  if (!cat) return item;
  return {
    ...item,
    category:        cat.category,
    icon:            cat.icon,
    iconSheet:       cat.iconSheet,
    iconFrame:       cat.iconFrame,
    iconFrameSize:   cat.iconFrameSize,
    iconFrameCols:   cat.iconFrameCols,
    iconContentSize: cat.iconContentSize,
    mergeable:       cat.mergeable,
    order:           cat.order,
    description:     cat.description,
    rarity:          cat.rarity,
    stats:           cat.stats,
    inventorySlots:  cat.inventorySlots,
    petId:           cat.petId,
    weaponKind:      cat.weaponKind,
    teachesBuild:    cat.teachesBuild,
  };
}

/** Drop activo en el suelo (sprite + datos + función para recogerlo). */
export interface ActiveDrop {
  sprite: Phaser.Physics.Arcade.Sprite;
  loot: LootEntry;
  collect: () => void;
}

export class GridDrops {

  /** Drops que están ahora mismo en el suelo (para que la mascota los busque). */
  private readonly activeDrops: ActiveDrop[] = [];

  constructor(
    private player: Player,
    private mainScene: Phaser.Scene,
    private inventoryService: InventoryService,
    private playerState: PlayerStateService,
    private charStats?: CharacterStatsService,
    private world?: WorldService,
    private dominion?: MapDominionService,
  ) {
    this.mainScene.events.on('enemyDied', ({ position, type }: { position: Phaser.Math.Vector2, type: string }) => {
      // Bonus de EXP (CHR + equipo): % sobre la EXP base del enemigo.
      const expMult = 1 + (this.charStats?.currentExpBonus ?? 0) / 100;
      // `killExp` del mapa manda sobre la tabla (slimes del arranque en Asgard).
      const map = this.world?.getCurrentMap();
      const baseExp = map?.killExp?.[type]
        ?? Math.round((EXP_REWARDS[type] ?? 10) * mapEnemyScale(map?.id, type).exp);
      this.playerState.addExp(Math.round(baseExp * expMult), true);
      const drops = this.rollDrops(type);
      // El botín sale despedido desde el enemigo (`from`) y aterriza a cierta
      // distancia, en vez de quedarse pegado al punto de muerte.
      drops.forEach(loot => { try { this.spawnDrop(position, loot, position); } catch (e) { console.error('Drop error:', e); } });
    });
  }

  private rollDrops(enemyType: string): LootEntry[] {
    const table = LOOT_TABLES[enemyType] ?? LOOT_TABLES['default'];
    const charBonus     = this.charStats?.currentDropRateBonus ?? 0;
    const mapModifier   = this.world?.getCurrentMap()?.dropRateModifier ?? 1.0;
    // Mapa dominado (barra de dominio al 100%) → bonus de botín permanente en este mapa.
    const dominionMult  = this.dominion?.dropMultiplier(this.world?.getCurrentMap()?.id) ?? 1;
    const multiplier    = (1 + charBonus / 100) * mapModifier * dominionMult;
    // Tabla propia del enemigo + drops comunes a todos.
    const pool = COMMON_DROPS.length ? [...table, ...COMMON_DROPS] : table;
    const result: LootEntry[] = [];
    for (const entry of pool) {
      if (entry.type !== 'item') {
        // Oro/monedas especiales: sin bonus (el oro escala por tier del enemigo y, en
        // mapas que reescalan a otro tier —Dunaris—, por el mismo factor que la EXP).
        if (Math.random() < entry.chance) {
          if (entry.type === 'currency') {
            // El montón se tira YA para que la moneda del suelo sea la que toca:
            // cada metal = 100 del anterior: cobre → plata → oro → azul → morado.
            const k = mapEnemyScale(this.world?.getCurrentMap()?.id, enemyType).exp;
            const qty = Phaser.Math.Between(Math.round(entry.minQty * k), Math.round(entry.maxQty * k));
            result.push({ ...entry, minQty: qty, maxQty: qty, ...COIN_DROP[coinMetalFor(qty)] });
            continue;
          }
          result.push(entry);
        }
        continue;
      }
      // Bonus de botín con DESBORDAMIENTO (como el multi-drop de minería): la
      // probabilidad final puede superar 1 → floor(x) copias seguras + el decimal
      // como probabilidad de una copia extra. Antes se capaba a 1 y el bonus era
      // inútil en materiales con chance 1.0 (el caso de casi todos los drops).
      const finalChance = entry.chance * multiplier;
      const copies = Math.floor(finalChance) + (Math.random() < finalChance % 1 ? 1 : 0);
      for (let i = 0; i < copies; i++) result.push(entry);
    }
    return result;
  }

  /**
   * Suelta un item del inventario al suelo. Construye un LootEntry a partir del
   * InventoryItem y, si su textura no está cargada, la carga al vuelo (la imagen
   * suelta `icon`, o el spritesheet `iconSheet`) antes de spawnear.
   */
  dropInventoryItem(position: Phaser.Math.Vector2, item: InventoryItem, opts: { from?: Phaser.Math.Vector2; thrown?: boolean } = {}): void {
    const sheet     = item.iconSheet;
    const frameSize = item.iconFrameSize ?? 32;
    const key       = `invdrop:${sheet ?? item.icon ?? item.name}`;

    const loot: LootEntry = {
      name: item.name,
      category: item.category,
      type: 'item',
      chance: 1,
      minQty: item.sum ?? 1,
      maxQty: item.sum ?? 1,
      mergeable: !!item.mergeable,
      texture: key,
      frame: sheet ? (item.iconFrame ?? 0) : 0,
      icon: item.icon,
      iconSheet: item.iconSheet,
      iconFrame: item.iconFrame,
      iconFrameSize: item.iconFrameSize,
      iconFrameCols: item.iconFrameCols,
      iconContentSize: item.iconContentSize,
      scale: frameSize >= 64 ? 1 : 2,
      order: item.order ?? 5,
      description: item.description,
      stats: item.stats,
      inventorySlots: item.inventorySlots,
      petId: item.petId,
      weaponKind: item.weaponKind,
      teachesBuild: item.teachesBuild,
      rarity: item.rarity,
      sourceItem: { ...item },
      thrown: opts.thrown,
    };
    const spawn = () => this.spawnDrop(position, loot, opts.from);

    if (this.mainScene.textures.exists(key)) {
      spawn();
      return;
    }

    if (sheet) {
      this.mainScene.load.spritesheet(key, sheet, { frameWidth: frameSize, frameHeight: frameSize });
    } else if (item.icon) {
      this.mainScene.load.image(key, item.icon);
    } else {
      spawn();  // sin arte: usa el fallback del nombre
      return;
    }
    this.mainScene.load.once('complete', spawn);
    this.mainScene.load.start();
  }

  /** `dir` (radianes, opcional, solo con `from`): en vez de dispersarse en 360°, el drop
   *  sale disparado en un abanico de 180° centrado en esa dirección y más lejos. Lo usa
   *  la recolección para lanzarlo por delante del jugador: así no cae encima de él (no
   *  se autorrecoge) y se ve salir. */
  spawnDrop(position: Phaser.Math.Vector2, loot: LootEntry, from?: Phaser.Math.Vector2, dir?: number): void {
    // Con la carga perezosa de equipo, la hoja LPC `*_main` que usa el drop puede no
    // estar cargada (solo se carga lo equipado) → el sprite saldría en blanco. Si la
    // textura falta pero hay un PNG `icon` (el mismo del inventario), se usa ese:
    // se carga al vuelo y se re-spawnea con frame 0 y escala adecuada para 32×32.
    if (!this.mainScene.textures.exists(loot.texture) && loot.icon) {
      const key = `icondrop:${loot.icon}`;
      // 2.5 = tamaño de un icono 32×32 en el suelo (la escala del equipo LPC es para su
      // hoja, no vale aquí). Los materiales de enemigo (`enemydrop:`) ya traen la suya
      // pensada para el icono (p.ej. el ojo de slime, más pequeño): se respeta.
      const iconScale = loot.texture?.startsWith('enemydrop:') ? (loot.scale ?? 2.5) : 2.5;
      const iconLoot: LootEntry = { ...loot, texture: key, frame: 0, scale: iconScale };
      if (this.mainScene.textures.exists(key)) {
        this.spawnDrop(position, iconLoot, from, dir);
      } else {
        this.mainScene.load.image(key, loot.icon);
        this.mainScene.load.once('complete', () => this.spawnDrop(position, iconLoot, from, dir));
        this.mainScene.load.start();
      }
      return;
    }

    // Punto de caída: cuando hay un origen (`from`, p.ej. el enemigo al morir) el
    // botín se dispersa de forma radial a cierta distancia para no amontonarse
    // sobre el cadáver; sin origen mantiene un pequeño jitter alrededor del punto.
    let offsetX: number;
    let offsetY: number;
    if (from && loot.thrown) {
      // Tirado por el jugador: `position` ya es el punto de caída (lejos de él).
      offsetX = 0;
      offsetY = 0;
    } else if (from) {
      const angle = dir !== undefined
        ? dir + Phaser.Math.FloatBetween(-Math.PI / 2, Math.PI / 2)   // abanico de 180°
        : Math.random() * Math.PI * 2;
      const dist  = dir !== undefined ? Phaser.Math.Between(64, 110) : Phaser.Math.Between(48, 90);
      offsetX = Math.cos(angle) * dist;
      offsetY = Math.sin(angle) * dist * 0.6;   // achatado para perspectiva isométrica
    } else {
      offsetX = Phaser.Math.Between(-40, 40);
      offsetY = Phaser.Math.Between(-20, 20);
    }
    const targetX = position.x + offsetX;
    const targetY = position.y + offsetY;

    const sprite = this.mainScene.physics.add.sprite(
      from ? from.x : targetX,
      from ? from.y : targetY,
      loot.texture,
      loot.frame ?? 0,
    );
    sprite.setDepth(1);
    sprite.setAlpha(0);
    sprite.setScale(0);
    (sprite.body as Phaser.Physics.Arcade.Body).enable = false;

    if (loot.animKey) sprite.play(loot.animKey);

    // Si nace con un origen (`from`), sale volando hacia su punto de caída en un
    // arco, en vez de aparecer ya en el sitio. X y Y se animan por separado para no
    // pisarse: X avanza recto y Y describe una parábola (sube y aterriza).
    if (from) {
      this.mainScene.tweens.add({
        targets: sprite,
        x: targetX,
        duration: 420,
        ease: 'Quad.Out',
      });
      const peak = Math.min(from.y, targetY) - 48;
      this.mainScene.tweens.chain({
        targets: sprite,
        tweens: [
          { y: peak,    duration: 180, ease: 'Quad.Out' },   // expulsión hacia arriba
          { y: targetY, duration: 240, ease: 'Quad.In'  },   // caída y aterrizaje
        ],
      });
    }

    // Animación de aparición; collider activo solo al terminar para evitar
    // recogida instantánea cuando el jugador está encima del spawn point.
    this.mainScene.tweens.add({
      targets: sprite,
      alpha: 1,
      scaleX: loot.scale,
      scaleY: loot.scale,
      duration: 250,
      ease: 'Back.Out',
      onComplete: () => {
        (sprite.body as Phaser.Physics.Arcade.Body).enable = true;
        let collected = false;
        const entry: ActiveDrop = { sprite, loot, collect: () => {} };
        const collect = () => {
          if (collected) return;
          collected = true;
          this.mainScene.physics.world.removeCollider(collider);
          const i = this.activeDrops.indexOf(entry);
          if (i !== -1) this.activeDrops.splice(i, 1);
          this.collectDrop(sprite, loot);
        };
        entry.collect = collect;
        // Tirado a mano: no se recoge solo hasta que el jugador se haya alejado (así no
        // vuelve a la mochila al instante si cae cerca) ni si no cabe en el inventario.
        let armed = !loot.thrown;
        const ARM_DIST = 72;
        const armCheck = () => {
          if (!sprite.active) { this.mainScene.events.off('update', armCheck); return; }
          const p = this.player.getSprite();
          if (Phaser.Math.Distance.Between(p.x, p.y, sprite.x, sprite.y) > ARM_DIST) {
            armed = true;
            this.mainScene.events.off('update', armCheck);
          }
        };
        if (!armed) {
          this.mainScene.events.on('update', armCheck);
          sprite.once(Phaser.GameObjects.Events.DESTROY, () => this.mainScene.events.off('update', armCheck));
        }
        const collider = this.mainScene.physics.add.overlap(
          this.player.getSprite(),
          sprite,
          collect,
          () => armed && (!loot.thrown || this.inventoryService.hasSpaceFor(loot)),
        );
        sprite.setInteractive();
        sprite.on('pointerdown', collect);
        this.activeDrops.push(entry);
      },
    });
  }

  /**
   * Drop recogible más cercano a (x, y) dentro de `radius`, o null. La mascota lo
   * usa para decidir a por cuál ir: el oro siempre cuenta; los items solo si hay
   * hueco en el inventario (si no, la mascota los ignora).
   */
  nearestCollectableDrop(x: number, y: number, radius: number): ActiveDrop | null {
    let best: ActiveDrop | null = null;
    let bestDist = radius;
    for (const d of this.activeDrops) {
      if (!d.sprite.active) continue;
      if (d.loot.thrown) continue;   // lo tiró el jugador: la mascota no se lo devuelve
      if (d.loot.type === 'item' && !this.inventoryService.hasSpaceFor(d.loot)) continue;
      const dist = Phaser.Math.Distance.Between(x, y, d.sprite.x, d.sprite.y);
      if (dist <= bestDist) { bestDist = dist; best = d; }
    }
    return best;
  }

  /** Chispa dorada de recogida: anillo + destellitos radiales en el punto del drop.
   *  Refuerza el bucle core (recoger loot) con un "pop" satisfactorio y barato. */
  private spawnPickupSparkle(x: number, y: number): void {
    const ring = this.mainScene.add.circle(x, y, 6, 0xfff2a8, 0);
    ring.setStrokeStyle(2, 0xffe680, 0.9);
    ring.setDepth(6000);
    this.mainScene.tweens.add({
      targets: ring, scale: 2.6, alpha: 0, duration: 260, ease: 'Quad.easeOut',
      onComplete: () => ring.destroy(),
    });
    for (let i = 0; i < 4; i++) {
      const s = this.mainScene.add.circle(x, y, Phaser.Math.Between(2, 4), 0xffffff, 1);
      s.setDepth(6000);
      const ang  = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const dist = Phaser.Math.Between(14, 28);
      this.mainScene.tweens.add({
        targets: s, x: x + Math.cos(ang) * dist, y: y + Math.sin(ang) * dist - 10,
        alpha: 0, scale: 0.2, duration: Phaser.Math.Between(220, 340), ease: 'Quad.easeOut',
        onComplete: () => s.destroy(),
      });
    }
  }

  private collectDrop(sprite: Phaser.Physics.Arcade.Sprite, loot: LootEntry): void {
    sprite.disableBody(false, false);
    this.spawnPickupSparkle(sprite.x, sprite.y);

    this.mainScene.tweens.add({
      targets: sprite,
      alpha: 0,
      y: sprite.y - 30,
      scaleX: sprite.scaleX * 0.4,
      scaleY: sprite.scaleY * 0.4,
      duration: 200,
      ease: 'Power2',
      onComplete: () => sprite.destroy(),
    });

    const qty = Phaser.Math.Between(loot.minQty, loot.maxQty);

    if (loot.type === 'currency') {
      // Hitos de exploración que escalan por moneda recogida (todos de cuenta, RunProgress):
      //  · monedako  → +500 de oro plano
      //  · naranja   → +10% de tus estrellas/seg actuales, en ORO
      //  · inflacion → +20% de tus estrellas/seg actuales, en ESTRELLAS
      // naranja/inflacion pasan por feedbackBonus (TOPE SUAVE, ver FEEDBACK_SOFT_CAP): son
      // bonos '% de tu producción', así que sin tope compondrían geométricamente.
      const rp = this.mainScene.game.registry.get(REGISTRY_KEYS.RUN_PROGRESS);
      const monedako = rp?.has('monedako') ? 500 : 0;
      const naranja  = rp?.has('naranja')  ? (rp.feedbackBonus?.(0.10) ?? 0) : 0;
      this.playerState.collectCoins(qty + monedako + naranja, true);
      if (rp?.has('inflacion')) {
        const stars = rp.feedbackBonus?.(0.20) ?? 0;
        if (stars > 0) rp.collectStars(stars);
      }
      this.mainScene.game.registry.get(REGISTRY_KEYS.AUDIO)?.play('coin');
      return;
    }

    if (loot.type === 'special') {
      this.playerState.collectSpecialCoins(qty);
      this.mainScene.game.registry.get(REGISTRY_KEYS.AUDIO)?.play('coin');
      return;
    }

    // Objeto soltado desde la mochila/equipo/cofre: vuelve íntegro (rareza, vínculo, etc.).
    if (loot.sourceItem) {
      this.inventoryService.addDroppedItem({ ...loot.sourceItem });
      this.mainScene.game.registry.get(REGISTRY_KEYS.AUDIO)?.play('pickup');
      return;
    }

    const item: InventoryItem = {
      id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: loot.name,
      category: loot.category,
      icon: loot.icon,
      iconSheet: loot.iconSheet,
      iconFrame: loot.iconFrame,
      iconFrameSize: loot.iconFrameSize,
      iconFrameCols: loot.iconFrameCols,
      iconContentSize: loot.iconContentSize,
      mergeable: loot.mergeable,
      sum: loot.mergeable ? qty : undefined,
      order: loot.order,
      description: loot.description,
      stats: loot.stats,
      inventorySlots: loot.inventorySlots,
      petId: loot.petId,
      weaponKind: loot.weaponKind,
    };
    this.inventoryService.addDroppedItem(item);
    this.mainScene.game.registry.get(REGISTRY_KEYS.AUDIO)?.play('pickup');
  }
}
