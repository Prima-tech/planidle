import { ENEMY_REGISTRY, tierScale, tierLevel } from '../../enemy/enemy-config';

export type EnemyBehavior = 'passive' | 'aggressive';

export interface SpawnZone {
  tileX: number;
  tileY: number;
  width: number;
  height: number;
}

export interface SpawnConfig {
  enemyType: string;
  zone: SpawnZone;
  maxCount: number;
  behavior: EnemyBehavior;
  visionRadius: number;
}

/** Grupo de enemigos ligado a una misión: solo existe mientras `untilQuest` siga sin
 *  cobrar (y esté en la cadena del personaje). Al cobrarla dejan de reaparecer; los que
 *  queden vivos se quedan hasta que los mates. */
export interface QuestSpawnConfig extends SpawnConfig {
  untilQuest: string;
  /** Si está: el grupo no aparece hasta cobrar esta otra misión (p.ej. el slime gigante
   *  sale al terminar la primera cacería). */
  fromQuest?: string;
  /** Si está: dejan de reaparecer en cuanto el personaje llega a este nivel (aunque la
   *  misión siga sin cobrar). Los vivos se quedan hasta que los mates. */
  untilLevel?: number;
  /** Si está: el grupo no aparece hasta que su NPC te DA esta misión (hablarle). */
  fromQuestGiven?: string;
  /** Entran andando desde el borde DERECHO de la pantalla (nacen justo fuera de la vista,
   *  a la altura de su zona) y caminan hasta su zona. */
  enterFromRight?: boolean;
}

export interface SpawnTracker {
  config: SpawnConfig;
  /** Grupo de misión (ver QuestSpawnConfig): misión que lo apaga al cobrarse, y la que
   *  lo enciende (sin ella, desde el principio). */
  untilQuest?: string;
  fromQuest?: string;
  fromQuestGiven?: string;
  count: number;
  /** Altas ya programadas (entrada escalonada) que aún no han nacido. */
  queued?: number;
  /** Respawns por muerte en cola (timer de 20s corriendo). El bucle de relleno los
   *  cuenta como ocupados para NO adelantar el respawn rellenando el hueco al instante. */
  pending?: number;
}

export interface PortalConfig {
  tilePos: { x: number; y: number };
  targetMapId: string;
  /** 'next' = avanza (verde/rojo según desbloqueo); 'back' = retrocede (azul). */
  direction: 'next' | 'back';
  /** Portal SELLADO: hasta marcar este flag de UnlockService está bloqueado (rojo, no
   *  transitable); al acercarse el botón pasa a "interactuar" y pide su coste para abrirlo. */
  unlockFlag?: string;
  unlockScope?: 'char' | 'global';
  /** Materiales para abrirlo (nombre de item en el inventario + cantidad). */
  unlockCost?: { name: string; qty: number }[];
  /** Portal BLOQUEADO hasta cobrar esta misión (rojo y no transitable; al tocarlo avisa
   *  de qué misión falta). No bloquea si la misión no está en la cadena del personaje. */
  requiresQuest?: string;
  /** Portal BLOQUEADO hasta que el NPC te DÉ esta misión (hablarle). Avisa de con quién
   *  hablar. No bloquea si la misión no está en la cadena del personaje. */
  requiresQuestGiven?: string;
  /** Casilla del mapa destino donde aparece el jugador (sin ella: la entrada oficial del
   *  mapa). Para entradas en mitad de un mapa, como la boca de una cueva: al salir de la
   *  cueva se vuelve a su puerta, no al inicio del mapa. */
  arriveAt?: { x: number; y: number };
}

export interface TilesetConfig {
  key: string;
  image: string;
  name: string;
}

export interface MapConfig {
  id: string;
  name: string;
  tilemapKey: string;
  tilemapJson: string;
  tilesetKey: string;
  tilesetImage: string;
  tilesetName: string;
  extraTilesets?: TilesetConfig[];
  spawns: SpawnConfig[];
  /** Enemigos de misión, aparte de `spawns`: el mapa NO cuenta como zona de combate por
   *  ellos (actividad AFK, panel del mapa…). Hoy: los slimes del arranque en Asgard. */
  questSpawns?: QuestSpawnConfig[];
  /** EXP por baja a mano en ESTE mapa (por tipo de enemigo); manda sobre EXP_REWARDS. */
  killExp?: Record<string, number>;
  /** Respawn base (ms) de enemigos de este mapa; sin definir: ENEMY_RESPAWN_MS. */
  respawnMs?: number;
  /** Tier de dificultad del mapa (TIER_* en enemy-config). Sin definir: el de cada enemigo.
   *  Si difiere del tier propio del enemigo, se reescalan su vida, daño, EXP y oro (Dunaris
   *  reutiliza los tipos de la Tierra en los tiers 9-16). */
  enemyTier?: number;
  portals: PortalConfig[];
  spawnPos?: { x: number; y: number };
  dropRateModifier?: number;  // multiplicador sobre la chance base de items (default 1.0)
  mineTier?: number;          // tier de minería de las menas de este mapa (default 1)
  gemTier?: number;           // tier de gemas (nodo aparte); sin él, no spawnean gemas
  treeTier?: number;          // tier de árboles de este mapa (default 1)
  /** Casilla del CAPATAZ de la mina automática (MineService): hablar con él abre su ventana. */
  mineForeman?: { x: number; y: number };
  /** Cueva automática (CaveWorksService): casilla de la TOLVA, donde acaban las vías. Con esto el
   *  mapa permite montar taladros, raíles y gólems. */
  caveWorks?: { hopper: { x: number; y: number } };
  /** Menas a la vez SIN mejoras de mapa (default 1). Las cavernas de minería traen más. */
  oreBase?: number;
  /** Bioma de lo que rodea al jugador (entorno generado, clima). Sin definir: se deduce del
   *  tileset. Lo fija Asgard según el anillo del planeta donde está la nave. */
  biome?: MapBiome;
}

export type MapBiome = 'grasslands' | 'desert';

const W1_HOME_TILESET = {
  tilemapKey:   'w1-home',
  tilemapJson:  'assets/tilemaps/W1/home01.tmj',
  tilesetKey:   'w1-ground-grasss',
  tilesetImage: 'assets/tilemaps/W1/ground_grasss.png',
  tilesetName:  'ground_grasss',
};

// Mapas generados por tools/mapgen (npm run gen:maps). Cada uno usa césped + agua (Water_coasts).
const GEN_WATER: TilesetConfig = {
  key: 'gen-water-coasts', name: 'Water_coasts',
  image: 'assets/tilemaps/biomas/grasslands/Water_coasts.png',
};
const GEN_WATER_DETAIL: TilesetConfig = {
  key: 'gen-water-detail', name: 'Water_detilazation',
  image: 'assets/tilemaps/biomas/grasslands/water_detilazation.png',
};
const GEN_TREES: TilesetConfig = {
  key: 'gen-trees-rocks', name: 'Trees_rocks',
  image: 'assets/tilemaps/biomas/grasslands/Trees_rocks.png',
};
const GEN_DETAILS: TilesetConfig = {
  key: 'gen-details', name: 'Details',
  image: 'assets/tilemaps/biomas/grasslands/Details.png',
};
/** Tileset/tilemap de un mapa generado. El portal de avance va en (width-3, 2): ver manifest.mjs. */
const gen = (id: string) => ({
  tilemapKey:   `gen-${id}`,
  tilemapJson:  `assets/tilemaps/generated/${id}.tmj`,
  tilesetKey:   'gen-ground-grasss',
  tilesetImage: 'assets/tilemaps/biomas/grasslands/ground_grasss.png',
  tilesetName:  'ground_grasss',
  extraTilesets: [GEN_WATER, GEN_WATER_DETAIL, GEN_TREES, GEN_DETAILS],
});

/** Mapa pintado en dradis con el bioma DESIERTO (pestaña Mapas → `npm run maps -- <id>` en apps/dradis).
 *  Los nombres de tileset son los que escribe export-maps.mjs; sus PNG los copia el mismo script
 *  a biomas/desert. Los objetos (capa «Objetos») cargan sus imágenes solos desde el .tmj. */
const dradisDesert = (id: string) => ({
  tilemapKey:   `dradis-${id}`,
  tilemapJson:  `assets/tilemaps/dradis/${id}.tmj`,
  tilesetKey:   'desert-ground-grass',
  tilesetImage: 'assets/tilemaps/biomas/desert/Ground_grass.png',
  tilesetName:  'desert_Ground_grass',
  extraTilesets: [{ key: 'desert-water-coasts', name: 'desert_Water_coasts', image: 'assets/tilemaps/biomas/desert/Water_coasts.png' }],
});

/** Mapa pintado en dradis con el bioma BOSQUE (mismo esquema que dradisDesert; tilesets de
 *  export-maps.mjs, PNG en biomas/forest). El agua lisa va en su propio tileset de 1 tile. */
const dradisForest = (id: string) => ({
  tilemapKey:   `dradis-${id}`,
  tilemapJson:  `assets/tilemaps/dradis/${id}.tmj`,
  tilesetKey:   'forest-ground-grass',
  tilesetImage: 'assets/tilemaps/biomas/forest/Ground_grass.png',
  tilesetName:  'forest_Ground_grass',
  extraTilesets: [
    { key: 'forest-water-coasts', name: 'forest_Water_coasts', image: 'assets/tilemaps/biomas/forest/Water_coasts.png' },
    { key: 'forest-water',        name: 'forest_Water',        image: 'assets/tilemaps/biomas/forest/Water.png' },
    // Mesetas altas (montañas) del bosque; los mapas sin mesetas no lo traen y Phaser lo ignora.
    { key: 'forest-cliff',        name: 'forest_Cliff',        image: 'assets/tilemaps/biomas/forest/Cliff.png' },
  ],
});

/** Mapa pintado en dradis con el bioma CUEVA (roca, suelo y lava; tilesets de export-maps.mjs,
 *  PNG en biomas/cave). Bajo tierra: fuera del mapa se ve negro y no hay día/noche ni clima
 *  (gamescene lo deduce del tileset, ver biomeOf). `file` = nombre del .tmj sin extensión. */
const dradisCave = (file: string) => ({
  tilemapKey:   `dradis-${file}`,
  tilemapJson:  `assets/tilemaps/dradis/${file}.tmj`,
  tilesetKey:   'cave-ground',
  tilesetImage: 'assets/tilemaps/biomas/cave/Ground.png',
  tilesetName:  'cave_Ground',
  extraTilesets: [
    { key: 'cave-lava-coasts', name: 'cave_Lava_coasts', image: 'assets/tilemaps/biomas/cave/Lava_coasts.png' },
    { key: 'cave-lava',        name: 'cave_Lava',        image: 'assets/tilemaps/biomas/cave/Lava.png' },
  ],
});

/** Portal de salida (esquina superior-izquierda) — devuelve al Modo Mundo (runner).
 *  La WorldRunScene reposiciona al jugador en la ENTRADA de este mapa (su hito de
 *  distancia en RUN_UNLOCK_POINTS); por eso aquí no hace falta indicar destino. */
const exitPortal  = (pos = { x: 2, y: 2 }): PortalConfig => ({ tilePos: pos, targetMapId: 'world-run', direction: 'back' });
/** Portal de avance — x debe coincidir con width-3 del mapa generado (manifest.mjs) — naranja */
const nextPortal  = (targetMapId: string, x = 17, y = 2): PortalConfig => ({ tilePos: { x, y }, targetMapId, direction: 'next' });

interface GenLevelOpts {
  id: string; w: number; h: number;          // w/h DEBEN coincidir con manifest.mjs
  back: string; next?: string;
  enemyType: string; maxCount: number; behavior: EnemyBehavior; visionRadius: number;
  mineTier?: number;                          // tier de las menas (default 1)
  gemTier?: number;                           // tier de gemas (nodo aparte; sin él, no hay gemas)
  treeTier?: number;                          // tier de árboles (default 1)
  respawnMs?: number;                         // respawn base de enemigos (default ENEMY_RESPAWN_MS)
  enemyTier?: number;                         // tier de dificultad (default: el del enemigo)
  exitPos?: { x: number; y: number };         // portal de salida (default 2,2: arriba a la izquierda)
  nextPos?: { x: number; y: number };         // portal de avance (default w-3,2: arriba a la derecha)
  extraPortals?: PortalConfig[];              // entradas aparte de la ruta (p. ej. la boca de una cueva)
}
/** Nivel generado: spawn en el centro (como el hogar) y enemigos alrededor del spawn. */
const genLevel = (o: GenLevelOpts): MapConfig => {
  const cx = Math.floor(o.w / 2), cy = Math.floor(o.h / 2);
  // El portal de salida (esquina) devuelve al runner en la entrada de ESTE mapa.
  // `o.back` (mapa anterior) se conserva como dato, pero ya no es el destino: en el
  // Modo Mundo se avanza corriendo hasta la entrada de cada mapa, no encadenando.
  const portals = [exitPortal(o.exitPos)];
  if (o.next) portals.push(nextPortal(o.next, o.nextPos?.x ?? o.w - 3, o.nextPos?.y ?? 2));
  if (o.extraPortals) portals.push(...o.extraPortals);
  return {
    ...gen(o.id),
    id: o.id, name: o.id,
    mineTier: o.mineTier,
    gemTier: o.gemTier,
    treeTier: o.treeTier,
    respawnMs: o.respawnMs,
    enemyTier: o.enemyTier,
    spawnPos: { x: cx, y: cy },
    spawns: [{
      enemyType: o.enemyType,
      zone: { tileX: cx - 4, tileY: cy - 4, width: 8, height: 8 },
      maxCount: o.maxCount, behavior: o.behavior, visionRadius: o.visionRadius,
    }],
    portals,
  };
};

/** Tiempo (ms) que tarda en reaparecer un enemigo tras morir otro (respawn).
 *  Constante global: la usa gamescene al programar el respawn y el panel del HUD
 *  para mostrar la "velocidad de respawn". */
export const ENEMY_RESPAWN_MS = 20000;

/** Factores de escala (vida, daño, EXP/oro) de un tipo de enemigo en un mapa: 1 salvo que
 *  el mapa tenga `enemyTier` distinto del tier del enemigo. Élite/oblivion usan el de su base. */
export function mapEnemyScale(mapId: string | undefined, enemyType: string): { hp: number; dmg: number; exp: number } {
  const tier = mapId ? MAP_REGISTRY[mapId]?.enemyTier : undefined;
  if (!tier) return { hp: 1, dmg: 1, exp: 1 };
  const base = enemyType.replace(/_(elite|oblivion|big)$/, '');
  return tierScale(ENEMY_REGISTRY[base], tier);
}

/** Config del enemigo tal como lucha en ESE mapa (vida y daño reescalados al tier del mapa). */
export function enemyConfigForMap<T extends { type: string; hp: number; damage: number }>(cfg: T, mapId: string | undefined): T {
  if (!cfg) return cfg;
  const k = mapEnemyScale(mapId, cfg.type);
  if (k.hp === 1 && k.dmg === 1) return cfg;
  return { ...cfg, hp: Math.round(cfg.hp * k.hp), damage: Math.round(cfg.damage * k.dmg) };
}

/** Nivel recomendado para entrar en un mapa (por su tier o el de su primer enemigo). */
export function mapRecommendedLevel(mapId: string): number | null {
  const m = MAP_REGISTRY[mapId];
  if (!m) return null;
  const tier = m.enemyTier ?? ENEMY_REGISTRY[m.spawns[0]?.enemyType ?? '']?.tier;
  return tier ? tierLevel(tier) : null;
}

/** Respawn base de enemigos de un mapa (override por mapa o el global). */
export function enemyRespawnBaseMs(mapId: string): number {
  return MAP_REGISTRY[mapId]?.respawnMs ?? ENEMY_RESPAWN_MS;
}

/** Tiempo (ms) que tarda en reaparecer una mena (roca de minería). El mapa tiene un
 *  máximo de menas a la vez (base 1) y cada ORE_RESPAWN_MS aparece una nueva hasta el
 *  máximo. Lo reducen las mejoras de mapa ("Respawn de menas"). */
export const ORE_RESPAWN_MS = 50000;

/** Respawn de GEMAS: tras desbloquearlas en la ventana de mapa, aparece como máximo 1
 *  por mapa, en un tiempo ALEATORIO entre min y max. Ambos extremos se reducen con
 *  mejoras de mapa ("Reaparición mín./máx. de gema"). */
export const GEM_RESPAWN_MIN_MS = 60000;   // 60 s
export const GEM_RESPAWN_MAX_MS = 300000;  // 5 min

/** Respawn de ÁRBOLES (tala): máx. 1 base por mapa, uno nuevo cada TREE_RESPAWN_MS hasta
 *  el máximo. Lo reducen las mejoras de mapa ("Respawn de árboles"). Réplica de las menas. */
export const TREE_RESPAWN_MS = 50000;

export const MAP_ELITE_THRESHOLD: Record<string, number> = {
  'hogar': 999,
  '1-1':   10,
  '1-2':   12,
  '1-3':   15,
  '1-4':   15,
  '1-5':   18,
  '1-6':   20,
  '1-7':   20,
  '1-8':   25,
};

export const MAP_OBLIVION_THRESHOLD: Record<string, number> = {
  '1-1':  3,
  '1-2':  3,
  '1-3':  4,
  '1-4':  4,
  '1-5':  5,
  '1-6':  5,
  '1-7':  5,
  '1-8':  6,
};

/** NÚCLEO de Asgard (la nave) dentro de su mapa, en casillas. El mapa que carga el juego mide
 *  el DOBLE (200×150): el núcleo pintado en dradis (100×75) va en el centro, elevado como una
 *  meseta, y lo rodea un anillo del bioma del planeta con dos bajadas (izquierda y derecha).
 *  El anillo lo genera el exportador de dradis (scripts/export-maps.mjs, RING): si cambia allí,
 *  cambia aquí. Solo se construye dentro del núcleo. */
export const ASGARD_CORE = { x: 50, y: 37, w: 100, h: 75 };

/** Planeta donde arranca la nave y bioma del anillo de Asgard en cada planeta. */
export const HOME_PLANET = 'mundo';
export const PLANET_BIOME: Record<string, MapBiome> = { mundo: 'grasslands', dunaris: 'desert' };

/** Asgard (la nave) posada en un planeta: el NÚCLEO es siempre el mismo (lo construido, los
 *  NPC, todo); solo cambia el anillo de bioma que lo rodea. Cada anillo es un .tmj que genera
 *  el exportador de dradis («Asgard@<bioma>.tmj»; el del bioma propio es «Asgard.tmj»). */
export function asgardOn(planetId: string): MapConfig {
  const base = MAP_REGISTRY['hogar'];
  const biome = PLANET_BIOME[planetId] ?? 'grasslands';
  if (biome === 'grasslands') return { ...base, biome };
  return {
    ...base,
    biome,
    tilemapKey: `${base.tilemapKey}@${biome}`,
    tilemapJson: base.tilemapJson.replace(/\.tmj$/, `@${biome}.tmj`),
    extraTilesets: [...(base.extraTilesets ?? []), SHIP_WALL_TILESET, ...RING_TILESETS[biome]],
  };
}
/** Pared de la nave sin hierba al pie (la genera el exportador para los anillos de otro bioma). */
const SHIP_WALL_TILESET: TilesetConfig = { key: 'ship-wall', name: 'ship_wall', image: 'assets/tilemaps/biomas/grasslands/ship_wall.png' };
/** Tilesets del anillo de cada bioma (los nombres son los que escribe export-maps.mjs). */
const RING_TILESETS: Record<Exclude<MapBiome, 'grasslands'>, TilesetConfig[]> = {
  desert: [
    { key: 'desert-ground-grass', name: 'desert_Ground_grass', image: 'assets/tilemaps/biomas/desert/Ground_grass.png' },
    { key: 'desert-water-coasts', name: 'desert_Water_coasts', image: 'assets/tilemaps/biomas/desert/Water_coasts.png' },
  ],
};

/** Enemigo de cada mapa de Dunaris (2-1 … 2-8). */
const DUNARIS_ENEMIES = ['rats1', 'slime4', 'orc1', 'goobling1', 'gnoll1', 'lizard1', 'goobling2', 'golem1'];

export const MAP_REGISTRY: Record<string, MapConfig> = {

  // Asgard = núcleo pintado en dradis (pestaña Mapas, «Asgard» 100×75) + anillo de bioma generado
  // al exportar (`npm run maps -- asgard` en apps/dradis) → mapa de 200×150 con el núcleo en
  // ASGARD_CORE. Las coordenadas de aquí son del mapa COMPLETO. Historial de distribuciones
  // (las construcciones guardadas se migran, ver ASGARD_LAYOUT en city-build.service):
  // v1 50×80 · v2 100×75 (+25 en X) · v3 200×150 con anillo (+50 en X, +37 en Y).
  // Tilesets grasslands + escaleras de meseta (los del antiguo 1-1). El antiguo wip/asgard.tmj (80×50)
  // queda en assets por si se quiere volver.
  hogar: {
    ...gen('asgard'),
    tilemapJson: 'assets/tilemaps/dradis/Asgard.tmj',
    extraTilesets: [GEN_WATER, GEN_WATER_DETAIL, GEN_TREES, GEN_DETAILS, { key: 'gen-stairs', name: 'stairs_grass', image: 'assets/tilemaps/biomas/grasslands/stairs_grass.png' }],
    id: 'hogar', name: 'Asgard',
    mineTier: 0,   // rocas de PIEDRA (tier 0): el AFK minando en Asgard da Piedra, no cobre
    spawns: [],
    respawnMs: 2500,   // solo afecta a los slimes del arranque (no hay más enemigos aquí)
    // Arranque sin tutorial: al darte Mordekai 'intro_slimes' entran slimes desde la derecha
    // de la pantalla, y dejan de salir al cobrarla (5 bajas; su EXP te sube a nivel 2).
    // Mismo slime que 1-1 (30 de vida, ~3 golpes) pero PASIVO: solo se revuelve el que golpeas.
    // Agresivos, los cuatro mataban en segundos a quien se quedaba quieto leyendo (50 de vida).
    // Los slimes del arranque dan 6 de EXP (en 1-1 dan 2); el nivel 2 lo completa la recompensa.
    killExp: { slime4: 6 },
    questSpawns: [
      // No salen hasta que Mordekai da la primera misión (hablarle); entonces llegan
      // andando desde el borde derecho de la pantalla.
      // Se acaban al cobrar esa misma misión (5 bajas): su EXP te sube a nivel 2.
      { untilQuest: 'intro_slimes', fromQuestGiven: 'intro_slimes', enterFromRight: true,
        enemyType: 'slime4', maxCount: 4, behavior: 'passive', visionRadius: 0,
        zone: { tileX: 108, tileY: 62, width: 9, height: 10 } },
    ],
    portals: [
      // Borde derecho, a media altura. Cerrado hasta que Mordekai te DA la primera cacería
      // (hablarle tras subir a nivel 2 y asignar el talento).
      { tilePos: { x: 147, y: 74 }, targetMapId: '1-1',       direction: 'next', requiresQuestGiven: 'caza_slimes' },
      { tilePos: { x: 100, y: 59 }, targetMapId: 'world-run', direction: 'next' }, // entrada al Modo Mundo (runner)
      // Portal SELLADO en la esquina superior derecha: bloqueado (rojo) hasta pagar 5 Madera +
      // 5 Piedra (recogidas del suelo en Asgard). targetMapId es provisional (cámbialo al destino real).
      { tilePos: { x: 146, y: 40 },  targetMapId: 'world-run', direction: 'next',
        unlockFlag: 'portal.asgard.sealed', unlockScope: 'char',
        unlockCost: [{ name: 'Madera', qty: 5 }, { name: 'Piedra', qty: 5 }] },
    ],
    spawnPos: { x: 87, y: 67 },   // a la izquierda de Mordekai (98,67), lejos pero en pantalla
    mineForeman: { x: 98, y: 80 },   // capataz de la mina idle: en la plaza, bastante más abajo que Mordekai
  },

  // w/h DEBEN coincidir con tools/mapgen/manifest.mjs. Spawn = centro (derivado en genLevel).
  // 1-1 = bosque pintado en dradis (128×80, «1-1» en la pestaña Mapas → npm run maps -- 1-1).
  '1-1': { ...genLevel({ id: '1-1', w: 128, h: 80, back: 'hogar', next: '1-2', enemyType: 'slime4',   maxCount: 10, respawnMs: 1000, behavior: 'aggressive', visionRadius: 2.5, gemTier: 1 }), ...dradisForest('1-1'),
    // El slime gigante: sale al cobrar la primera cacería y cae una sola vez (su misión
    // se cobra al matarlo). Suelta los planos del banco de trabajo (recompensa de caza_elite).
    questSpawns: [
      { fromQuest: 'caza_slimes', untilQuest: 'caza_elite', enemyType: 'slime4_big', maxCount: 1, behavior: 'aggressive', visionRadius: 5,
        zone: { tileX: 60, tileY: 36, width: 8, height: 8 } },
    ] },
  // 1-2…1-5 = bosques de 96×64 pintados en dradis. 1-3 = «La subida» (montaña en terrazas: se entra abajo a la
  // izquierda y la salida está en la cima, arriba a la derecha). 1-5 = el bosque que antes era 1-3.
  '1-2': { ...genLevel({ id: '1-2', w: 96, h: 64, back: '1-1',   next: '1-3', enemyType: 'rats1',    maxCount: 10, respawnMs: 1500, behavior: 'passive',    visionRadius: 5, mineTier: 2, gemTier: 2, treeTier: 2 }), ...dradisForest('1-2') },
  '1-3': { ...genLevel({ id: '1-3', w: 96, h: 64, back: '1-2',   next: '1-4', enemyType: 'orc1',     maxCount: 10, respawnMs: 1500, behavior: 'passive',    visionRadius: 5, mineTier: 3, gemTier: 3, treeTier: 3, exitPos: { x: 2, y: 57 }, nextPos: { x: 92, y: 5 },
    // Boca de la caverna: puerta de cueva (objeto de dradis en 9,20) en la pared del macizo de arriba a la izquierda.
    extraPortals: [{ tilePos: { x: 13, y: 21 }, targetMapId: 'cueva-1-3', direction: 'next', arriveAt: { x: 32, y: 35 } }] }), ...dradisForest('1-3') },
  // Caverna de minería de 1-3 (dradis «1-3 cueva», bioma cueva 64×44 → `npm run maps -- 1-3`). Solo se
  // entra por la puerta de 1-3: no sale en el mapa del mundo ni tiene desbloqueo propio. Sin enemigos;
  // menas y gemas del tier de 1-3, con 6 menas a la vez de base (zonas «minerales»/«gemas» pintadas).
  'cueva-1-3': {
    ...dradisCave('1-3_cueva'),
    id: 'cueva-1-3', name: 'Caverna 1-3',
    mineTier: 3, gemTier: 3, oreBase: 6,
    spawns: [],
    spawnPos: { x: 32, y: 35 },
    caveWorks: { hopper: { x: 30, y: 36 } },   // tolva junto a la entrada
    portals: [{ tilePos: { x: 32, y: 38 }, targetMapId: '1-3', direction: 'back', arriveAt: { x: 13, y: 23 } }],
  },
  '1-4': { ...genLevel({ id: '1-4', w: 96, h: 64, back: '1-3',   next: '1-5', enemyType: 'goobling1', maxCount: 10, respawnMs: 2000, behavior: 'aggressive', visionRadius: 4, mineTier: 4, gemTier: 4, exitPos: { x: 47, y: 61 }, nextPos: { x: 3, y: 2 } }), ...dradisForest('1-4') },
  '1-5': { ...genLevel({ id: '1-5', w: 96, h: 64, back: '1-4',   next: '1-6', enemyType: 'gnoll1',   maxCount: 8, respawnMs: 2000, behavior: 'aggressive', visionRadius: 5, mineTier: 5, gemTier: 5, exitPos: { x: 2, y: 61 }, nextPos: { x: 93, y: 2 } }), ...dradisForest('1-5') },
  // 1-6 = «El lago de la cumbre» (dradis, 96×64): camino por abajo de oeste a este y una rampa a la montaña con el lago.
  '1-6': { ...genLevel({ id: '1-6', w: 96, h: 64, back: '1-5',   next: '1-7', enemyType: 'lizard1',  maxCount: 8, respawnMs: 2500, behavior: 'aggressive', visionRadius: 6, mineTier: 6, gemTier: 6, exitPos: { x: 2, y: 55 }, nextPos: { x: 92, y: 53 } }), ...dradisForest('1-6') },
  // 1-7 = «La confluencia» (dradis): dos ríos que se juntan en un lago, cruzados por vados; ruinas con élites entre ambos.
  '1-7': { ...genLevel({ id: '1-7', w: 96, h: 64, back: '1-6',   next: '1-8', enemyType: 'goobling2', maxCount: 8, respawnMs: 2500, behavior: 'aggressive', visionRadius: 6, mineTier: 7, gemTier: 7, exitPos: { x: 2, y: 31 }, nextPos: { x: 92, y: 29 } }), ...dradisForest('1-7') },
  // 1-8 = «La isla del lago» (dradis): gran lago con una isla unida por una calzada; el camino lo rodea por el sur y el este.
  '1-8': { ...genLevel({ id: '1-8', w: 96, h: 64, back: '1-7', enemyType: 'golem1', maxCount: 8, respawnMs: 3000, behavior: 'aggressive', visionRadius: 7, mineTier: 8, gemTier: 8, exitPos: { x: 2, y: 55 } }), ...dradisForest('1-8') },
  // testland = mapa de PRUEBAS (dradis «testland», bosque 96×64): diseño J «Tierra de lagos» del
  // lienzo «Mundo 1 — diseños de mapas», que no se usaba. Fuera de la ruta: solo admin puede viajar
  // (no hay feature map.testland que lo desbloquee jugando). Portal de salida a la izquierda del camino.
  'testland': { ...genLevel({ id: 'testland', w: 96, h: 64, back: '1-8', enemyType: 'slime4', maxCount: 5, behavior: 'aggressive', visionRadius: 3, mineTier: 1, gemTier: 1, exitPos: { x: 2, y: 31 } }), ...dradisForest('testland') },

  // ── Dunaris (planeta desierto, mundo 2) ──────────────────────────────────────
  // Cada uno está pintado en dradis (pestaña Mapas, mundo 2, «2-1»…«2-8», desierto 64×54; el
  // terreno de partida se generó el 28-11-2026) → `npm run maps -- 2-` en apps/dradis los
  // exporta a assets/tilemaps/dradis/2-N.tmj. Enemigos reutilizados de la Tierra, de menor a
  // mayor tier (provisional). Bloqueados (unlock-config: flags map_2_x).
  ...Object.fromEntries(DUNARIS_ENEMIES.map((enemyType, i) => {
    const id = `2-${i + 1}`;
    return [id, {
      ...genLevel({ id, w: 64, h: 54, back: i ? `2-${i}` : 'hogar', next: i < 7 ? `2-${i + 2}` : undefined,
        enemyType, maxCount: 8, respawnMs: 2500, enemyTier: 9 + i,   // mundo 2: tiers 9-16 (niveles 20-40)
        behavior: i < 2 ? 'passive' : 'aggressive', visionRadius: 5 + Math.floor(i / 3),
        mineTier: i + 1, gemTier: i + 1 }),
      ...dradisDesert(id),
    } as MapConfig];
  })),
};

// Planeta al que pertenece cada mapa (para mostrar "qué planeta exploras" en el
// roster y el modal AFK). Hoy todos los mapas viven en la Tierra (ver TIERRA_PINS en
// planet-view.scene.ts). Al añadir planetas nuevos, mapear aquí sus mapIds; el resto
// cae al planeta por defecto.
const DEFAULT_PLANET_NAME = 'Tierra';
const PLANET_BY_MAP: Record<string, string> = {
  // ej.: 'magmar-1': 'Magmar'
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`2-${i + 1}`, 'Dunaris'])),
};

/** Nombre del planeta de un mapa (Tierra por defecto). */
export function planetNameForMap(mapId: string): string {
  return PLANET_BY_MAP[mapId] ?? DEFAULT_PLANET_NAME;
}

// Capital (mapa principal) del planeta al que pertenece cada mapa. Hoy todos los
// mapas son de la Tierra, cuya capital es Asgard ('hogar'). Al añadir planetas, mapear
// los mapId de cada uno a su capital; el resto cae a la capital por defecto.
const DEFAULT_CAPITAL = 'hogar';
const CAPITAL_BY_MAP: Record<string, string> = {
  // ej.: 'magmar-1': 'magmar-hub'
};

/** Capital (mapa principal) del planeta de un mapa. Usado para "volver al mapa
 *  principal" desde el Modo Mundo. */
export function planetCapitalForMap(mapId: string): string {
  return CAPITAL_BY_MAP[mapId] ?? DEFAULT_CAPITAL;
}
