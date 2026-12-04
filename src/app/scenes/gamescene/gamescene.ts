import { ElectricFx } from './electric-fx';
import { SwordFx } from './sword-fx';
import { Enemy } from "src/app/enemy/enemy";
import { ActionConfig, ENEMY_REGISTRY, EnemyTypeConfig, ANIMAL_TYPES, rollDamageVariance } from "src/app/enemy/enemy-config";
import { AnimationService } from "./animation.service";
import { GridControls } from "src/app/physics/gridcontrols";
import { GridDrops, ITEM_CATALOG, hydrateItem } from "src/app/physics/griddrops";
import { GridPhysics } from "src/app/physics/gridphisics";
import { MobileInput, MOBILE_INPUT_KEY, MinimapData, MinimapTerrain, MINIMAP_DATA_KEY } from "src/app/scenes/mobile-hud.scene";
import { Direction } from "src/app/pnj/interfaces/Direction";
import { Player } from "src/app/pnj/player/player";
import { bodySpriteFor } from "src/app/pnj/player/body-config";
import { LEGSPLIT_MASK_KEY, LEGSPLIT_MASK_URL } from "src/app/pnj/player/leg-split";
import { TilePoint, findTilePath, lineClear } from "./auto-path";
import { Ally, ALLY_RALLY_ID } from "src/app/services/ally.service";
import { AllyFighter, AllyHost, AllySkill } from "./ally-fighter";
import { skillDamagePercent } from "../../services/talent.service";
import { MapConfig, SpawnConfig, QuestSpawnConfig, SpawnTracker, PortalConfig, MAP_ELITE_THRESHOLD, MAP_OBLIVION_THRESHOLD, ENEMY_RESPAWN_MS, ORE_RESPAWN_MS, TREE_RESPAWN_MS, ASGARD_CORE, enemyConfigForMap } from "./map-config";
import { GameRegistry } from "../game-registry";
import { InventoryItem } from "src/app/services/inventory.service";
import { HarvestKind, HarvestKindId, HARVEST_KINDS, miningTier, gemTier, treeTier, MiningTier } from "./harvest-config";
import { woodTier, woodTierOfTexture, stumpKeysFor, TREE_REGROW_MS } from "./tree-species";
import { groveTrees, groveFlag } from "./asgard-grove";
import { ChopPlate } from "./chop-plate";
import { EQUIP_LAYER_REGISTRY, EquipLayerConfig } from "src/app/pnj/player/equip-layer-registry";
import { SKILL_REGISTRY, SkillConfig } from "src/app/services/skill-config";
import { GlobalTalentsService } from "src/app/services/global-talents.service";
import { NATIVE_DPR, playerTags } from "./constants";
import { spawnFloatingText } from "./floating-text";
import { BuildableDef, PlacedBuilding, stationFrameRect } from "src/app/services/city-build.service";
import { HOME_CHEST_ID } from "src/app/services/town-chest.service";
import { REFUGIO_FLAG, REFUGIO_COST } from "src/app/services/quest.service";
import { REFUGIO_MAP_ID } from "src/app/services/map-upgrades.service";
import { mapFeatureId } from "src/app/services/unlock-config";
import { PARALLAX_THEMES, ParallaxThemeId, ParallaxLayer, ParallaxTheme } from "./parallax-themes";
import { BiomeSurround, biomeOf, preloadBiomeSurround } from "./biome-surround";
import { addGroundBlend } from "./ground-blend";
import { Subscription } from "rxjs";
import { Pet } from "src/app/pnj/pet/pet";
import { MapZones, MapZoneKind, ZoneRegion, createMapObjects, queueMapObjectImages, readMapZones } from "./map-layers";
import { PET_REGISTRY, petPickupRange } from "src/app/pnj/pet/pet-config";
import { FarmAnimal, createFarmAnimal, preloadFarmAnimals, spawnFarmAnimals } from "src/app/pnj/farm/farm-animals";
import { AmbientFx, AmbientHost, AmbientLight } from "./ambient-fx";
import { ShipWreck, placeShipWreck, playShipCrash } from "./ship-crash";
import {
  ITALIEN_AT_PREFIX, ITALIEN_BENCH_TILE, ITALIEN_OUT_FLAG, ITALIEN_OUT_TILE, ITALIEN_RECRUIT_FLAG, ITALIEN_SHIP_FLAG, ITALIEN_SHIP_MAP,
  ITALIEN_SHIP_NPC, ITALIEN_SHIP_TILE, ITALIEN_WORK_PREFIX, italienShipSpot, finishItalienWork, fmtLeft, italienStage, italienWorkLeft,
  italienWorkStart, resetItalienStory,
} from "./italien-story";
import { FarmPlots, preloadFarm } from "./farm-plots";
import { attachStableDecor } from "./stable-decor";
import { attachWindmillWind } from "./windmill-decor";
import { BuildingInterior, InteriorKind, preloadInteriors } from "./building-interior";
import { FarmPen } from "./farm-pen";
import { CoordOverlay } from "./coord-overlay";
import { FruitBushes, FruitBush } from "./fruit-bushes";
import { CaveWorks } from "./cave-works";
import type { CaveVein } from "src/app/services/cave-works.service";

const SKILL_SPRITE_SOURCES: { key: string; path: string; count: number }[] = [
  { key: 'skill_fire',           path: 'assets/sprites/skills/fire/Fire/fire_',                     count: 6  },
  { key: 'skill_fireball',       path: 'assets/sprites/skills/fire/Fireball/fireball_',              count: 15 },
  { key: 'skill_fire_flower',    path: 'assets/sprites/skills/fire/Fire_flower/fire_flower_',        count: 11 },
  { key: 'skill_fire_hurricane', path: 'assets/sprites/skills/fire/Fire_hurracane/Fire_hurracane',   count: 14 },
  { key: 'skill_fire_pillar',    path: 'assets/sprites/skills/fire/Fire_pillar/fire_pillar_',        count: 8  },
  { key: 'skill_fire_shield',    path: 'assets/sprites/skills/fire/Fire_shield/fire_shield_',        count: 8  },
  { key: 'skill_lava_drop',      path: 'assets/sprites/skills/fire/Lava_drop/lava_drop_',            count: 16 },
  { key: 'skill_lava_paddle',    path: 'assets/sprites/skills/fire/Lava_paddle/lava_padlle_',        count: 10 },
  { key: 'skill_magma_geyser',   path: 'assets/sprites/skills/fire/Magma_geyser/magma_geyser_',     count: 11 },
  { key: 'skill_phoenix',        path: 'assets/sprites/skills/fire/Phoenix/phoenix_',                count: 16 },
  { key: 'skill_small_fire',     path: 'assets/sprites/skills/fire/Small_fire/phoenix_',             count: 6  },
  { key: 'skill_water_geyser',  path: 'assets/sprites/skills/water/Geyser/',                         count: 7  },
  { key: 'skill_ice_crystal',   path: 'assets/sprites/skills/water/Ice_crystal/',                    count: 10 },
  { key: 'skill_ice_spike',     path: 'assets/sprites/skills/water/Ice_spike/',                      count: 12 },
  { key: 'skill_kraken',        path: 'assets/sprites/skills/water/Kraken/',                         count: 19 },
  { key: 'skill_snowflake',     path: 'assets/sprites/skills/water/Snowflake/',                      count: 13 },
  { key: 'skill_waterball',     path: 'assets/sprites/skills/water/Waterball/',                      count: 16 },
  { key: 'skill_water_drop',    path: 'assets/sprites/skills/water/Water_drop/',                     count: 19 },
  { key: 'skill_water_splash',  path: 'assets/sprites/skills/water/Water_and_splash/Splash/',        count: 9  },
  { key: 'skill_circle_smoke',      path: 'assets/sprites/skills/smoker/Circle_smoke/Circle_smoke',           count: 10 },
  { key: 'skill_curved_smoke',      path: 'assets/sprites/skills/smoker/Curved_smoke/Curved_smoke',           count: 24 },
  { key: 'skill_cycled_smoke',      path: 'assets/sprites/skills/smoker/Cycled_smoke/Cycled_smoke',           count: 6  },
  { key: 'skill_cycled_smoke_long', path: 'assets/sprites/skills/smoker/Cycled_smoke_long/Cycled_smoke_long', count: 6  },
  { key: 'skill_falling_smoke',     path: 'assets/sprites/skills/smoker/Falling_smoke/Falling_smoke',        count: 16 },
  { key: 'skill_horisontal_smoke',  path: 'assets/sprites/skills/smoker/Horisontal_smoke/Horisontal_smoke',  count: 12 },
  { key: 'skill_rising_smoke',      path: 'assets/sprites/skills/smoker/Rising_smoke/Rising_smoke',           count: 14 },
  { key: 'skill_smoke_ghost',            path: 'assets/sprites/skills/smoker/Smoke_ghost/Smoke_ghost',                           count: 18 },
  { key: 'skill_circle_explosion',      path: 'assets/sprites/skills/explosion/Circle_explosion/Circle_explosion',             count: 10 },
  { key: 'skill_explosion',             path: 'assets/sprites/skills/explosion/Explosion/Explosion',                           count: 10 },
  { key: 'skill_explosion_blue_circle', path: 'assets/sprites/skills/explosion/Explosion_blue_circle/Explosion_blue_circle',   count: 10 },
  { key: 'skill_explosion_blue_oval',   path: 'assets/sprites/skills/explosion/Explosion_blue_oval/Explosion_blue_oval',       count: 10 },
  { key: 'skill_explosion_gas',         path: 'assets/sprites/skills/explosion/Explosion_gas/Explosion_gas',                   count: 10 },
  { key: 'skill_explosion_gas_circle',  path: 'assets/sprites/skills/explosion/Explosion_gas_circle/Explosion_gas_circle',     count: 10 },
  { key: 'skill_explosion_two_colors',  path: 'assets/sprites/skills/explosion/Explosion_two_colors/Explosion_two_colors',     count: 10 },
];

// Skills cuyo arte es un único spritesheet (1 textura, frames numerados en rejilla).
// Mejor que frames sueltos: menos texturas/cargas. El registro de animación lo detecta solo.
const SKILL_SHEET_SOURCES: { key: string; path: string; frameWidth: number; frameHeight: number }[] = [
  { key: 'skill_warrior_slash',   path: 'assets/sprites/skills/warrior/attack_01.png', frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_slash_2', path: 'assets/sprites/skills/warrior/attack_02.png', frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_slash_3', path: 'assets/sprites/skills/warrior/attack_03.png', frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_slash_4', path: 'assets/sprites/skills/warrior/attack_04.png', frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_slash_5', path: 'assets/sprites/skills/warrior/attack_05.png', frameWidth: 128, frameHeight: 128 },
  { key: 'skill_smoke_1',         path: 'assets/sprites/skills/warrior/smoke_01.png',  frameWidth: 128, frameHeight: 128 },
  { key: 'skill_smoke_2',         path: 'assets/sprites/skills/warrior/smoke_02.png',  frameWidth: 128, frameHeight: 128 },
  { key: 'skill_smoke_3',         path: 'assets/sprites/skills/warrior/smoke_03.png',  frameWidth: 128, frameHeight: 128 },
  { key: 'skill_smoke_4',         path: 'assets/sprites/skills/warrior/smoke_04.png',  frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_fire_1',  path: 'assets/sprites/skills/warrior/fire_01.png',   frameWidth: 128, frameHeight: 128 },
  { key: 'skill_warrior_fire_2',  path: 'assets/sprites/skills/warrior/fire_02.png',   frameWidth: 192, frameHeight: 128 },
  { key: 'skill_warrior_fire_3',  path: 'assets/sprites/skills/warrior/fire_03.png',   frameWidth: 128, frameHeight: 128 },
  { key: 'skill_blood_1',         path: 'assets/sprites/skills/warrior/blood_01.png',  frameWidth: 128, frameHeight: 128 },
  { key: 'skill_blood_2',         path: 'assets/sprites/skills/warrior/blood_02.png',  frameWidth: 128, frameHeight: 128 },
];

interface ActiveChest {
  sprite: Phaser.GameObjects.Sprite;
  col: number;
  blocked: string[];
  opening: boolean;
  isTownChest?: boolean;
  /** Cofres de ciudad: ID de su almacén independiente. */
  chestId?: string;
}

// Recolección de recursos del mapa (rocas con pico, árboles con hacha…).
/** NPCs fijos de la ciudad (Asgard): personajes decorativos quietos (idle mirando
 *  abajo). `name` = nombre en body-config (bodySpriteFor) para cargar su hoja;
 *  `texKey` = clave de textura propia. Añadir uno = una línea más aquí. */
const CITY_NPCS: { name: string; texKey: string; tileX: number; tileY: number; questId?: string;
                   sheet?: string; idle?: { start: number; end: number } }[] = [
  // Mordekai: NPC de Asgard, da la primera misión (recoge 5 Piedra + 5 Madera; luego,
  // aparte, abrir el portal). El jugador nace 11 casillas a su izquierda (spawnPos 87,67): lejos, pero en pantalla.
  // `questId` → este NPC reparte misiones: lleva el marcador flotante !/? sobre su
  // cabeza (updateNpcQuestMarkers). CUÁL muestra se resuelve en vivo por su nombre
  // (`quests.questForGiver`), no por este id — aquí solo marca dónde empieza su cadena.
  // Hoja propia (LPC 24 col, distinta a los cuerpos de 13 col): idle = frames 576-577
  // (fila 24, mismo offset relativo que el idle-down de 2 frames de las hojas de cuerpo
  // normales —312-313 en 13 col—, respiración en bucle mirando a cámara).
  { name: 'Mordekai', texKey: 'npc_mordekai', tileX: 98, tileY: 67, questId: 'recoge_materiales',
    sheet: 'assets/sprites/players/mordekai.png', idle: { start: 576, end: 577 } },
];

/** NPCs reclutables: aparecen en un mapa concreto (no el hogar) hasta que se les
 *  habla. Al hablarles sueltan su frase, ponen un flag global que desbloquea su
 *  personaje (aparece en el roster) y dejan de aparecer: la próxima vez que se
 *  entra al mapa ya no están (el spawn se salta si el personaje está desbloqueado).
 *  `name` debe existir en body-config (bodySpriteFor) y en ROSTER_TEMPLATE. */
const RECRUIT_NPCS: { name: string; texKey: string; mapId: string; tileX: number; tileY: number; charFlag: string }[] = [
  // Kugo: arriba a la izquierda de 1-1, en (40,10) (capítulo 2).
  // Italien y Rake: claro junto al camino que baja del portal de salida. (1-1 = bosque 128×80.)
  // Durante el acto 1 solo aparece Kugo (ver ACT1_HIDDEN_RECRUITS).
  { name: 'Kugo',    texKey: 'npc_kugo',    mapId: '1-1', tileX: 40, tileY: 10, charFlag: 'char_kugo' },
  { name: 'Italien', texKey: 'npc_italien', mapId: '1-1', tileX: 27, tileY: 26, charFlag: 'char_italien' },
  { name: 'Rake',    texKey: 'npc_rake',    mapId: '1-1', tileX: 31, tileY: 24, charFlag: 'char_rake' },
];

// Nodo recolectable colocado en el mapa. Ocupa una huella de tiles (todas en
// `tileKeys` para la colisión).
interface HarvestNode {
  sprite: Phaser.GameObjects.Image;
  hits: number;          // (legacy) contador de golpes; el destruir va por mineHp
  mineHp?: number;       // vida restante del recurso (mena/gema/árbol); se destruye al llegar a 0
  mineHpMax?: number;    // vida inicial (para barra/feedback)
  tileKeys: string[];
  kind: HarvestKindId;
  tier?: number;         // tier propio del nodo (sitios fijos de Asgard); sin él, el del mapa
  hogarSpot?: number;    // Asgard: índice de su sitio fijo en HOGAR_NODE_SPOTS (reaparece ahí)
  // Barra de vida: se crea/muestra en cuanto el recurso baja del 100% de vida.
  hpBarTrack?: Phaser.GameObjects.Rectangle;
  hpBarFill?:  Phaser.GameObjects.Rectangle;
  shadow?:     Phaser.GameObjects.Ellipse;   // sombra bajo la base (tiers con `shadow`)
  axeHint?:    Phaser.GameObjects.Image;     // árboles: hacha flotante al acercarse (ver updateAxeHints)
  /** Árbol del MAPA (capa «Objetos» del .tmj): su sprite es el del mapa y no se destruye;
   *  al talarlo queda un tocón (`felled`) y vuelve a crecer. Guarda su dibujo y tamaño. */
  mapTree?: { fullKey: string; w: number; h: number; sx: number; sy: number; felled: boolean };
  /** Árbol del claro de Asgard (asgard-grove.ts): índice de su flag y casillas que bloquea.
   *  Se tala como uno del mapa pero no vuelve a crecer. */
  grove?: { idx: number; tiles: { x: number; y: number }[] };
}

export class GameScene extends Phaser.Scene {

    static readonly TILE_SIZE = 48;
    /** Zoom de DISEÑO de la cámara (se multiplica por DPR en initCamera). Con el canvas
     *  a resolución nativa y CSS a 1/DPR, la escala mundo→pantalla queda en este factor:
     *  1 unidad de mundo = CAMERA_DESIGN_ZOOM px CSS → worldPerCss = 1/CAMERA_DESIGN_ZOOM. */
    private static readonly CAMERA_DESIGN_ZOOM = 0.4;
    // Distancia (tiles) a la que el auto-ataque se detiene para disparar con bastón.
    static readonly RANGED_STOP_TILES = 5;
    private gridControls: GridControls;
    private gridPhysics: GridPhysics;
    private gridDrops: GridDrops;
    private player: Player;
    private enemies: Enemy[] = [];
    private spawnTrackers: SpawnTracker[] = [];
    private spaceKey: Phaser.Input.Keyboard.Key;
    private portalCooldown = false;
    private lastDamageTime = -Infinity;
    private sessionKills: Record<string, number> = {};
    private eliteKills = 0;
    // Portales vivos en la escena. Siempre abiertos: ya no se desbloquean matando.
    private activePortals: {
      config: PortalConfig;
      cx: number; cy: number;
      circle: Phaser.GameObjects.Image;
      pulse: Phaser.Tweens.Tween;   // latido de alpha del círculo (acelera al acercarse)
      halo: Phaser.GameObjects.Ellipse;
      featureId: string;   // feature de desbloqueo del mapa destino
      locked: boolean;     // estado actual (rojo bloqueado / verde desbloqueado)
      sealed: boolean;     // portal SELLADO por flag: no transitable hasta pagar su coste
    }[] = [];
    private currentMapConfig: MapConfig;
    /** Zonas pintadas en dradis (capa «Zonas»): dónde salen enemigos, menas, gemas y árboles. */
    private mapZones: MapZones = { tiles: {}, regions: {} };
    private reg: GameRegistry;
    private animService: AnimationService;
    private equipSub:    { unsubscribe(): void } | null = null;
    /** Interior «más grande por dentro» (establo): se crea al entrar la primera vez. */
    private interior: BuildingInterior | null = null;
    private gatherLayerSub: { unsubscribe(): void } | null = null;
    private summonSub:   { unsubscribe(): void } | null = null;
    private summonAnimalSub: { unsubscribe(): void } | null = null;
    private weatherSub: { unsubscribe(): void } | null = null;
    private animationSub: { unsubscribe(): void } | null = null;
    private enterRunSub: { unsubscribe(): void } | null = null;
    private itemDropSub: { unsubscribe(): void } | null = null;
    private dropToWorldSub: { unsubscribe(): void } | null = null;
    private throwToWorldSub: { unsubscribe(): void } | null = null;
    private chestSub:       { unsubscribe(): void } | null = null;
    private placementSub:   { unsubscribe(): void } | null = null;
    private clearedSub:     { unsubscribe(): void } | null = null;
    private moveSub:        { unsubscribe(): void } | null = null;
    private deleteSub:      { unsubscribe(): void } | null = null;
    private removedSub:     { unsubscribe(): void } | null = null;
    // true tras pulsar "Mover edificio": el siguiente click sobre un edificio lo edita.
    private moveSelecting = false;
    // true tras pulsar "Borrar edificio": el siguiente click sobre un edificio pide confirmar.
    private deleteSelecting = false;
    // true desde que ESTE apretón del botón de acción abrió un cofre o una ventana
    // de edificio. Sirve para (a) no reabrir la ventana cada frame y (b) no soltar
    // un golpe cuando el cofre/ventana deja de contar como "cercano" tras abrirse.
    private interactLatched = false;
    // Construcciones colocadas por el jugador (no el cofre fijo): para poder
    // quitarlas en caliente (borrar todo) o moverlas.
    private placedBuildings: {
      building: PlacedBuilding;
      sprite: Phaser.GameObjects.Sprite;
      blocked: string[];
      chestEntry?: ActiveChest;
      isOpenUnsub?: () => void;
      shadow?: Phaser.GameObjects.Ellipse;
      /** Decorado vivo: establo (gallina y paja), molino (viento). */
      decor?: { destroy(): void } | null;
      /** Matitas de hierba al pie del edificio (ground-blend); se van con él. */
      blend?: Phaser.GameObjects.Image | null;
      /** Forjas: aro de progreso + icono/«×N» de lo fundido, encima del sprite. */
      badge?: { ring: Phaser.GameObjects.Graphics; icon: Phaser.GameObjects.Image; text: Phaser.GameObjects.Text; iconKey: string };
    }[] = [];
    // Estado del modo colocación de construcciones: ghost sin teñir + sombra de color en el
    // suelo (verde = se puede, roja = choca) + pastilla de madera ✕|✓ encima.
    /** Toque sobre un edificio con ventana, pendiente de saber si es toque corto (abre
     *  el menú al soltar) o pulsación larga / arrastre (joystick: caminar, sin menú). */
    private pendingWindowTap: { id: number; x: number; y: number; t: number; open: () => void } | null = null;
    /** Un toque que dura más que esto es "mantener" (caminar), no abrir el menú. */
    private static readonly TAP_MAX_MS = 300;
    /** Desplazamiento máximo (px CSS) para seguir contando como toque; = zona muerta del joystick. */
    private static readonly TAP_SLOP_PX = 12;

    private buildPlacement: {
      def: BuildableDef;
      ghost: Phaser.GameObjects.Sprite;
      shadow: Phaser.GameObjects.Ellipse;
      pill: Phaser.GameObjects.Container;
      pillGfx: Phaser.GameObjects.Graphics;
      tileX: number;
      tileY: number;
      valid: boolean;
      dragging: boolean;
      moving?: PlacedBuilding;   // si está, es la reubicación de un edificio existente
    } | null = null;
    private collisionTiles: Set<string>                    = new Set();
    /** Animales de granja (decorado) de la zona «granja» del mapa. */
    private farmAnimals: FarmAnimal[] = [];
    /** Ambiente vivo (día/noche, clima, fauna, viento…): ver ambient-fx.ts. */
    private ambient: AmbientFx | null = null;
    /** Sprites de la capa «Objetos» del mapa (casas, árboles, flores…). */
    private mapObjects: Phaser.GameObjects.Image[] = [];
    /** Huerto de Asgard (skill de Agricultura). Solo en 'hogar'. */
    private farmPlots: FarmPlots | null = null;
    /** Corral de Asgard (animales sacados desde el menú Granja). */
    private farmPen: FarmPen | null = null;
    // Caché de color medio por tile para el minimapa: clave `tilesetName:index` → rgb
    // (0xRRGGBB) o -1 si el tile es (casi) transparente. Estática: persiste entre mapas.
    private static mmTileColors = new Map<string, number>();
    /** Tilesets que el minimapa ignora (decoración: hierbas/flores del mapgen). */
    private static readonly MM_DECOR_TILESETS = new Set(['Details']);
    private mmSampleCanvas?: HTMLCanvasElement;
    // NPCs vivos en la escena para detectar cercanía y hablar (fijos de la ciudad +
    // reclutables). `recruit` solo lo llevan los reclutables (Kugo en 1-1).
    private cityNpcs: { sprite: Phaser.GameObjects.Sprite; x: number; y: number; name: string; recruit?: typeof RECRUIT_NPCS[0]; questId?: string; marker?: Phaser.GameObjects.Image; range?: number }[] = [];
    // Parallax de mar profundo detrás del mapa (cubre el borde azul del juego con
    // dos capas que derivan a distinta velocidad → sensación de profundidad).
    private pxFar?:  Phaser.GameObjects.TileSprite;
    private pxNear?: Phaser.GameObjects.TileSprite;
    private pxImage?: Phaser.GameObjects.Image;   // base de los temas 'scenic'
    private pxWarp?: Phaser.GameObjects.Graphics; // estelas del tema 'warp'
    private pxWarpP: { nx: number; fy: number; spd: number; ci: number }[] = [];
    private pxWarpStart = 0;   // pxTime al activar el warp (para la rampa de despegue)
    private pxTime = 0;
    private pxTheme: ParallaxTheme = PARALLAX_THEMES['sea'];
    private pxSub?: Subscription;
    /** Entorno del bioma fuera del mapa (suelo + bosque/desierto generado). Si existe,
     *  tapa por completo el parallax, que se queda oculto. */
    private surround: BiomeSurround | null = null;
    // Rocas minables: solo en mapas que no sean 'hogar'. Bloquean el paso y se
    // pican con el pico equipado (3 golpes → se destruyen).
    // Recursos recolectables del mapa (rocas, árboles…). Bloquean el paso.
    private nodes: HarvestNode[] = [];
    // Objetos recogibles del suelo (piedras y maderas, fijos y solo en Asgard). Al
    // acercarte y pulsar atacar/espacio se recogen (→ item al inventario) y desaparecen
    // PARA SIEMPRE (flag por objeto en UnlockService → no reaparecen). Bloquean su tile.
    private groundPickups: { sprite: Phaser.GameObjects.Image; cx: number; cy: number; tileKeys: string[]; flag: string; itemName: string; c: number; i: number; onTaken?: () => void }[] = [];
    // Herramienta de recolección actualmente "en mano" (o null = arma). Se activa al
    // encarar un recurso con su herramienta y es PEGAJOSA: se mantiene aunque te alejes;
    // solo se quita al hacer un ataque normal (enemigo/al aire) u otra acción.
    private activeHarvest: HarvestKindId | null = null;
    // Hay una carga en caliente de texturas de equipo en curso → al completar se
    // repintan todas las capas una sola vez (evita apilar listeners 'complete').
    private equipReapplyQueued = false;
    private activeChests: ActiveChest[] = [];
    // Cofre central del mapa (cofre 2): fixture propio (no es construcción del jugador).
    // Abre una ventana a la izquierda (placeholder) vía requestOpenWindow('mapChest').
    private mapChest: { sprite: Phaser.GameObjects.Sprite; blocked: string[] } | null = null;
    /** Capataz de la mina automática (mapas con `mineForeman`): abre la ventana de la mina. */
    private mineForeman: Phaser.GameObjects.Image | null = null;
    // Refugio de 1-1 (capítulo 2): ruinas a la izquierda que, pagando su coste, pasan a
    // refugio; ya levantado se ABRE como el cofre del mapa (requestOpenWindow('refugio')).
    private refugio: { parts: Phaser.GameObjects.GameObject[]; bounds: Phaser.Geom.Rectangle; built: boolean; cx: number; topY: number } | null = null;
    private cachedFixture: 'mapChest' | 'refugio' | 'farm' | 'mine' | 'caveWorks' | null = null;
    private cachedNearRuins = false;
    // Cache del "qué tienes cerca" (cofre/tienda/recurso): son comprobaciones O(n)
    // sobre cofres/edificios/nodos. Recalcularlas CADA frame (120/seg) es CPU
    // tirada; se refrescan cada pocos frames (sigue siendo instantáneo en la práctica).
    private interactFrame = 0;
    private cachedNearChest:  typeof this.activeChests[0]    | null = null;
    private cachedNearMapChest = false;
    private cachedNearWindow: typeof this.placedBuildings[0] | null = null;
    private cachedNearNode:   HarvestNode | null = null;
    private cachedNearNpc:    typeof this.cityNpcs[0] | null = null;
    private cachedNearSealedPortal: typeof this.activePortals[0] | null = null;
    private cachedNearPickup: typeof this.groundPickups[0] | null = null;
    /** Cueva automática (taladros, raíles, gólems): solo en mapas con `caveWorks`. */
    private caveWorks: CaveWorks | null = null;
    private fruitBushes: FruitBushes | null = null;     // arbustos con fruto puestos en dradis
    private cachedNearBush: FruitBush | null = null;
    // true una vez el jugador ha estado cerca de un edificio con ventana abierta:
    // a partir de ahí, alejarse la cierra (ver bloque de cierre por proximidad).
    private windowProximityArmed = false;
    // Estación cuyo menú se está abriendo (candidata a encender) y la que está
    // encendida ahora mismo. Se sincronizan con cityBuild.windowOpen$ (ver create()).
    private pendingLitBuilding: typeof this.placedBuildings[0] | null = null;
    private litBuilding:        typeof this.placedBuildings[0] | null = null;
    private windowOpenSub: { unsubscribe(): void } | null = null;
    private forgeProducingSub: { unsubscribe(): void } | null = null;
    private statsSub:    { unsubscribe(): void } | null = null;
    private gridSub:     { unsubscribe(): void } | null = null;
    private cameraSub:   { unsubscribe(): void } | null = null;
    private gridLayer:   Phaser.GameObjects.Container | null = null;   // overlay de rejilla de tiles (debug)
    private coordSub:    { unsubscribe(): void } | null = null;
    private coordOverlay: CoordOverlay | null = null;
    private readonly coordTile = { x: 0, y: 0 };                    // admin «Coordenadas» (coord-overlay.ts)
    private magicSub:    { unsubscribe(): void } | null = null;
    private skillSub:    { unsubscribe(): void } | null = null;
    private playerDamage      = 10;
    private playerMagicDamage = 10;
    private rangedWeapon      = false;   // arma equipada de tipo 'ranged' (bastón) → ataque básico a distancia
    private mobileInput: MobileInput | null = null;
    private pendingDashMoveDir: Direction | null = null;
    private pendingDashAnimDir: Direction | null = null;
    // Auto-ataque: objetivo fijo + anti-atasco
    private autoTarget: Enemy | null = null;
    private autoSkillGapMs = 0; // cuenta atrás hasta el próximo lanzamiento automático
    private autoSkillIdx   = 0; // siguiente ranura de la fila de abajo (izquierda → derecha)
    private autoTargetMarker: Phaser.GameObjects.Text | null = null; // "▼" sobre el objetivo actual
    private autoStuckMs = 0;
    private autoLastX = 0;
    private autoLastY = 0;
    private autoBlacklist = new Map<Enemy, number>(); // enemigo → time.now hasta el que se ignora
    // Camino del auto-ataque alrededor de obstáculos (auto-path.ts). `autoPath` = centros de
    // casilla en píxeles; null = se puede ir recto al objetivo.
    private autoPath: TilePoint[] | null = null;
    private autoPathIdx = 0;
    private autoPathFor: Enemy | null = null;
    private autoPathAt = 0;        // time.now a partir del cual se recalcula
    private autoIdleUntil = 0;     // sin objetivo alcanzable: no buscar hasta entonces
    private static readonly AUTO_REPATH_MS = 350;
    // Animación de subida de nivel
    private lvlSub: { unsubscribe(): void } | null = null;
    private afkBurstSub: { unsubscribe(): void } | null = null;
    private lastLvl: number | null = null;
    private lvlUpBox: Phaser.GameObjects.Container | null = null;
    /** Placa de tala bajo el personaje (energía + nivel y XP de Tala); se crea al primer hachazo. */
    private chopPlate: ChopPlate | null = null;
    private lvlUpBack: Phaser.GameObjects.Container | null = null;   // efecto detrás del jugador (aura, anillo)
    private lvlUpFront: Phaser.GameObjects.Container | null = null;  // efecto delante (columna de luz, motas)
    // Mascota equipada que sigue al jugador (slot 'pet' de la pestaña secundaria)
    private pet: Pet | null = null;
    private petId: string | null = null;
    private petSub: { unsubscribe(): void } | null = null;
    currentMap: any;

      constructor(
       ) {
        super({ key: 'GameScene' });
      }

    preload() {
      this.reg = new GameRegistry(this.game);

      // Cuerpo del personaje seleccionado (Gutts tiene modelo propio; el resto main).
      // Forzamos recarga quitando la textura anterior: al cambiar de personaje el
      // loader, si no, reutilizaría la cacheada y no actualizaría el modelo.
      if (this.textures.exists('player')) {
        this.textures.remove('player');
        // Las animaciones del cuerpo (player_*) se crean una sola vez (makeAnim tiene
        // guard `exists`) y guardan referencias DIRECTAS a los frames de la textura.
        // Al quitar la textura esos frames quedan destruidos; si no recreamos las anims,
        // reproducirlas apunta a un frame nulo → crash 'sourceSize' (visible sobre todo
        // al cambiar de personaje, cuando la textura pasa a otra imagen). Las borramos
        // para que initPlayerAnimation las reconstruya contra la textura nueva.
        for (const tag of [playerTags.WALK, playerTags.IDLE, playerTags.ATTACK, playerTags.THRUST, playerTags.DEATH]) {
          for (const dir of [Direction.UP, Direction.DOWN, Direction.LEFT, Direction.RIGHT]) {
            this.anims.remove(tag + dir);
          }
        }
      }
      this.load.spritesheet('player', bodySpriteFor(this.reg.asgard?.selectedPlayer?.name), { frameWidth: 64, frameHeight: 64 });
      // Máscara de piernas para componer «atacar andando» (LegSplit).
      if (!this.textures.exists(LEGSPLIT_MASK_KEY)) this.load.image(LEGSPLIT_MASK_KEY, LEGSPLIT_MASK_URL);
      // Capas de transformación de las habilidades exclusivas del personaje (p.ej. el pelo
      // Super Saiyan de Kugo): misma hoja LPC 832×3456 que el cuerpo.
      for (const cfg of Object.values(SKILL_REGISTRY)) {
        if (cfg.transformLayer && cfg.onlyFor === this.reg.asgard?.selectedPlayer?.name && !this.textures.exists(cfg.transformLayer)) {
          this.load.spritesheet(cfg.transformLayer, `assets/sprites/player/character/body/${cfg.transformLayer}.png`, { frameWidth: 64, frameHeight: 64 });
        }
        if (cfg.aura && cfg.onlyFor === this.reg.asgard?.selectedPlayer?.name && !this.textures.exists(cfg.aura.key)) {
          this.load.spritesheet(cfg.aura.key, cfg.aura.path, { frameWidth: 100, frameHeight: 100 });
        }
      }
      // NPCs fijos de la ciudad: sus cuerpos solo hacen falta en el hogar (Asgard).
      if (this.reg.world.getCurrentMap()?.id === 'hogar') {
        for (const n of CITY_NPCS) {
          if (!this.textures.exists(n.texKey)) {
            // `sheet` = hoja propia del NPC (p.ej. Mordekai); si no, el cuerpo LPC por nombre.
            this.load.spritesheet(n.texKey, n.sheet ?? bodySpriteFor(n.name), { frameWidth: 64, frameHeight: 64 });
          }
        }
      }
      // Historia de Italien a medias: su cuerpo (sale de la nave / trabaja en Asgard).
      if (this.reg.unlocks && italienStage(this.reg.unlocks) !== 'done' && !this.textures.exists('npc_italien')) {
        this.load.spritesheet('npc_italien', bodySpriteFor('Italien'), { frameWidth: 64, frameHeight: 64 });
      }
      // NPCs reclutables del mapa actual (p.ej. Kugo e Italien en 1-1): cargan su cuerpo
      // siempre (son 3 hojas): ya reclutados pueden seguir apareciendo por una misión
      // (Kugo reparte las del acto 2). initRecruitNpcs decide si se pintan.
      const recruitMapId = this.reg.world.getCurrentMap()?.id;
      for (const recruit of RECRUIT_NPCS.filter(r => r.mapId === recruitMapId)) {
        if (!this.textures.exists(recruit.texKey)) {
          this.load.spritesheet(recruit.texKey, bodySpriteFor(recruit.name), { frameWidth: 64, frameHeight: 64 });
        }
      }
      this.load.spritesheet('drop_coin', 'assets/sprites/resources/coin.png', { frameWidth: 16, frameHeight: 16 });
      this.load.spritesheet('drop_coin_silver', 'assets/sprites/resources/coin_silver.png', { frameWidth: 16, frameHeight: 16 });
      this.load.spritesheet('drop_coin_copper', 'assets/sprites/resources/coin_copper.png', { frameWidth: 16, frameHeight: 16 });
      this.load.spritesheet('drop_coin_blue', 'assets/sprites/resources/coin_blue.png', { frameWidth: 16, frameHeight: 16 });
      this.load.spritesheet('drop_coin_purple', 'assets/sprites/resources/coin_purple.png', { frameWidth: 16, frameHeight: 16 });
      this.load.spritesheet('chests', 'assets/sprites/resources/chests.png', { frameWidth: 32, frameHeight: 32 });
      this.load.image('mine_foreman', 'assets/sprites/npcs/capataz.png');   // capataz de la mina (provisional: cuerpo de orco)
      // Estaciones de oficio (construibles). Cargada como imagen: las filas miden
      // 70.4px, así que registramos los frames a mano en registerStationAnimations().
      this.load.image('stations', 'assets/sprites/stations/stations.png');
      // Fragua apagada (textura propia 64×92, sin animación de fuego).
      this.load.spritesheet('forge_off', 'assets/sprites/stations/forge_off.png', { frameWidth: 64, frameHeight: 92 });
      // Fundición apagada (frame de la hoja stations con el fuego retirado, 64×92).
      this.load.spritesheet('workbench', 'assets/sprites/stations/workbench.png', { frameWidth: 34, frameHeight: 25 });
      this.load.spritesheet('sawmill', 'assets/sprites/stations/sawmill.png', { frameWidth: 34, frameHeight: 25 });   // mesa de leñador
      this.load.spritesheet('smelter_off', 'assets/sprites/stations/smelter_off.png', { frameWidth: 64, frameHeight: 92 });
      // Forja: textura apagada (64×64) + hoja encendida de 5 frames 64×64 (fuego + humo).
      // (Los hornos detallados furnace_central/furnace_lvl1 siguen en assets, sin cargar.)
      this.load.spritesheet('forge_off', 'assets/sprites/stations/forge_off.png', { frameWidth: 64, frameHeight: 64 });
      this.load.spritesheet('forge_lit', 'assets/sprites/stations/forge_lit.png', { frameWidth: 64, frameHeight: 64 });
      // Imagen escénica para los temas de parallax 'scenic_*' (vista de mundo).
      this.load.image('paralax_scene', 'assets/sprites/resources/paralax.jpg');
      // Portal = círculo de invocación en el suelo (62×45, blanco: se tiñe por estado en initPortals).
      this.load.image('portal_circle', 'assets/sprites/resources/pentacle_portal.png');

      // Bolsas (equipo secundario): iconos sueltos usados como sprite del drop al invocar.
      this.load.image('bag_1', 'assets/icon/bags/bag_01.png');
      this.load.image('bag_2', 'assets/icon/bags/bag_02.png');
      this.load.image('bag_3', 'assets/icon/bags/bag_3.png');
      this.load.image('bag_4', 'assets/icon/bags/bag_4.png');

      // Mascotas: spritesheet por mascota (sprite que sigue al jugador + drop al invocar).
      for (const cfg of Object.values(PET_REGISTRY)) {
        if (!this.textures.exists(cfg.textureKey)) {
          this.load.spritesheet(cfg.textureKey, cfg.sheetPath, { frameWidth: cfg.frameWidth, frameHeight: cfg.frameHeight });
        }
      }

      // Recursos (drop al suelo desde el panel de invocación)
      this.load.image('madera', 'assets/icon/resources/madera.png');   // drop de Madera (mismo icono que en el inventario)
      // Objetos recogibles del suelo (fijos en Asgard): piedra (→ Piedra) y árbol roto
      // (→ Madera). La textura del drop en inventario ('madera') se carga aparte arriba.
      this.load.image('piedra', 'assets/tilemaps/biomas/grasslands/Objects_separated/Stone5_grass_shadow.png');   // piedra suelta del suelo (recogible)
      this.load.image('piedra_icon', 'assets/icon/resources/piedra.png');
      if (!this.textures.exists('pluma_icon')) this.load.image('pluma_icon', 'assets/icon/resources/pluma.png');   // pluma de los pájaros (ambient-fx)   // drop de 'Piedra' (= icono del inventario)
      this.load.image('seta_marron', 'assets/tilemaps/biomas/forest/Objects_separately/Brown_mushroom.png');   // seta recolectable (MAP_FORAGE)
      this.load.image('broken_tree5', 'assets/tilemaps/biomas/grasslands/Objects_separated/Broken_tree5.png');
      this.load.image('ruin1', 'assets/tilemaps/biomas/grasslands/Objects_separated/Ruin1_grass_shadow.png');   // ruinas del refugio (1-1)
      this.load.image('crushed_stone', 'assets/icon/resources/mining/polvo.png');   // (carbón reutiliza este sprite)

      // Hoja de iconos (Icons.png) como spritesheet 32px: sprite del drop de mineral
      // (frame 17 = icono #23). Mismo frame que el icono de inventario.
      this.load.spritesheet('icons_sheet', 'assets/icon/icons/Icons.png', { frameWidth: 32, frameHeight: 32 });

      // Recursos recolectables (se colocan en mapas que no son el hogar)
      // Menas por tier (el mapa decide cuál spawnea via MapConfig.mineTier).
      this.load.image('rock_tier1', 'assets/sprites/map/skills/rocks/tier1_rock.png');
      this.load.image('rock_stone', 'assets/sprites/map/skills/rocks/stone_rock.png');   // roca de piedra (tier 0)
      this.load.image('rock_tier2', 'assets/sprites/map/skills/rocks/tier2_rock.png');
      this.load.image('rock_tier3', 'assets/sprites/map/skills/rocks/tier3_rock.png');
      this.load.image('rock_tier4', 'assets/sprites/map/skills/rocks/tier4_rock.png');
      this.load.image('rock_tier5', 'assets/sprites/map/skills/rocks/tier5_rock.png');
      this.load.image('rock_tier6', 'assets/sprites/map/skills/rocks/tier6_rock.png');
      this.load.image('rock_tier7', 'assets/sprites/map/skills/rocks/tier7_rock.png');
      this.load.image('rock_tier8', 'assets/sprites/map/skills/rocks/tier8_rock.png');
      this.load.image('rock_tier9', 'assets/sprites/map/skills/rocks/tier9_rock.png');
      this.load.image('rock_tier10', 'assets/sprites/map/skills/rocks/tier10_rock.png');
      this.load.image('rock_gem1', 'assets/sprites/map/skills/rocks/gem1_rock.png');
      this.load.image('rock_gem2', 'assets/sprites/map/skills/rocks/gem2_rock.png');
      this.load.image('rock_gem3', 'assets/sprites/map/skills/rocks/gem3_rock.png');
      this.load.image('rock_gem4', 'assets/sprites/map/skills/rocks/gem4_rock.png');
      this.load.image('rock_gem5', 'assets/sprites/map/skills/rocks/gem5_rock.png');
      this.load.image('rock_gem6', 'assets/sprites/map/skills/rocks/gem6_rock.png');
      this.load.image('rock_gem7', 'assets/sprites/map/skills/rocks/gem7_rock.png');
      this.load.image('rock_gem8', 'assets/sprites/map/skills/rocks/gem8_rock.png');
      this.load.image('rock_gem9', 'assets/sprites/map/skills/rocks/gem9_rock.png');
      this.load.image('rock_gem10', 'assets/sprites/map/skills/rocks/gem10_rock.png');
      this.load.image('mineral_tier2', 'assets/icon/resources/mining/tier2_drop.png');
      this.load.image('mineral_tier3', 'assets/icon/resources/mining/tier3_drop.png');
      this.load.image('mineral_tier4', 'assets/icon/resources/mining/tier4_drop.png');
      this.load.image('mineral_tier5', 'assets/icon/resources/mining/tier5_drop.png');
      this.load.image('mineral_tier6', 'assets/icon/resources/mining/tier6_drop.png');
      this.load.image('mineral_tier7', 'assets/icon/resources/mining/tier7_drop.png');
      this.load.image('mineral_tier8', 'assets/icon/resources/mining/tier8_drop.png');
      this.load.image('mineral_tier9', 'assets/icon/resources/mining/tier9_drop.png');
      this.load.image('mineral_tier10', 'assets/icon/resources/mining/tier10_drop.png');
      this.load.image('gem_tier1', 'assets/icon/resources/gems/gem1_drop.png');
      this.load.image('gem_tier2', 'assets/icon/resources/gems/gem2_drop.png');
      this.load.image('gem_tier3', 'assets/icon/resources/gems/gem3_drop.png');
      this.load.image('gem_tier4', 'assets/icon/resources/gems/gem4_drop.png');
      this.load.image('gem_tier5', 'assets/icon/resources/gems/gem5_drop.png');
      this.load.image('gem_tier6', 'assets/icon/resources/gems/gem6_drop.png');
      this.load.image('gem_tier7', 'assets/icon/resources/gems/gem7_drop.png');
      this.load.image('gem_tier8', 'assets/icon/resources/gems/gem8_drop.png');
      this.load.image('gem_tier9', 'assets/icon/resources/gems/gem9_drop.png');
      this.load.image('gem_tier10', 'assets/icon/resources/gems/gem10_drop.png');
      // Árboles por tier (MapConfig.treeTier, default 1).
      // Solo los árboles plantados a mano (Asgard); ya sin el verde esmeralda: todos los
      // árboles del mapa se talan, no hace falta distinguirlos.
      this.load.image('tree_tier1', 'assets/sprites/map/skills/trees/tree_tier1.png');
      this.load.image('tree_tier2', 'assets/sprites/map/skills/trees/tree_tier2.png');
      this.load.image('tree_tier3', 'assets/sprites/map/skills/trees/tree_tier3.png');
      // Hacha que flota sobre un árbol talable cuando el jugador está cerca.
      this.load.image('axe_hint', 'assets/sprites/player/equip/tools/axes/icons/axe_01_icon.png');
      this.load.image('madera_tier2', 'assets/icon/resources/madera_t2.png');
      this.load.image('madera_tier3', 'assets/icon/resources/madera_t3.png');
      for (const t of [4, 5, 6, 7, 8]) this.load.image(`madera_tier${t}`, `assets/icon/resources/madera_t${t}.png`);
      // Tablas de la mesa de leñador (drop al suelo si la mochila está llena).
      for (const t of [1, 2, 3, 4, 5, 6, 7, 8]) this.load.image(t === 1 ? 'tabla' : `tabla_tier${t}`, `assets/icon/resources/tabla_t${t}.png`);

      // Pociones (consumibles)
      this.load.image('heal_01', 'assets/icon/resources/potions/heal_01.png');
      this.load.image('mana_01', 'assets/icon/resources/potions/mana_01.png');
      this.load.image('heal_02', 'assets/icon/resources/potions/heal_02.png');
      this.load.image('heal_03', 'assets/icon/resources/potions/heal_03.png');

      for (const s of SKILL_SPRITE_SOURCES) {
        for (let i = 1; i <= s.count; i++) {
          const k = `${s.key}_${i}`;
          if (!this.textures.exists(k)) this.load.image(k, `${s.path}${i}.png`);
        }
      }
      for (const s of SKILL_SHEET_SOURCES) {
        if (!this.textures.exists(s.key)) {
          this.load.spritesheet(s.key, s.path, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
        }
      }

      // Equipo: SOLO se precargan las texturas de lo que el jugador lleva puesto
      // (+ la sombra). El registro completo son ~600 MB de textura descomprimida en
      // GPU (hojas LPC de 832–1664 px de ancho, varias cargadas dos veces a 64 y a
      // 128/192 px); subirlo entero satura la VRAM en móvil y provoca tirones. El
      // resto se carga bajo demanda al equipar (ver ensureEquipTextures).
      this.queueEquipSheets(EQUIP_LAYER_REGISTRY['Shadow']);
      for (const cfg of this.equippedLayerConfigs()) this.queueEquipSheets(cfg);

      const mapCfg = this.reg.world.getCurrentMap();
      this.load.image(mapCfg.tilesetKey, mapCfg.tilesetImage);
      for (const ts of mapCfg.extraTilesets ?? []) {
        if (!this.textures.exists(ts.key)) this.load.image(ts.key, ts.image);
      }
      this.load.tilemapTiledJSON(mapCfg.tilemapKey, mapCfg.tilemapJson);
      // Decorado del bioma que rodea el mapa por fuera (árboles, matas, rocas…).
      preloadBiomeSurround(this, biomeOf(mapCfg));
      // Objetos colocados en dradis (capa «Objetos»): sus imágenes salen del propio .tmj,
      // así que se encolan en cuanto se lee (o ya, si el mapa estaba en caché).
      const cachedMap = this.cache.tilemap.get(mapCfg.tilemapKey);
      if (cachedMap) queueMapObjectImages(this, mapCfg.tilemapJson, cachedMap.data);
      else this.load.once(`filecomplete-tilemapJSON-${mapCfg.tilemapKey}`, (_key: string, _type: string, data: any) =>
        queueMapObjectImages(this, mapCfg.tilemapJson, this.cache.tilemap.get(mapCfg.tilemapKey)?.data ?? data));

      // Datos de animación del agua (fotogramas de orillas/agua del pack). Ver initWaterAnimation().
      if (!this.cache.json.exists('water-anims'))
        this.load.json('water-anims', 'assets/tilemaps/biomas/grasslands/water-anims.json');

      // Solo carga texturas para los enemigos del mapa actual + variantes elite/oblivion.
      // Las texturas persisten entre reinicios de escena (textures.exists guard),
      // así que cada tipo se carga una sola vez en toda la sesión.
      const spawnTypes = [...mapCfg.spawns, ...(mapCfg.questSpawns ?? [])].map((s: { enemyType: string }) => s.enemyType);
      const typesToLoad = new Set<string>();
      for (const base of spawnTypes) {
        typesToLoad.add(base);
        typesToLoad.add(`${base}_elite`);
        typesToLoad.add(`${base}_oblivion`);
      }
      // Animales de caza (pueden salir en cualquier mapa con zona «animales», también Asgard).
      for (const t of GameScene.HUNT_ANIMAL_POOL) typesToLoad.add(t);
      // Animales de granja (zona «granja»): hojas pequeñas, se cargan una vez por sesión.
      preloadFarmAnimals(this);
      // Huerto (hoja de plantas + iconos de semillas/cosechas).
      preloadFarm(this);
      preloadInteriors(this);
      FruitBushes.preload(this);
      CaveWorks.preload(this);
      for (const type of typesToLoad) {
        const cfg = ENEMY_REGISTRY[type];
        if (!cfg) continue;
        const baseType = cfg.spriteType ?? type;
        const base = cfg.spriteBase ?? `assets/sprites/enemy/${baseType}`;
        for (const [action, actionCfg] of Object.entries(cfg.actions) as [string, ActionConfig][]) {
          const key = `${baseType}_${action}`;
          if (!this.textures.exists(key)) {
            this.load.spritesheet(
              key,
              `${base}/${actionCfg.filename}.png`,
              { frameWidth: actionCfg.frameWidth, frameHeight: actionCfg.frameHeight },
            );
          }
        }
      }
    }

    create() {
      this.farmAnimals = [];
      this.interior = null;
      this.interiorCache = {};
      this.ambient = null;
      this.mapObjects = [];
      this.farmPlots = null;
      this.farmPen = null;
      this.enemies = [];
      this.spawnTrackers = [];
      this.portalCooldown = false;
      this.sessionKills = {};
      this.eliteKills = 0;
      this.activePortals = [];
      this.autoTarget = null;
      this.autoStuckMs = 0;
      this.autoBlacklist.clear();
      this.autoPath = null;
      this.autoPathFor = null;
      this.autoIdleUntil = 0;
      this.placedBuildings = [];
      this.nodes = [];
      this.cityNpcs = [];
      this.allyTiles.clear();
      this.allyFighters = [];
      this.activeHarvest = null;
      this.moveSelecting = false;
      this.deleteSelecting = false;
      this.interactLatched = false;
      this.currentMapConfig = this.reg.world.getCurrentMap();

      // Si el personaje quedó AFK explorando, loadCharacter restauró su actividad como
      // 'exploring': en vez de montar el mapa de combate, rebotamos al Modo Mundo. El
      // preload ya recargó la textura 'player' del personaje seleccionado, y aquí
      // todavía no hemos creado ningún sprite ni lanzado el HUD, así que arrancar
      // WorldRunScene es seguro (mismo camino que el portal de entrada). entryMapId =
      // último mapa de combate donde estaba (de ahí resume la distancia explorada).
      if (this.reg.activity?.current === 'exploring') {
        this.scene.start('WorldRunScene', { entryMapId: this.currentMapConfig.id });
        this.scene.stop();
        return;
      }

      // GameScene NUNCA es Modo Mundo: aseguramos runMode=false (si quedara en true tras
      // salir del runner, el footer ocultaría el minimapa/tienda y dejaría la UI de
      // carrera encima, impidiendo abrir los menús de ciudad).
      this.reg.playerBridge.setRunMode(false);

      this.animService      = new AnimationService(this);
      this.reg.mapStats?.reset();
      // Actividad AFK: si el personaje quedó recolectando (mining/chopping), conservamos
      // esa actividad — loadCharacter la restauró del snapshot y seguía minando/talando
      // cuando se desconectó, no peleando (vuelve a 'killing' al atacar un enemigo). Los
      // portales limpian el mining/chopping colgado, así que aquí solo sobrevive tras un
      // reload. En cualquier otro caso manda el mapa: con enemigos = matando, sin = idle.
      const resumed = this.reg.activity?.current;
      if (this.currentMapConfig.id === 'hogar') {
        // El hogar es zona segura: nunca se pelea/mina/tala ahí. Forzamos idle SIEMPRE
        // (incluso si se venía recolectando), porque al teletransportarse a la ciudad
        // desde el mapa no se cruza un portal y la actividad colgada seguiría contando
        // AFK (minando/talando) dentro de la ciudad.
        this.reg.activity?.set('idle');
      } else if (resumed !== 'mining' && resumed !== 'chopping') {
        this.reg.activity?.set((this.currentMapConfig.spawns?.length ?? 0) > 0 ? 'killing' : 'idle');
      }

      // Inmediato: lo mínimo para que el primer frame sea válido
      this.initMap();
      this.initDebugGrid();
      this.initPlayer();
      this.initCamera();
      this.initParallax();
      this.mobileInput = { direction: Direction.NONE, lastCardinalDir: Direction.DOWN, isAttackHeld: false };
      this.registry.set(MOBILE_INPUT_KEY, this.mobileInput);
      this.registry.set(MINIMAP_DATA_KEY, this.buildMinimapData());
      this.scene.launch('MobileHUDScene');
      this.createPhysics();
      this.createGameControls();
      this.initLevelUpWatcher();
      this.afkBurstSub?.unsubscribe();
      this.afkBurstSub = this.reg.playerBridge.afkLootBurst$.subscribe(icons => this.playAfkLootBurst(icons));
      // Entrada en negro: arrancamos opaco y revelamos cuando el trabajo pesado de
      // la escena (el delayedCall de abajo) ya ha pasado, no a ciegas. Así el tirón
      // de la carga ocurre con la pantalla quieta en negro y el fade-in sale suave.
      // (El fade-OUT al salir por un portal es corto, 250ms, para que se sienta ágil.)
      this.cameras.main.fadeOut(0, 0, 0, 0);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        this.scene.stop('MobileHUDScene');
        this.mobileInput = null;
        this.gridSub?.unsubscribe();
        this.coordSub?.unsubscribe();
        this.coordOverlay = null;   // sus objetos los destruye el shutdown de la escena
        this.cameraSub?.unsubscribe();
        this.equipSub?.unsubscribe();
        this.gatherLayerSub?.unsubscribe();
        this.summonSub?.unsubscribe();
        this.summonAnimalSub?.unsubscribe();
        this.weatherSub?.unsubscribe();
        this.animationSub?.unsubscribe();
        this.enterRunSub?.unsubscribe();
        this.itemDropSub?.unsubscribe();
        this.dropToWorldSub?.unsubscribe();
        this.throwToWorldSub?.unsubscribe();
        this.chestSub?.unsubscribe();
        this.placementSub?.unsubscribe();
        this.clearedSub?.unsubscribe();
        this.windowOpenSub?.unsubscribe();
        this.forgeProducingSub?.unsubscribe();
        this.moveSub?.unsubscribe();
        this.deleteSub?.unsubscribe();
        this.removedSub?.unsubscribe();
        if (this.reg.cityBuild) this.reg.cityBuild.autoPlacer = null;
        this.pxSub?.unsubscribe();
        this.pxWarpP.length = 0;
        this.surround = null;   // sus sprites los destruye el shutdown de la escena
        // No re-spawnear el original durante el teardown (la persistencia lo conserva).
        if (this.buildPlacement) this.buildPlacement.moving = undefined;
        this.cancelBuildPlacement();
        this.reg.cityBuild?.cancelPlacement();
        this.reg.cityBuild?.cancelMoveMode();
        this.reg.cityBuild?.cancelDeleteMode();
        this.moveSelecting = false;
        this.deleteSelecting = false;
        this.placedBuildings = [];
        this.groundPickups = [];
        this.cachedNearPickup = null;
        this.fruitBushes = null;
        this.cachedNearBush = null;
        this.activeChests = [];
        this.mapChest = null;
        this.mineForeman = null;
        this.caveWorks?.destroy();
        this.caveWorks = null;
        this.reg.caveWorks?.leave();
        this.cachedNearMapChest = false;
        this.refugio = null;
        this.cachedFixture = null;
        this.cachedNearRuins = false;
        this.reg.interaction?.setContext('attack');
        this.statsSub?.unsubscribe();
        this.magicSub?.unsubscribe();
        this.skillSub?.unsubscribe();
        this.player?.clearLayers();
        this.petSub?.unsubscribe();
        this.petSub = null;
        this.pet?.destroy();
        this.pet = null;
        this.petId = null;
        this.lvlSub?.unsubscribe();
        this.lvlSub = null;
        this.afkBurstSub?.unsubscribe();
        this.afkBurstSub = null;
        this.lvlUpBox = null;    // el shutdown de la escena ya destruye cartel y efectos
        this.chopPlate = null;
        this.lvlUpBack = null;
        this.lvlUpFront = null;
        this.events.off('enemyAttackPlayer');
        this.events.off('enemyDied');
      });

      // Diferido: trabajo pesado en el siguiente frame para no bloquear el
      // 'load' handler y evitar las [Violation] warnings.
      this.time.delayedCall(0, () => {
        this.registerEnemyAnimations();
        this.registerDropTextures();
        this.registerStationAnimations();
        this.initSpawns();
        this.initAnimalSpawns();
        // Asgard: la zona «granja» es el corral del jugador (FarmPen); en otros mapas,
        // animales de decorado al azar.
        this.farmAnimals = this.currentMapConfig.id === 'hogar' ? []
          : spawnFarmAnimals(this, this.mapZones.regions.granja ?? [], this.collisionTiles);
        if (this.currentMapConfig.id === 'hogar' && this.reg.farm) {
          this.farmPen = new FarmPen(this, this.reg.farm, this.mapZones.tiles.granja ?? null, this.collisionTiles);
          this.farmPlots = new FarmPlots(this, this.reg.farm);
          this.refreshFarmBeds();
        }
        // Los grupos de misión no cuentan en el «máx. de enemigos» del panel del mapa.
        this.reg.mapStats?.setTrackers(this.spawnTrackers.filter(t => !t.untilQuest));
        this.initEnemyAttackListener();
        this.createDrops();
        this.initItemDropListener();
        this.initPortals();
        this.initMapStatsTimers();
        this.initEquipLayers();
        this.initSummonListener();
        this.initEnterRunListener();
        this.initChestListener();
        this.initBuildPlacementListener();
        this.initBuildClearedListener();
        if (this.currentMapConfig.id === 'hogar') this.initPlacedBuildings();
        if (this.currentMapConfig.id === 'hogar') this.initCityNpcs();
        if (this.currentMapConfig.id === 'hogar') this.initGroundPickups();
        this.initForage();
        this.initRecruitNpcs();
        this.initItalienStory();
        this.initAllies();
        this.initHarvestNodes();
        this.initAmbient();
        // Nunca aparecer encima de un edificio, NPC, roca/árbol o agua: al lado.
        this.ensurePlayerOnFreeTile();
        this.initStatsListener();
        this.registerSkillAnimations();
        this.initSkillListener();
        this.initSkillTargetChecker();
        this.initPet();
        // Pesado terminado → margen de un par de frames para que el stall de subida
        // de texturas a GPU pase con la pantalla quieta en negro, y revelar suave.
        this.time.delayedCall(60, () => this.cameras.main.fadeIn(400, 0, 0, 0));
        this.time.delayedCall(600, () => this.reg.playerBridge?.emitSceneReady());
      });
    }

    override update(_time: number, delta: number) {
      const __t0 = performance.now();
      this.cullGrove(delta);

      // Tras tocar un portal: el jugador frena en seco y se queda quieto durante el
      // fundido (sin input, sin automatización, sin físicas), en vez de seguir
      // andando mientras la cámara hace fade. Da sensación de "entrar" al portal.
      if (this.portalCooldown) {
        this.reg.autoAttack?.pauseAutomation();
        this.gridPhysics.stop();
        this.player.syncLayers();
        return;
      }

      // Cruzando la puerta de un interior: la animación mueve al PJ; nada de input.
      if (this.interior?.busy) {
        this.reg.autoAttack?.pauseAutomation();
        this.interior.update(delta, this.player.getPosition());
        this.player.syncLayers();
        this.player.getSprite().setDepth(this.player.getPosition().y);
        this.updateParallax(delta);
        this.ambient?.update(delta);
        return;
      }

      // Colocando/moviendo/borrando un edificio: el PJ se queda quieto (el toque y el
      // arrastre son para el ghost, no para mover). El fondo sí sigue animándose.
      if (this.buildPlacement || this.moveSelecting || this.deleteSelecting) {
        this.reg.autoAttack?.pauseAutomation();
        this.gridPhysics.stop();
        this.player.syncLayers();
        this.updateParallax(delta);
        this.ambient?.update(delta);
        return;
      }

      this.gridControls.update();
      this.updateParallax(delta);
      this.ambient?.update(delta);
      this.updateAxeHints();

      // Modo híbrido: input manual (movimiento o mantener atacar) solo suspende el
      // AUTO-MOVIMIENTO; el auto sigue pegando a lo que tengas a tiro y lanzando skills.
      const auto = this.reg.autoAttack;
      if (this.mobileInput?.isAttackHeld || this.gridControls.hasManualInput()) {
        auto?.pauseMovement();
      }
      const autoPaused = auto?.isPausedByManual ?? false;
      if (auto?.isEnabled && !autoPaused) this.runAutoAttack(delta, !auto.isMovementPaused);
      // Con el auto-ataque encendido también se lanzan solas las habilidades de la fila de
      // ABAJO (arco de dentro), de izquierda a derecha. Sin auto-ataque, solo al pulsar.
      if (auto?.isEnabled && !autoPaused) this.runAutoSkills(delta);
      this.updateAutoTargetMarker(auto?.isEnabled === true && !autoPaused);
      this.updateNpcQuestMarkers();
      this.updateForgeBadges();
      // Buffos de velocidad de movimiento (p.ej. Super Saiyan +50 % → ×1,5).
      this.gridPhysics.speedMult = 1 + (this.reg.buff?.getValue('moveSpeed') ?? 0) / 100;
      this.gridPhysics.update(delta);
      const feet = this.player.getPosition();
      for (const a of this.farmAnimals) a.update(delta, feet);
      this.farmPen?.update(delta, feet);
      if (this.interior?.inside) {
        this.reg.autoAttack?.pauseAutomation();   // dentro no hay a quién perseguir
        this.interior.update(delta, feet);
      } else {
        this.checkInteriorDoors(feet);
      }

      // Contexto del botón de acción: cofre cerca → abrir cofre; si no, tienda
      // (u otro edificio con ventana) cerca → abrir ventana; si no → atacar.
      // Refresca el "qué tienes cerca" cada 4 frames, no cada frame → menos CPU.
      if ((this.interactFrame++ & 3) === 0) {
        this.cachedNearChest    = this.nearestOpenableChest();
        this.cachedFixture      = this.cachedNearChest ? null : this.nearFixture();
        this.cachedNearMapChest = !!this.cachedFixture;
        if (this.refugio && !this.refugio.built && this.reg.unlocks?.hasFlag(REFUGIO_FLAG)) this.buildRefugio();
        else if (this.refugio?.built && !this.reg.unlocks?.hasFlag(REFUGIO_FLAG)) this.unbuildRefugio();
        this.cachedNearWindow   = (this.cachedNearChest || this.cachedNearMapChest) ? null : this.nearestWindowBuilding();
        this.cachedNearNode     = (!this.cachedNearChest && !this.cachedNearMapChest && !this.cachedNearWindow) ? this.nearestHarvestable() : null;
        this.cachedNearNpc      = (!this.cachedNearChest && !this.cachedNearMapChest && !this.cachedNearWindow && !this.cachedNearNode) ? this.nearestNpc() : null;
        this.cachedNearSealedPortal = (!this.cachedNearChest && !this.cachedNearMapChest && !this.cachedNearWindow && !this.cachedNearNode && !this.cachedNearNpc) ? this.nearestSealedPortal() : null;
        this.cachedNearPickup   = (!this.cachedNearChest && !this.cachedNearMapChest && !this.cachedNearWindow && !this.cachedNearNode && !this.cachedNearNpc) ? this.nearestPickup() : null;
        this.cachedNearRuins    = !this.cachedNearSealedPortal && !this.cachedNearNpc && this.nearRuins();
        this.cachedNearBush     = (!this.cachedNearChest && !this.cachedNearMapChest && !this.cachedNearWindow && !this.cachedNearNode && !this.cachedNearNpc && !this.cachedNearPickup)
          ? this.nearestFruitBush() : null;
      }
      const nearChest = this.cachedNearChest;
      const nearMapChest = this.cachedNearMapChest;
      const nearWindow = this.cachedNearWindow;
      const nearNode = this.cachedNearNode;
      const nearNpc = this.cachedNearNpc;
      const nearSealedPortal = this.cachedNearSealedPortal;
      const nearPickup = this.cachedNearPickup;
      // La herramienta es "pegajosa": al encarar un recurso se muestra y se MANTIENE
      // aunque te alejes. Solo se quita al atacar a un enemigo / otra acción (strike).
      // (Los árboles del mapa no: están por todas partes; el hacha sale al dar el primer hachazo.)
      if (nearNode && !nearNode.mapTree) this.setActiveHarvest(nearNode.kind);
      this.reg.interaction?.setContext(
        nearChest ? 'chest'
        : nearMapChest ? (this.cachedFixture === 'farm' ? 'farm' : this.cachedFixture === 'mine' || this.cachedFixture === 'caveWorks' ? 'talk' : 'chest')
        : nearWindow ? (['shop', 'windmill', 'stable'].includes(nearWindow.building.type) ? 'shop' : nearWindow.building.type === 'farmland' ? 'farm' : 'forge')
        : nearNode ? HARVEST_KINDS[nearNode.kind].context
        : nearNpc ? 'talk'
        : (nearPickup || this.cachedNearBush) ? 'pickup' : 'attack');

      // Diálogo abierto + ya no hay NPC cerca → cerrarlo (te alejaste). Los diálogos
      // manuales (recompensa de misión) NO se cierran así: solo con toque/cerrar.
      // Se mide la distancia a QUIEN HABLA, no el «NPC cercano» del botón: ese se anula si
      // hay un árbol o una roca al lado y cerraba el bocadillo nada más abrirlo.
      if (this.reg.dialogue?.isOpen && !this.reg.dialogue.isManual && !this.dialogueSpeakerInRange()) this.reg.dialogue.dismiss();
      this.updateDialogueAnchor();

      // Ventana de portal sellado: aparece FLOTANDO sobre el portal al acercarte (sin
      // pulsar) y se ancla a su posición en pantalla cada frame; se cierra al alejarte.
      if (!nearSealedPortal && this.cachedNearRuins) this.updateRuinsWindow();
      else this.updateSealedPortalWindow(nearSealedPortal);

      // Si la ventana de cofre de ciudad está abierta y el jugador se alejó del
      // cofre CONCRETO que abrió (cada cofre es su propio almacén) → cerrar.
      const openChestId = this.reg.summon.townChestIsOpen$.value;
      if (openChestId) {
        const pos   = this.player.getPosition();
        const range = GameScene.CHEST_INTERACT_RANGE;
        const near = this.activeChests.some(c => {
          if (!c.isTownChest || c.chestId !== openChestId) return false;
          // Bordes del sprite (coherente con nearestOpenableChest): si no, al estar
          // pegado a un cofre grande lo daría por "lejos" y lo cerraría al instante.
          const b = c.sprite.getBounds();
          const dx = Math.max(b.left - pos.x, 0, pos.x - b.right);
          const dy = Math.max(b.top  - pos.y, 0, pos.y - b.bottom);
          return dx * dx + dy * dy <= range * range;
        });
        if (!near) this.reg.summon.townChestCloseRequest$.next();
      }

      // Ventana de edificio (tienda/fragua) abierta: se cierra al ALEJARTE, pero solo
      // tras haber estado cerca al menos una vez (windowProximityArmed). Si no, pulsar
      // el edificio desde lejos lo abriría y el mismo frame lo cerraría (parecía que "no
      // pasaba nada"): el jugador no se mueve hacia el edificio al pulsarlo.
      if (this.reg.cityBuild?.windowOpen$.value) {
        if (this.nearestWindowBuilding() || this.nearFixture()) {
          this.windowProximityArmed = true;
        } else if (this.windowProximityArmed) {
          this.reg.cityBuild.requestCloseWindow();
        }
      } else {
        this.windowProximityArmed = false;   // ventana cerrada → re-armar para la próxima
      }

      // Botón de acción: cofre cerca → abrir; tienda cerca → abrir su ventana
      // (una sola vez por pulsación, vía latch); si no → golpear.
      // El latch marca que este apretón ya interactuó: así, cuando el cofre/ventana
      // deja de contar como "cercano" tras abrirse (p.ej. el cofre de ciudad sale de
      // nearestOpenableChest al abrirse), el botón aún pulsado NO suelta un golpe.
      if (this.mobileInput?.isAttackHeld) {
        // Con un diálogo abierto, el botón (bocadillo) actúa como un toque en el cuadro:
        // pasa de página/línea y en la última lo CIERRA. Antes volvía a hablar con el NPC
        // y reabría la conversación sin fin.
        if (this.reg.dialogue?.isOpen) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.reg.dialogue.requestNext();
          }
        } else if (nearChest) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.openChest(nearChest);
          }
        } else if (nearMapChest) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.openFixture(this.cachedFixture ?? 'mapChest');
          }
        } else if (nearWindow) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.openBuildingWindow(nearWindow);
          }
        } else if (nearNpc) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.talkToNpc(nearNpc);
          }
        } else if (nearPickup) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.collectPickup(nearPickup);
          }
        } else if (this.cachedNearBush) {
          if (!this.interactLatched) {
            this.interactLatched = true;
            this.harvestFruitBush(this.cachedNearBush);
          }
        } else if (!this.player.isAttacking && !this.interactLatched) {
          this.strike();
        }
      } else {
        this.interactLatched = false;   // botón soltado → permite reabrir
      }

      const playerPos = this.player.getPosition();
      // Recuerda la casilla de los pies en este mapa (para volver aquí al reentrar).
      this.reg.world.rememberPos(this.currentMapConfig.id,
        Math.floor(playerPos.x / GameScene.TILE_SIZE), Math.floor(playerPos.y / GameScene.TILE_SIZE),
        playerPos.x, playerPos.y);
      this.updateAllies(delta);
      this.caveWorks?.update(delta, playerPos);
      for (let i = 0; i < this.enemies.length; i++) {
        this.enemies[i].update(delta, playerPos);
      }
      if (this.coordOverlay) {
        // Casilla que ocupa el jugador (= su tilePos: el sprite apoya los pies en el borde inferior).
        this.coordTile.x = Math.floor(playerPos.x / GameScene.TILE_SIZE);
        this.coordTile.y = Math.floor((playerPos.y - 1) / GameScene.TILE_SIZE);
        this.coordOverlay.update(this.coordTile);
      }
      if (this.lvlUpBox?.active) {
        this.lvlUpBox.setPosition(playerPos.x, playerPos.y - 160);
      }
      this.chopPlate?.update(playerPos.x, playerPos.y);
      if (this.lvlUpBack?.active) {
        this.lvlUpBack.setPosition(playerPos.x, playerPos.y).setDepth(this.player.sprite.depth - 10);
      }
      if (this.lvlUpFront?.active) {
        this.lvlUpFront.setPosition(playerPos.x, playerPos.y).setDepth(this.player.sprite.depth + 5);
      }
      this.updatePortals(playerPos, delta);
      this.checkPortals(playerPos);
      this.updatePet(delta, playerPos);
      this.player.syncLayers();
      this.player.getSprite().setDepth(playerPos.y);
      this.updateAuras();
      // Diagnóstico: tiempo de lógica de la escena (lo lee el overlay de FPS para
      // separar coste de update vs render). Coste despreciable (2× performance.now).
      (this.game as any).__logicMs = performance.now() - __t0;
    }

    /** `canMove = false` (modo híbrido: el jugador se está moviendo a mano): no anda ni
     *  persigue; solo pega a lo que esté a tiro, girándose hacia ello para el golpe. */
    private runAutoAttack(delta: number, canMove = true): void {
      const pos = this.player.getPosition();

      // Objetivo inválido (muerto o de un mapa anterior) → re-seleccionar
      if (this.autoTarget && (this.autoTarget.isDead || !this.enemies.includes(this.autoTarget))) {
        this.autoTarget = null;
      }
      if (!this.autoTarget) {
        if (canMove && this.time.now < this.autoIdleUntil) return;
        this.autoTarget = this.pickAutoTarget(pos.x, pos.y);
        this.autoStuckMs = 0;
        if (!this.autoTarget) return;
      }

      let target = this.autoTarget;
      let ep = target.getPixelPos();
      let dx = ep.x - pos.x;
      let dy = ep.y - pos.y;
      let distSq = dx * dx + dy * dy;

      // Con bastón (ranged) el jugador se detiene lejos para disparar; en melee, pegado.
      const stopTiles = this.rangedWeapon ? GameScene.RANGED_STOP_TILES : 2;
      const STOP_RANGE = GameScene.TILE_SIZE * stopTiles;

      // Si el objetivo queda más allá del rango de ataque y tienes otro encima, no
      // pases de largo: cambia. El umbral escala con el rango de parada (melee 4, ranged +2).
      const FAR  = GameScene.TILE_SIZE * (stopTiles + 2);
      const NEAR = GameScene.TILE_SIZE * 2.2;
      if (distSq > FAR * FAR) {
        const close = this.pickCloseEnemy(pos.x, pos.y, NEAR);
        if (close && close !== target) {
          this.autoTarget = target = close;
          ep = target.getPixelPos();
          dx = ep.x - pos.x;
          dy = ep.y - pos.y;
          distSq = dx * dx + dy * dy;
          this.autoStuckMs = 0;
        }
      }

      // Híbrido: si el objetivo no está a tiro, pega a cualquier otro que sí lo esté
      // (sin cambiar el objetivo de persecución).
      if (!canMove && distSq > STOP_RANGE * STOP_RANGE) {
        const inReach = this.pickCloseEnemy(pos.x, pos.y, STOP_RANGE);
        if (inReach) {
          ep = inReach.getPixelPos();
          dx = ep.x - pos.x;
          dy = ep.y - pos.y;
          distSq = dx * dx + dy * dy;
        }
      }

      const dist = Math.sqrt(distSq);
      const cardinalDir = this.autoVecToCardinal(dx, dy);

      if (!canMove) {
        // Moviéndose a mano: solo gira al enemigo en el instante del golpe (si no, se
        // pelearía con la cara del movimiento); al acabar el tajo vuelve a mirar al andar.
        this.autoStuckMs = 0;
        if (dist <= STOP_RANGE && !this.player.isAttacking) {
          this.player.currentDirection = cardinalDir;
          this.strike(cardinalDir);
        }
        return;
      }

      if (dist <= STOP_RANGE) {
        this.autoStuckMs = 0;
        this.player.currentDirection = cardinalDir;
        if (!this.player.isAttacking) {
          this.strike();
        }
        return;
      }

      // Hacia dónde andar: recto si no hay nada en medio; si no, rodeando el obstáculo.
      const wp = this.autoWaypoint(pos.x, pos.y, ep.x, ep.y, target);
      if (!wp) {
        // No se puede llegar (encerrado, al otro lado de un muro): a por otro, y un respiro
        // antes de volver a buscar para no recalcular caminos imposibles cada fotograma.
        this.autoBlacklist.set(target, this.time.now + 6000);
        this.autoTarget = null;
        this.autoStuckMs = 0;
        this.autoIdleUntil = this.time.now + 300;
        return;
      }
      const mx = wp.x - pos.x, my = wp.y - pos.y;
      // Rodeando mira hacia donde anda; yendo recto, hacia el enemigo (como siempre).
      this.gridPhysics.movePlayer(this.autoVecTo8Dir(mx, my), this.autoPath ? this.autoVecToCardinal(mx, my) : cardinalDir);

      // Anti-atasco: si llevamos >1.2s sin avanzar (otro enemigo o un animal en medio),
      // descartamos este objetivo unos segundos y probamos con el siguiente
      const movedSq = (pos.x - this.autoLastX) ** 2 + (pos.y - this.autoLastY) ** 2;
      this.autoLastX = pos.x;
      this.autoLastY = pos.y;
      if (movedSq < 0.25) {
        this.autoStuckMs += delta;
        if (this.autoStuckMs > 1200) {
          this.autoBlacklist.set(target, this.time.now + 4000);
          this.autoTarget = null;
          this.autoStuckMs = 0;
        }
      } else {
        this.autoStuckMs = 0;
      }
    }

    // Auto-skills: lanza UNA habilidad por pasada, rotando entre las equipadas
    // (HUD + barra de skills), con una pausa entre casts para que se encadenen
    // con ritmo en vez de dispararse todas a la vez. Mismo camino que pulsar el
    // botón (request → activate$): respeta maná, cooldown y daño por esfera.
    /** Flechita "▼" flotando sobre el objetivo actual del auto-ataque: con varios
     *  enemigos en pantalla hace legible a por cuál va el personaje. Se oculta sin
     *  objetivo, con el auto apagado o pausado por input manual. */
    private updateAutoTargetMarker(autoActive: boolean): void {
      // El restart de escena destruye el texto pero el campo sobrevive (la instancia
      // de GameScene se reutiliza) → soltar la referencia muerta.
      if (this.autoTargetMarker && !this.autoTargetMarker.active) this.autoTargetMarker = null;

      const t = this.autoTarget;
      if (!autoActive || !t || t.isDead || !t.sprite?.active) {
        this.autoTargetMarker?.setVisible(false);
        return;
      }
      if (!this.autoTargetMarker) {
        this.autoTargetMarker = this.add.text(0, 0, '▼', {
          fontSize: '26px', color: '#ffd700', fontStyle: 'bold',
          stroke: '#000000', strokeThickness: 5,
        }).setOrigin(0.5, 1).setDepth(6000);
      }
      const bob = Math.sin(this.time.now / 160) * 3;   // balanceo suave
      this.autoTargetMarker
        .setVisible(true)
        .setPosition(t.sprite.x, t.sprite.y - t.sprite.displayHeight * 0.45 + bob);
    }

    /** Marcador flotante RPG sobre los NPCs con misión (Mordekai), estilo "oro vectorial"
     *  (B de la galería): "!" dorado si la misión está DISPONIBLE, "!" plateado si ya te
     *  la dio (activa/en curso), "?" dorado si se puede entregar, y nada si está
     *  completada. Se crea perezosamente por NPC (la instancia de escena se reutiliza; el
     *  restart destruye la imagen pero recrea el array). */
    private updateNpcQuestMarkers(): void {
      const quests = this.reg.quests;
      this.ensureQuestMarkerTextures();
      // La textura está a resolución FÍSICA: escala 1/zoom → 1 texel = 1 píxel de pantalla.
      const scale = 1 / this.cameras.main.zoom;
      // Balanceo lento (±2 px CSS) a saltos de píxel físico entero, para que no emborrone.
      const bob = Math.round(Math.sin(this.time.now / 300) * 2 * NATIVE_DPR) * scale;
      for (const npc of this.cityNpcs) {
        // Referencia muerta tras un restart de escena → soltarla.
        if (npc.marker && !npc.marker.active) npc.marker = undefined;
        // Estado de la misión → textura:
        //  · disponible (sin dar aún) → "!" dorado
        //  · dada / en curso (activa) → "!" plateado ("ya la tienes")
        //  · objetivo cumplido → "?" dorado (entrégala)
        //  · completada / sin misión → sin marcador
        let texKey = '';
        if (quests && npc.questId && npc.sprite.active) {
          // La misión vigente del NPC, no una fija: la cadena avanza y el marcador con
          // ella (al cobrar una aparece la siguiente, y el "?" vuelve al completarla).
          const def = quests.questForGiver(npc.name);
          if (def) {
            if (quests.isClaimable(def)) texKey = 'quest_ques';
            else if (quests.isActive(def)) texKey = 'quest_excl_active';
            else texKey = 'quest_excl';
          }
        }
        if (!texKey) { npc.marker?.setVisible(false); continue; }
        if (!npc.marker) {
          // Origen en la punta del rabito del bocadillo (no en el borde del lienzo, que lleva margen para el halo).
          npc.marker = this.add.image(0, 0, texKey).setOrigin(0.5, GameScene.QUEST_MARKER_TIP_Y).setDepth(6000);
        }
        npc.marker.setTexture(texKey)
          .setScale(scale)
          .setVisible(true)
          .setPosition(Math.round(npc.sprite.x), Math.round(npc.sprite.y - npc.sprite.displayHeight * 0.42) + bob);
      }
    }

    /** Alto del bocadillo de misión (cuerpo + rabito) en px CSS de pantalla (≈ 1/2 del NPC, que mide 64). */
    private static readonly QUEST_MARKER_CSS_PX = 30;

    /** Lienzo del marcador en unidades de diseño: bocadillo de 52×58 (cuerpo 0..48 + rabito hasta 58)
     *  con 6 de margen a cada lado para el halo del «?». */
    private static readonly QM_PAD = 6;
    private static readonly QM_W = 52 + 2 * GameScene.QM_PAD;
    private static readonly QM_H = 58 + 2 * GameScene.QM_PAD;
    /** Punta del rabito en fracción del alto del lienzo (origen Y de la imagen). */
    private static readonly QUEST_MARKER_TIP_Y = (58 + GameScene.QM_PAD) / GameScene.QM_H;

    /** Genera (una vez) las texturas de los marcadores de misión: bocadillo de madera
     *  (diseño «A · Bocadillo de madera», canvas «Marcadores de misión — ! y ?»).
     *  · disponible: madera con «!» dorado · en curso: hierro con «!» plateado
     *  · entregar: oro con «?» claro y halo.
     *  Se dibujan a resolución FÍSICA y se pintan a escala 1/zoom (1 texel = 1 px de
     *  pantalla). El signo es pixel art en rejilla, CENTRADO en el cuerpo del bocadillo
     *  (no en el lienzo, que incluye el rabito), con cada celda redondeada a texel entero. */
    private ensureQuestMarkerTextures(): void {
      if (this.textures.exists('quest_excl')) return;
      type Pal = { body: string; hi: string; shade: string; edge: string; glyph: string; glyphHi: string; halo?: string };
      const WOOD: Pal = { body: '#c08349', hi: '#d99a5a', shade: '#8a5530', edge: '#3a2414', glyph: '#ffd79a', glyphHi: '#fff6d8' };
      const IRON: Pal = { body: '#7d7468', hi: '#9b9285', shade: '#5c554c', edge: '#22262c', glyph: '#dfe4ea', glyphHi: '#ffffff' };
      const GOLD: Pal = { body: '#ffd21e', hi: '#fff6b8', shade: '#e08a00', edge: '#3a2200', glyph: '#fffbe0', glyphHi: '#ffffff', halo: '#ffd79a' };

      const P = GameScene.QM_PAD;
      const k = (GameScene.QUEST_MARKER_CSS_PX * NATIVE_DPR) / 58;       // texels por unidad de diseño
      const W = Math.round(GameScene.QM_W * k), H = Math.round(GameScene.QM_H * k);

      // Signos en rejilla (X = celda llena). Mismo alto (8 filas) para que ambos queden a la misma altura.
      const GLYPHS: Record<'!' | '?', string[]> = {
        '!': ['XX', 'XX', 'XX', 'XX', 'XX', '..', 'XX', 'XX'],
        '?': ['.XXX.', 'XX.XX', '...XX', '..XX.', '..XX.', '.....', '..XX.', '..XX.'],
      };

      const make = (key: string, glyph: '!' | '?', pal: Pal) => {
        const tex = this.textures.createCanvas(key, W, H)!;
        const ctx = tex.getContext();

        // --- Bocadillo, en unidades de diseño (escala k, desplazado por el margen).
        ctx.save();
        ctx.scale(k, k);
        ctx.translate(P, P);
        if (pal.halo) {
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = pal.halo;
          ctx.beginPath(); ctx.arc(26, 24, 30, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
        const bubble = () => {
          ctx.beginPath();
          ctx.moveTo(10, 2); ctx.lineTo(42, 2);
          ctx.arcTo(50, 2, 50, 10, 8); ctx.lineTo(50, 40);
          ctx.arcTo(50, 48, 42, 48, 8); ctx.lineTo(32, 48);
          ctx.lineTo(26, 57); ctx.lineTo(20, 48); ctx.lineTo(10, 48);
          ctx.arcTo(2, 48, 2, 40, 8); ctx.lineTo(2, 10);
          ctx.arcTo(2, 2, 10, 2, 8); ctx.closePath();
        };
        bubble();
        ctx.fillStyle = pal.body; ctx.fill();
        ctx.save();
        bubble(); ctx.clip();
        ctx.fillStyle = pal.hi; ctx.fillRect(2, 2, 48, 9);        // luz arriba
        ctx.fillStyle = pal.shade; ctx.fillRect(2, 41, 48, 7);    // sombra abajo del cuerpo
        ctx.restore();
        bubble();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = pal.edge; ctx.lineWidth = 3; ctx.stroke();
        ctx.restore();

        // --- Signo pixel art, a texels enteros, centrado en el cuerpo (x 2..50, y 2..48).
        const rows = GLYPHS[glyph];
        const cols = rows[0].length;
        const cell = Math.max(2, Math.round(3.3 * k));               // lado de celda en texels
        const o = Math.max(1, Math.round(1.5 * k));                  // contorno en texels
        const gw = cols * cell, gh = rows.length * cell;
        const gx = Math.round((P + 26) * k - gw / 2);
        const gy = Math.round((P + 25) * k - gh / 2);
        const each = (fn: (x: number, y: number) => void) =>
          rows.forEach((r, j) => [...r].forEach((c, i) => { if (c === 'X') fn(gx + i * cell, gy + j * cell); }));
        ctx.fillStyle = pal.edge;
        each((x, y) => ctx.fillRect(x - o, y - o, cell + 2 * o, cell + 2 * o));
        ctx.fillStyle = pal.glyph;
        each((x, y) => ctx.fillRect(x, y, cell, cell));
        // Brillo: la primera fila del signo, un tono más claro.
        ctx.fillStyle = pal.glyphHi;
        [...rows[0]].forEach((c, i) => { if (c === 'X') ctx.fillRect(gx + i * cell, gy, cell, Math.max(1, Math.round(cell / 3))); });

        tex.refresh();
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      };
      make('quest_excl', '!', WOOD);
      make('quest_excl_active', '!', IRON);
      make('quest_ques', '?', GOLD);
    }

    /** Skills equipadas en ranuras del HUD DESBLOQUEADAS (talentos GlobalTalentsService.SKILL_SLOT_NODES).
     *  Una skill en una ranura oculta no cuenta (p.ej. para el dash). */
    private unlockedHudSkillIds(): string[] {
      const hud = this.reg.hudSlots;
      const out: string[] = [];
      (hud?.slots ?? []).forEach((id, i) => {
        if (id && hud.isOpen(i)) out.push(id);
      });
      return out;
    }

    /** Fila del HUD en modo auto-ataque = la PÁGINA de habilidades a la vista, de izquierda
     *  a derecha. Solo ranuras desbloqueadas y con habilidad (las pociones no cuentan). */
    private bottomRowHudSkillIds(): string[] {
      const hud = this.reg.hudSlots;
      const out: string[] = [];
      (hud?.pageIndices() ?? []).forEach(i => {
        const id = hud.slots[i];
        if (id && !id.startsWith('item:') && (this.reg.talent?.isUnlocked(id) ?? true)) out.push(id);
      });
      return out;
    }

    /** Auto-ataque: lanza en rueda las habilidades de la fila de abajo (izquierda → derecha).
     *  Si a la que le toca le falta recarga, maná u objetivo, prueba la siguiente en ese orden. */
    private runAutoSkills(delta: number): void {
      this.autoSkillGapMs -= delta;
      if (this.autoSkillGapMs > 0) return;
      const talent = this.reg.talent;
      const acts   = this.reg.skillActivation;
      const ids = this.bottomRowHudSkillIds();
      if (!talent || !acts || !ids.length) { this.autoSkillGapMs = 250; return; }
      const mp = this.reg.playerState?.snapshot()?.mp ?? 0;
      for (let i = 0; i < ids.length; i++) {
        const k = (this.autoSkillIdx + i) % ids.length;
        const node    = talent.nodes.find(n => n.id === ids[k]);
        const ability = node?.effect?.ability;
        if (!ability || ability === 'dash') continue;   // dash automático marearía
        if (acts.isOnCooldown(ability) || !acts.hasTarget(ability)) continue;
        if ((SKILL_REGISTRY[ability]?.manaCost ?? 0) > mp) continue;
        acts.request(ability, node.effect.base, true);
        this.autoSkillIdx   = (k + 1) % ids.length;   // la próxima vez, la de su derecha
        this.autoSkillGapMs = 1100;
        return;
      }
      this.autoSkillGapMs = 250;   // ninguna lista: se vuelve a mirar en breve
    }

    /** Punto (px) hacia el que debe andar el auto-ataque para llegar a `target`, que está
     *  en (ex, ey): el propio enemigo si el camino recto está libre; si no, el siguiente
     *  punto del camino por casillas que rodea el obstáculo. `null` = no hay camino.
     *  Se recalcula cada AUTO_REPATH_MS (el enemigo se mueve) o al cambiar de objetivo. */
    private autoWaypoint(px: number, py: number, ex: number, ey: number, target: Enemy): TilePoint | null {
      const T = GameScene.TILE_SIZE;
      const blockedPx = (x: number, y: number) => this.gridPhysics.isTileBlocked(x, y);
      const clear = (x: number, y: number) => lineClear(blockedPx, px, py, x, y, T / 4, T * 0.3);
      const now = this.time.now;

      if (this.autoPathFor !== target || now >= this.autoPathAt) {
        this.autoPathFor = target;
        this.autoPathAt = now + GameScene.AUTO_REPATH_MS;
        if (clear(ex, ey)) {
          this.autoPath = null;
        } else {
          const tiles = findTilePath(
            (tx, ty) => blockedPx((tx + 0.5) * T, (ty + 0.5) * T),
            Math.floor(px / T), Math.floor(py / T), Math.floor(ex / T), Math.floor(ey / T));
          if (!tiles) { this.autoPath = null; this.autoPathFor = null; return null; }
          this.autoPath = tiles.map(t => ({ x: (t.x + 0.5) * T, y: (t.y + 0.5) * T }));
          this.autoPathIdx = Math.min(1, this.autoPath.length - 1);   // [0] es la casilla donde ya está
        }
      }
      const path = this.autoPath;
      if (!path) return { x: ex, y: ey };

      const reached = (p: TilePoint) => (p.x - px) ** 2 + (p.y - py) ** 2 < (T * 0.35) ** 2;
      // Punto ya alcanzado → el siguiente.
      while (this.autoPathIdx < path.length - 1 && reached(path[this.autoPathIdx])) this.autoPathIdx++;
      // Recorta esquinas: salta al punto más lejano (hasta 4 por delante) al que se llega recto.
      for (let k = Math.min(this.autoPathIdx + 4, path.length - 1); k > this.autoPathIdx; k--) {
        if (clear(path[k].x, path[k].y)) { this.autoPathIdx = k; break; }
      }
      const wp = path[this.autoPathIdx];
      // Fin del camino (ya junto al enemigo): el último tramo, directo a él.
      if (this.autoPathIdx === path.length - 1 && reached(wp)) return { x: ex, y: ey };
      return wp;
    }

    // Mejor objetivo: el más cercano, con fuerte preferencia por los que ya
    // te persiguen (vienen hacia ti — matarlos primero evita daño gratis)
    private pickAutoTarget(px: number, py: number): Enemy | null {
      const now = this.time.now;
      let best: Enemy | null = null;
      let bestScore = Infinity;

      for (const e of this.enemies) {
        if (e.isDead) continue;
        const until = this.autoBlacklist.get(e);
        if (until && until > now) continue;
        const ep = e.getPixelPos();
        const ddx = ep.x - px;
        const ddy = ep.y - py;
        let score = ddx * ddx + ddy * ddy;
        if (e.isChasingPlayer()) score *= 0.25;
        if (score < bestScore) { bestScore = score; best = e; }
      }

      // Todos vetados → limpiar la lista y reintentar una vez
      if (!best && this.autoBlacklist.size) {
        this.autoBlacklist.clear();
        return this.pickAutoTarget(px, py);
      }
      return best;
    }

    private pickCloseEnemy(px: number, py: number, radius: number): Enemy | null {
      let best: Enemy | null = null;
      let bestSq = radius * radius;
      for (const e of this.enemies) {
        if (e.isDead) continue;
        const ep = e.getPixelPos();
        const ddx = ep.x - px;
        const ddy = ep.y - py;
        const dSq = ddx * ddx + ddy * ddy;
        if (dSq < bestSq) { bestSq = dSq; best = e; }
      }
      return best;
    }

    private autoVecToCardinal(dx: number, dy: number): Direction {
      return Math.abs(dx) >= Math.abs(dy)
        ? (dx > 0 ? Direction.RIGHT : Direction.LEFT)
        : (dy > 0 ? Direction.DOWN  : Direction.UP);
    }

    private autoVecTo8Dir(dx: number, dy: number): Direction {
      const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
      if (deg < 22.5  || deg >= 337.5) return Direction.RIGHT;
      if (deg < 67.5)                  return Direction.DOWN_RIGHT;
      if (deg < 112.5)                 return Direction.DOWN;
      if (deg < 157.5)                 return Direction.DOWN_LEFT;
      if (deg < 202.5)                 return Direction.LEFT;
      if (deg < 247.5)                 return Direction.UP_LEFT;
      if (deg < 292.5)                 return Direction.UP;
      return Direction.UP_RIGHT;
    }

    private initStatsListener(): void {
      const charStats = this.reg.charStats;
      if (!charStats) return;
      this.statsSub = charStats.damage$.subscribe(breakdown => {
        this.playerDamage = breakdown.total;
      });
      this.magicSub = charStats.magicDamage$.subscribe(breakdown => {
        this.playerMagicDamage = breakdown.total;
      });
    }

    private initEquipLayers(): void {
      this.registerEquipLayerAnims();
      this.initShadowLayer();
      const equipment = this.reg.equipment;
      if (!equipment) return;
      this.syncAllEquipLayers();
      this.equipSub = equipment.changes$.subscribe(() => this.syncAllEquipLayers());

      // Al cambiar el equipo de recolección (p.ej. equipar/quitar una herramienta) se
      // recalcula qué se sostiene (arma o herramienta) según el recurso encarado.
      const gathering = this.reg.gathering;
      if (gathering) {
        this.gatherLayerSub = gathering.changes$.subscribe(() => this.refreshHeldLayer());
      }
    }

    /** Muestra la herramienta "en mano" (`activeHarvest`) ocultando el arma y las demás
     *  herramientas; si no hay ninguna (o no está equipada), muestra el arma. */
    private refreshHeldLayer(): void {
      // Oculta todas las capas de herramientas de recolección
      for (const kind of Object.values(HARVEST_KINDS)) this.applyEquipLayer(kind.toolSlotId, null);

      if (this.activeHarvest) {
        const kind = HARVEST_KINDS[this.activeHarvest];
        const tool = this.equippedTool(kind.toolCategory, kind.toolSlotId);
        if (tool) {
          this.applyEquipLayer('weapon', null);
          this.applyEquipLayer(kind.toolSlotId, tool);
          return;
        }
      }
      this.applyEquipLayer('weapon', this.reg.equipment?.slots.find(s => s.id === 'weapon')?.item ?? null);
    }

    private setActiveHarvest(kind: HarvestKindId | null): void {
      if (kind === this.activeHarvest) return;
      this.activeHarvest = kind;
      // La actividad AFK sigue el MODO recolección, no cada golpe suelto: con la
      // herramienta en mano (kind) estás minando/talando, y se mantiene estable entre
      // golpes; al soltarla (atacar a un enemigo / alejarte tras strike) vuelves a
      // pelear (mapa con enemigos) o a idle. Antes se fijaba por cada strike, así que
      // en un mapa de minado CON enemigos un golpe al aire/slime la volvía a 'killing'
      // y el snapshot guardaba combate aunque siguieras minando.
      if (kind) {
        this.reg.activity?.set(HARVEST_KINDS[kind].skill === 'woodcutting' ? 'chopping' : 'mining');
      } else {
        this.reg.activity?.set((this.currentMapConfig.spawns?.length ?? 0) > 0 ? 'killing' : 'idle');
      }
      this.refreshHeldLayer();
    }

    /** Lee el arma equipada y marca si su ataque básico es a distancia (bastón). */
    private refreshWeaponKind(): void {
      const weapon = this.reg.equipment?.slots.find(s => s.id === 'weapon')?.item;
      this.rangedWeapon = weapon?.weaponKind === 'ranged';
    }

    private initShadowLayer(): void {
      const cfg = EQUIP_LAYER_REGISTRY['Shadow'];
      if (!cfg || !cfg.sheets) return;
      const allLoaded = cfg.sheets.every(s => this.textures.exists(s.key));
      if (!allLoaded) return;
      this.player.addLayer('shadow', cfg.sheets[0].key, cfg.depth, cfg);
    }

    private registerEquipLayerAnims(): void {
      for (const cfg of Object.values(EQUIP_LAYER_REGISTRY)) {
        if (cfg.mode !== 'anim' || !cfg.sheets) continue;
        for (const sheet of cfg.sheets) {
          if (!this.textures.exists(sheet.key)) continue;   // hoja aún no cargada → se registrará tras su carga
          for (const anim of sheet.anims) {
            if (this.anims.exists(anim.key)) continue;
            const frames = this.anims.generateFrameNumbers(sheet.key, { start: anim.startFrame, end: anim.endFrame });
            if (frames.length) this.anims.create({ key: anim.key, frames, frameRate: anim.frameRate, repeat: anim.repeat });
          }
        }
      }
    }

    /** Pone en cola (sin arrancar el loader) las hojas de `cfg` que aún no estén
     *  cargadas. Devuelve true si encoló algo. */
    private queueEquipSheets(cfg: EquipLayerConfig | undefined): boolean {
      if (!cfg) return false;
      let queued = false;
      if (cfg.mode === 'anim') {
        for (const sheet of cfg.sheets ?? []) {
          if (!this.textures.exists(sheet.key)) {
            this.load.spritesheet(sheet.key, sheet.path, { frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight });
            queued = true;
          }
        }
      } else if (cfg.key && !this.textures.exists(cfg.key)) {
        this.load.spritesheet(cfg.key, cfg.path!, { frameWidth: cfg.frameWidth, frameHeight: cfg.frameHeight });
        queued = true;
      }
      return queued;
    }

    /** Configs de capa de TODO lo que el jugador lleva equipado ahora (equipo +
     *  herramientas de recolección). Base para precargar solo lo necesario. */
    private equippedLayerConfigs(): EquipLayerConfig[] {
      const names = new Set<string>();
      for (const slot of this.reg.equipment?.slots ?? []) if (slot.item) names.add(slot.item.name);
      for (const slot of this.reg.gathering?.slots ?? []) if (slot.item) names.add(slot.item.name);
      const out: EquipLayerConfig[] = [];
      for (const name of names) {
        const cfg = EQUIP_LAYER_REGISTRY[name];
        if (cfg) out.push(cfg);
      }
      return out;
    }

    /** Asegura cargadas las texturas de `cfg`. Si faltan (ítem equipado en caliente
     *  que no se precargó), las carga en caliente y programa un repintado único de
     *  todas las capas al completar. Devuelve true si ya estaban listas. */
    private ensureEquipTextures(cfg: EquipLayerConfig): boolean {
      if (!this.queueEquipSheets(cfg)) return true;
      if (!this.equipReapplyQueued) {
        this.equipReapplyQueued = true;
        this.load.once(Phaser.Loader.Events.COMPLETE, () => {
          this.equipReapplyQueued = false;
          this.registerEquipLayerAnims();
          this.syncAllEquipLayers();
        });
        // Arranca el loader en el próximo tick: así varias piezas equipadas en el
        // mismo frame (p.ej. cambio de loadout) se cargan en un único lote y se
        // repintan de una sola vez al completar.
        this.time.delayedCall(0, () => this.load.start());
      }
      return false;
    }

    /** Repinta todas las capas de equipo desde el estado actual (idempotente).
     *  Se usa al iniciar y tras una carga perezosa de texturas. */
    private syncAllEquipLayers(): void {
      for (const slot of this.reg.equipment?.slots ?? []) {
        if (slot.id === 'weapon') continue;   // arma/herramienta → refreshHeldLayer
        this.applyEquipLayer(slot.id, slot.item);
      }
      this.refreshWeaponKind();
      this.refreshHeldLayer();
    }

    private applyEquipLayer(slotId: string, item: InventoryItem | null): void {
      if (!item) { this.player.removeLayer(slotId); return; }
      const cfg = EQUIP_LAYER_REGISTRY[item.name];
      if (!cfg) { this.player.removeLayer(slotId); return; }
      if (!this.ensureEquipTextures(cfg)) return;   // cargando → se repintará al terminar
      if (cfg.mode === 'anim') {
        if (!(cfg.sheets ?? []).every(s => this.textures.exists(s.key))) return;
        this.player.addLayer(slotId, cfg.sheets![0].key, cfg.depth, cfg);
      } else {
        if (!cfg.key || !this.textures.exists(cfg.key)) return;
        this.player.addLayer(slotId, cfg.key, cfg.depth);
      }
    }

    // ── Mascota ──────────────────────────────────────────────────────────────
    // La mascota equipada (slot 'pet' de la pestaña secundaria) aparece en el mapa
    // y sigue al jugador. Se sincroniza con el equipo: equipar/desequipar o cambiar
    // de loadout la crea/destruye/cambia en caliente.

    private initPet(): void {
      const gathering = this.reg.gathering;
      if (!gathering) return;
      this.syncPet();
      this.petSub = gathering.changes$.subscribe(() => this.syncPet());
    }

    private syncPet(): void {
      const petItem = this.reg.gathering?.slots.find(s => s.id === 'pet')?.item ?? null;
      const newId = petItem?.petId ?? null;
      if (newId === this.petId) return;   // sin cambios

      this.pet?.destroy();
      this.pet = null;
      this.petId = newId;

      if (!newId) return;
      const cfg = PET_REGISTRY[newId];
      if (!cfg || !this.textures.exists(cfg.textureKey)) return;

      // Aparece un poco por detrás del jugador para que entre caminando hacia él.
      const pos = this.player.getPosition();
      this.pet = new Pet(this, cfg, pos.x - GameScene.TILE_SIZE, pos.y);
    }

    // Distancia a la que la mascota recoge un drop (generosa: la mascota se ancla
    // en los pies y el drop en su centro, hay desfase). El radio de DETECCIÓN es
    // el stat "rango de recogida" de la mascota, que escala con su nivel.
    private static readonly PET_COLLECT_DIST = 44;

    /**
     * Mueve la mascota: si hay un drop recogible cerca va a por él y lo recoge
     * (va al inventario del personaje); si no, sigue al jugador. Los items solo
     * se buscan si hay hueco en el inventario (lo decide nearestCollectableDrop).
     */
    private updatePet(delta: number, playerPos: Phaser.Math.Vector2): void {
      if (!this.pet) return;
      if (this.pet.isBusy()) return;   // reproduciendo la animación de recogida

      const petItem = this.reg.gathering?.slots.find(s => s.id === 'pet')?.item ?? null;
      const range   = petPickupRange(petItem?.petLevel ?? 1);

      const pp   = this.pet.getPosition();
      const drop = this.gridDrops?.nearestCollectableDrop(pp.x, pp.y, range) ?? null;

      if (drop) {
        // stopDist 0 → la mascota se acerca del todo; recoge en cuanto entra en radio
        this.pet.update(delta, drop.sprite.x, drop.sprite.y, 0);
        const np = this.pet.getPosition();
        if (Phaser.Math.Distance.Between(np.x, np.y, drop.sprite.x, drop.sprite.y) <= GameScene.PET_COLLECT_DIST) {
          drop.collect();
          this.pet.playPickup();   // jump → (500ms) → emerge → sigue
        }
      } else {
        this.pet.update(delta, playerPos.x, playerPos.y);
      }
    }

    initMap() {
      const cfg = this.currentMapConfig;
      this.currentMap = this.make.tilemap({ key: cfg.tilemapKey });
      const allTilesetNames = [cfg.tilesetName];
      this.addExtrudedTileset(cfg.tilesetName, cfg.tilesetKey);
      for (const ts of cfg.extraTilesets ?? []) {
        this.addExtrudedTileset(ts.name, ts.key);
        allTilesetNames.push(ts.name);
      }
      let depth = 0;
      for (let i = 0; i < this.currentMap.layers.length; i++) {
        const layer = this.currentMap.createLayer(i, allTilesetNames, 0, 0);
        if (!layer) continue; // object layers devuelven null
        layer.setDepth(depth++);
        layer.scale = 3;
      }
      this.mapObjects = createMapObjects(this, this.currentMap, 3);
      this.fruitBushes = new FruitBushes(this, this.currentMapConfig.id, this.mapObjects);
      // Edificios del mapa: pie mordido por la hierba del suelo + sombra de contacto.
      for (const o of this.mapObjects) {
        if (/building_|witch_house/i.test(o.texture.key)) addGroundBlend(this, this.currentMap, o, 3);
      }
      this.mapZones = readMapZones(this.currentMap);
      // Zona «inicio»: el jugador aparece ahí (y menas/árboles respetan su entorno).
      const start = this.mapZones.tiles.inicio?.[0];
      if (start) this.currentMapConfig = { ...this.currentMapConfig, spawnPos: { x: start.x, y: start.y } };
      this.initWaterAnimation();
    }

    /** Añade un tileset al mapa usando una copia «extruida» de su imagen: cada casilla con 1px
     *  de borde duplicado alrededor (margin 1, spacing 2). Con el zoom fraccionario de la cámara,
     *  al moverse la GPU muestreaba el píxel de la casilla vecina del PNG y salían rayas entre
     *  casillas, como una rejilla. La copia se hace una vez por textura y dura toda la sesión. */
    private addExtrudedTileset(name: string, key: string): void {
      const map = this.currentMap;
      const idx = map.getTilesetIndex(name);
      const ts = idx !== null && idx !== undefined ? map.tilesets[idx] : undefined;
      // Si el tileset ya trae margen/espaciado (mapas de Tiled), se deja tal cual.
      if (!ts || ts.tileMargin || ts.tileSpacing || !this.textures.exists(key)) { map.addTilesetImage(name, key); return; }
      const tw = ts.tileWidth, th = ts.tileHeight;
      const extKey = `${key}__ext`;
      if (!this.textures.exists(extKey)) {
        const src = this.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
        const cols = Math.floor(src.width / tw), rows = Math.floor(src.height / th);
        const canvas = this.textures.createCanvas(extKey, cols * (tw + 2), rows * (th + 2));
        if (!canvas) { map.addTilesetImage(name, key); return; }
        const ctx = canvas.getContext();
        ctx.imageSmoothingEnabled = false;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const sx = c * tw, sy = r * th, dx = c * (tw + 2) + 1, dy = r * (th + 2) + 1;
          ctx.drawImage(src, sx, sy, tw, th, dx, dy, tw, th);                       // casilla
          ctx.drawImage(src, sx, sy, tw, 1, dx, dy - 1, tw, 1);                     // borde arriba
          ctx.drawImage(src, sx, sy + th - 1, tw, 1, dx, dy + th, tw, 1);           // abajo
          ctx.drawImage(src, sx, sy, 1, th, dx - 1, dy, 1, th);                     // izquierda
          ctx.drawImage(src, sx + tw - 1, sy, 1, th, dx + tw, dy, 1, th);           // derecha
          ctx.drawImage(src, sx, sy, 1, 1, dx - 1, dy - 1, 1, 1);                   // esquinas
          ctx.drawImage(src, sx + tw - 1, sy, 1, 1, dx + tw, dy - 1, 1, 1);
          ctx.drawImage(src, sx, sy + th - 1, 1, 1, dx - 1, dy + th, 1, 1);
          ctx.drawImage(src, sx + tw - 1, sy + th - 1, 1, 1, dx + tw, dy + th, 1, 1);
        }
        canvas.refresh();
        canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
      }
      map.addTilesetImage(name, extKey, tw, th, 1, 2);
    }

    /** Casilla al azar de una zona pintada (null si el mapa no tiene esa zona). */
    private randomZoneTile(kind: MapZoneKind): { x: number; y: number } | null {
      const tiles = this.mapZones.tiles[kind];
      if (!tiles?.length) return null;
      return tiles[Phaser.Math.Between(0, tiles.length - 1)];
    }

    /** Mancha de zona que contiene una casilla (para limitar por dónde pasea un enemigo). */
    private zoneRegionAt(kind: MapZoneKind, x: number, y: number): ZoneRegion | null {
      return this.mapZones.regions[kind]?.find(r => r.tiles.some(t => t.x === x && t.y === y)) ?? null;
    }

    /** Anima el agua reproduciendo los flipbooks de Tiled del pack (Phaser no lo hace solo).
     *  Recorre las casillas de las capas, detecta tiles animados (por tileset+id local vía
     *  water-anims.json) y cada 150ms les cambia el índice al siguiente fotograma → la espuma
     *  de las orillas se mueve. El timer se limpia solo al reiniciar la escena. */
    private initWaterAnimation(): void {
      const anims: Record<string, Record<string, number[]>> =
        { ...(this.cache.json.get('water-anims') as Record<string, Record<string, number[]>> ?? {}) };
      const map = this.currentMap;
      // Además, las animaciones que trae el propio .tmj (formato Tiled: tileset.tiles[].animation),
      // como las orillas del desierto exportadas desde dradis. Phaser las deja en tileData.
      for (const ts of map.tilesets) {
        const data = (ts as any).tileData as Record<string, { animation?: { tileid: number }[] }> | undefined;
        if (!data || anims[ts.name]) continue;
        const table: Record<string, number[]> = {};
        for (const [id, d] of Object.entries(data)) if (d.animation?.length) table[id] = d.animation.map(f => f.tileid);
        if (Object.keys(table).length) anims[ts.name] = table;
      }

      // La tabla se extrajo del pack GRANDE. Si el mapa usa la versión pequeña del
      // tileset (home01: Water_coasts de 612 tiles), los mismos números de tile son
      // OTRO dibujo y los fotogramas caen fuera del tileset → putTileAt con un gid
      // sin entrada en map.tiles revienta Phaser ("reading '2'"). Solo vale el
      // tileset cuyo tamaño alcanza el mayor fotograma de su tabla.
      const setOk = new Map<string, boolean>();
      for (const ts of map.tilesets) {
        const table = anims[ts.name];
        if (!table) { setOk.set(ts.name, false); continue; }
        let maxFrame = 0;
        for (const key of Object.keys(table)) for (const f of table[key]) if (f > maxFrame) maxFrame = f;
        setOk.set(ts.name, ts.total > maxFrame);
      }

      // celdas animadas: capa + posición + fotogramas ya en gid absoluto
      const cells: Array<{ layer: any; x: number; y: number; frames: number[] }> = [];
      for (const ld of map.layers) {
        const layer = ld.tilemapLayer;
        if (!layer) continue;
        for (let y = 0; y < map.height; y++) {
          for (let x = 0; x < map.width; x++) {
            const tile = ld.data[y]?.[x];
            if (!tile || tile.index < 0) continue;
            // tileset dueño de este gid = el de mayor firstgid <= index
            let name = null, firstgid = 0;
            for (const ts of map.tilesets)
              if (tile.index >= ts.firstgid && ts.firstgid >= firstgid) { name = ts.name; firstgid = ts.firstgid; }
            if (!name || !setOk.get(name)) continue;
            const table = anims[name];
            const frames = table && table[String(tile.index - firstgid)];
            if (!frames || !frames.length) continue;
            cells.push({ layer, x, y, frames: frames.map(f => firstgid + f) });
          }
        }
      }
      if (!cells.length) return;

      let frame = 0;
      this.time.addEvent({
        delay: 150, loop: true,
        callback: () => {
          frame++;
          for (const c of cells) c.layer.putTileAt(c.frames[frame % c.frames.length], c.x, c.y, false);
        },
      });
    }

    // ── Overlay de rejilla de tiles (debug de posiciones) ───────────────────────
    private initDebugGrid(): void {
      this.gridLayer = null;   // la escena se reutiliza; el container anterior ya murió en el shutdown
      const gs = this.reg.gameSettings;
      if (!gs) return;
      this.setGridVisible(gs.showGrid);
      this.gridSub = gs.showGrid$.subscribe((v: boolean) => this.setGridVisible(v));
      this.coordOverlay = null;
      this.coordSub = gs.showCoords$.subscribe((v: boolean) => {
        if (v && !this.coordOverlay) {
          this.coordOverlay = new CoordOverlay(this, GameScene.TILE_SIZE, this.currentMap.width, this.currentMap.height);
        } else if (!v && this.coordOverlay) {
          this.coordOverlay.destroy();
          this.coordOverlay = null;
        }
      });
    }

    private setGridVisible(on: boolean): void {
      if (on) { if (!this.gridLayer) this.buildDebugGrid(); }
      else    { this.gridLayer?.destroy(true); this.gridLayer = null; }
    }

    /** Dibuja líneas por tile (48px) + coordenadas cada 5 tiles. Por encima de todo. */
    private buildDebugGrid(): void {
      const TS = GameScene.TILE_SIZE;
      const W = this.currentMap.width, H = this.currentMap.height;
      const c = this.add.container(0, 0).setDepth(1000);

      const g = this.add.graphics();
      g.lineStyle(2, 0xffffff, 0.3);                       // líneas finas por tile
      for (let x = 0; x <= W; x++) g.lineBetween(x * TS, 0, x * TS, H * TS);
      for (let y = 0; y <= H; y++) g.lineBetween(0, y * TS, W * TS, y * TS);
      g.lineStyle(3, 0xffd700, 0.55);                      // líneas marcadas cada 5 tiles
      for (let x = 0; x <= W; x += 5) g.lineBetween(x * TS, 0, x * TS, H * TS);
      for (let y = 0; y <= H; y += 5) g.lineBetween(0, y * TS, W * TS, y * TS);
      c.add(g);

      for (let x = 0; x < W; x += 5) {
        for (let y = 0; y < H; y += 5) {
          c.add(this.add.text(x * TS + 3, y * TS + 2, `${x},${y}`,
            { fontSize: '18px', color: '#ffd700', fontStyle: 'bold' }));
        }
      }
      this.gridLayer = c;
    }

    initPlayer() {
      const playerSprite = this.physics.add.sprite(0, 0, "player");
      playerSprite.setDepth(2);
      playerSprite.scale = 2.5;
      // Límites de cámara (toggle en ajustes 'cameraBounds', por defecto ON): la cámara
      // se detiene en el borde del mapa y no muestra el vacío. Reactivo: cambiarlo en
      // ajustes lo aplica al instante.
      const gs = this.reg.gameSettings;
      this.applyCameraBounds(gs ? gs.cameraBounds : true);
      this.cameraSub = gs?.cameraBounds$.subscribe((v: boolean) => this.applyCameraBounds(v)) ?? null;
      // Seguimiento con lerp (0.2) en vez de clavado: la cámara "persigue" al jugador
      // con un pelín de retardo → sensación de peso/fluidez al moverse. roundPixels=true
      // mantiene el pixel-art nítido (sin shimmer). Subir hacia 1 = más rígido.
      this.cameras.main.startFollow(playerSprite, true, 0.2, 0.2);
      // Baja un poco al jugador en pantalla. Offset en unidades de mundo (~0.4 px-pantalla
      // por unidad): +75 ≈ 30px hacia abajo. Positivo = más abajo. Ajustar si hace falta.
      this.cameras.main.setFollowOffset(0, 75);
      this.cameras.main.roundPixels = true;
      // Recién cargado el personaje (login): vuelve a la casilla donde estaba. En el resto
      // de entradas (morir, portal, mapa del mundo) se entra por la entrada oficial.
      // tilePos va una fila por encima de los pies. Si está ocupada (árbol, edificio,
      // portal, enemigo…), ensurePlayerOnFreeTile lo pasa al lado.
      const last = this.reg.world.takeResumePos(this.currentMapConfig.id);
      // Portal con casilla de llegada (boca de una cueva): manda sobre la entrada oficial.
      const arrive = this.reg.world.takeArrival(this.currentMapConfig.id);
      const spawn = arrive && arrive.x >= 0 && arrive.y >= 0 && arrive.x < this.currentMap.width && arrive.y < this.currentMap.height
        ? arrive
        : last && last.x >= 0 && last.y >= 1 && last.x < this.currentMap.width && last.y < this.currentMap.height
        ? { x: last.x, y: last.y - 1 }
        : (this.currentMapConfig.spawnPos ?? { x: 6, y: 6 });
      const sprites = {
        mainScene: this,
        sprite: playerSprite,
        tilePos: new Phaser.Math.Vector2(spawn.x, spawn.y)
      };
      this.reg.playerBridge.setInitialSprites(sprites);
      this.player = this.reg.playerBridge.getPlayer();
      // Transformación aún activa (p.ej. cambiar de mapa siendo Super Saiyan): vuelve la capa
      // por lo que le queda al buffo.
      for (const cfg of Object.values(SKILL_REGISTRY)) {
        if (!cfg.transformLayer) continue;
        const left = this.reg.buff?.remaining(cfg.abilityId) ?? 0;
        if (left > 0) this.applyTransform(cfg, left);
      }
    }

    /** Pinta la capa de transformación de la habilidad encima del cuerpo durante `ms` y la
     *  quita al acabar (con un destello). Si ya estaba, renueva el temporizador. */
    private transformTimers = new Map<string, Phaser.Time.TimerEvent>();
    private applyTransform(cfg: SkillConfig, ms: number): void {
      const key = cfg.transformLayer;
      if (!key || !this.textures.exists(key) || !this.player) return;
      const slot = `transform:${cfg.abilityId}`;
      this.player.addLayer(slot, key, 5, { frameWidth: 64, frameHeight: 64, depth: 5, fullSheet: true });
      this.player.syncLayers();
      this.transformTimers.get(slot)?.remove(false);
      // Aura animada alrededor del personaje (detrás del cuerpo, en modo aditivo: brilla).
      const a = cfg.aura;
      if (a && this.textures.exists(a.key) && !this.auras.has(slot)) {
        const animKey = `${a.key}_anim`;
        if (!this.anims.exists(animKey)) {
          this.anims.create({ key: animKey, frames: this.anims.generateFrameNumbers(a.key, { start: 0, end: a.frames - 1 }), frameRate: a.frameRate, repeat: -1 });
        }
        const base = this.add.sprite(0, 0, a.key, 0).setOrigin(0.5, 1).setScale(a.scale)
          .setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
        base.play(animKey);
        this.tweens.add({ targets: base, alpha: 0.9, duration: 250 });
        const entry: AuraFx = { sprites: [base], bolts: [], nextBolt: 0 };
        if (a.intense) {
          // Segunda capa, algo más grande y desfasada, teñida de amarillo intenso: late.
          const glow = this.add.sprite(0, 0, a.key, 2).setOrigin(0.5, 1).setScale(a.scale * 1.1)
            .setBlendMode(Phaser.BlendModes.ADD).setTint(0xffee33).setAlpha(0);
          glow.play({ key: animKey, startFrame: 2 });
          this.tweens.add({ targets: glow, alpha: { from: 0.45, to: 0.85 }, duration: 180, yoyo: true, repeat: -1 });
          entry.sprites.push(glow);
        }
        if (a.sparks) entry.sparks = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
        this.auras.set(slot, entry);
        this.updateAuras();
      }
      this.transformTimers.set(slot, this.time.delayedCall(ms, () => {
        this.transformTimers.delete(slot);
        this.player?.removeLayer(slot);
        const aura = this.auras.get(slot);
        this.auras.delete(slot);
        if (aura) {
          aura.sparks?.destroy();
          for (const sp of aura.sprites) {
            this.tweens.killTweensOf(sp);
            this.tweens.add({ targets: sp, alpha: 0, duration: 300, onComplete: () => sp.destroy() });
          }
        }
      }));
    }

    /** Auras de transformación activas (por capa) y su seguimiento al jugador.
     *  `sprites`: el aura (y su capa intensa); `sparks`: rayitos eléctricos. */
    private auras = new Map<string, AuraFx>();
    private updateAuras(): void {
      if (!this.auras.size || !this.player) return;
      const s = this.player.getSprite();
      const now = this.time.now;
      this.auras.forEach(a => {
        // Desde los pies (origen del jugador), un poco por debajo para que las llamas
        // salgan del suelo; detrás del cuerpo.
        for (const sp of a.sprites) sp.setPosition(s.x, s.y + 14).setDepth(s.y - 0.5);
        if (!a.sparks) return;
        // Rayitos: cada ~70 ms nace 1-2 en el contorno del aura (zigzag de 4-6 tramos) y
        // viven ~110 ms. Se pintan DELANTE del cuerpo, blanco-azulado con halo.
        if (now >= a.nextBolt) {
          a.nextBolt = now + Phaser.Math.Between(35, 65);
          for (let k = Phaser.Math.Between(1, 3); k > 0; k--) {
            const ang = Phaser.Math.FloatBetween(-Math.PI, 0);   // mitad de arriba
            const rx = Phaser.Math.FloatBetween(34, 58), ry = Phaser.Math.FloatBetween(60, 118);
            let x = Math.cos(ang) * rx, y = -70 + Math.sin(ang) * ry * 0.7;
            const pts = [x, y];
            const steps = Phaser.Math.Between(4, 6);
            const dirA = Phaser.Math.FloatBetween(0, Math.PI * 2);
            for (let i = 0; i < steps; i++) {
              x += Math.cos(dirA) * 9 + Phaser.Math.FloatBetween(-9, 9);
              y += Math.sin(dirA) * 9 + Phaser.Math.FloatBetween(-9, 9);
              pts.push(x, y);
            }
            a.bolts.push({ pts, until: now + Phaser.Math.Between(110, 180) });
          }
        }
        a.bolts = a.bolts.filter(b => b.until > now);
        const g = a.sparks.setPosition(s.x, s.y).setDepth(s.y + 3);
        g.clear();
        for (const b of a.bolts) {
          for (const [w, col, al] of [[8, 0x3fa0ff, 0.55], [3, 0xf4fbff, 1]] as const) {
            g.lineStyle(w, col, al).beginPath().moveTo(b.pts[0], b.pts[1]);
            for (let i = 2; i < b.pts.length; i += 2) g.lineTo(b.pts[i], b.pts[i + 1]);
            g.strokePath();
          }
        }
      });
    }

    /** Aplica (o quita) los límites de cámara según el ajuste. ON = la cámara se para
     *  en el borde del mapa (tiles × TILE_SIZE, con el ×3 de escala incluido) y no se
     *  ve el vacío; OFF = seguimiento libre (puede asomar fuera del mapa). */
    private applyCameraBounds(on: boolean): void {
      if (!this.currentMap) return;
      if (!on) { this.cameras.main.removeBounds(); return; }
      const W = this.currentMap.width  * GameScene.TILE_SIZE;
      const H = this.currentMap.height * GameScene.TILE_SIZE;
      // Extiende los límites en vertical el alto del HUD (top-bar arriba, footer abajo):
      // así, al pegarse la cámara al borde del mapa, sus filas de arriba/abajo quedan al
      // ras del HUD (opaco) y se ven enteras, en vez de esconderse detrás. El área extra
      // fuera del mapa es negra, oculta bajo el HUD.
      const { top, bottom } = this.hudInsetsWorld();
      this.cameras.main.setBounds(0, -top, W, H + top + bottom);
    }

    // Margen que se deja arriba/abajo para que la cámara no pegue el borde del mapa al
    // HUD, en px CSS. Arriba se da ~el doble del alto del top-bar (72px) para holgura;
    // abajo, el alto del footer (≈54px).
    private static readonly HUD_TOP_CSS = 144;
    private static readonly HUD_BOTTOM_CSS = 54;

    /** Alto (en unidades de mundo) que el HUD superior/inferior solapa sobre el mapa,
     *  convertido con worldPerCss = 1/zoom-de-diseño (= 2.5). Valores fijos de diseño
     *  (no se mide el DOM: el host del footer se infla al abrir un panel). */
    private hudInsetsWorld(): { top: number; bottom: number } {
      const worldPerCss = 1 / GameScene.CAMERA_DESIGN_ZOOM;
      return {
        top:    GameScene.HUD_TOP_CSS    * worldPerCss,
        bottom: GameScene.HUD_BOTTOM_CSS * worldPerCss,
      };
    }

    // El HUD lee esto cada frame: `enemies` es la referencia viva al array
    // (spawnEnemy hace push y el callback de muerte splice sobre el mismo array)
    private buildMinimapData(): MinimapData {
      const ts = GameScene.TILE_SIZE;
      return {
        enemies: this.enemies,
        getPlayerPos: () => this.player.getPosition(),
        mapWidthPx:  this.currentMap.width  * ts,
        mapHeightPx: this.currentMap.height * ts,
        portals: this.currentMapConfig.portals.map(p => ({
          x: p.tilePos.x * ts + ts / 2,
          y: p.tilePos.y * ts + ts / 2,
        })),
        townChest: (this.currentMapConfig.id === 'hogar' && this.townChestAvailable)
          ? { x: 34 * ts + ts / 2, y: 30 * ts + ts / 2 }
          : undefined,
        getBuildings: () => this.getMinimapBuildings(),
        getNodes: () => this.getMinimapNodes(),
        terrain: this.buildMinimapTerrain(),
      };
    }

    /** Muestrea el color medio del suelo de cada tile para pintar el minimapa
     *  (hierba verde, agua azul…). Recorre todas las capas de abajo arriba: la
     *  última tile no vacía de cada celda gana (la superficie visible). */
    private buildMinimapTerrain(): MinimapTerrain | undefined {
      const map = this.currentMap;
      const W = map?.width  ?? 0;
      const H = map?.height ?? 0;
      if (!W || !H) return undefined;

      const data = new Uint32Array(W * H);   // 0 = vacío
      let any = false;
      for (const ld of map.layers) {
        const layer: Phaser.Tilemaps.TilemapLayer | null = ld.tilemapLayer;
        if (!layer) continue;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const tile = layer.getTileAt(x, y);
            if (!tile || tile.index < 0) continue;
            const packed = this.avgTileColor(tile.index);
            if (packed < 0) continue;
            const cov = Math.floor(packed / 0x1000000) / 255;   // cobertura del tile (0..1)
            const rgb = packed % 0x1000000;
            const i   = y * W + x;
            const prev = data[i];
            if (cov >= 0.9 || prev === 0) {
              // Tile lleno (suelo/agua) → pisa lo de abajo, como siempre
              data[i] = 0xff000000 | rgb;
            } else {
              // Tile parcial de la capa superior (orillas del agua…): se FUNDE
              // sobre el color del suelo con el alfa reforzado ×2.5, en vez de
              // pisarlo con un color diluido — la costa queda suave en el minimapa.
              // (La decoración de matas/flores ni llega aquí: MM_DECOR_TILESETS.)
              const a  = Math.min(1, cov * 2.5);
              const r  = Math.round(((rgb >>> 16) & 0xff) * a + ((prev >>> 16) & 0xff) * (1 - a));
              const g  = Math.round(((rgb >>> 8)  & 0xff) * a + ((prev >>> 8)  & 0xff) * (1 - a));
              const b  = Math.round((rgb & 0xff)          * a + (prev & 0xff)          * (1 - a));
              data[i] = 0xff000000 | (r << 16) | (g << 8) | b;
            }
            any = true;
          }
        }
      }
      if (!any) return undefined;
      // Casillas que bloquean el paso (árboles, muros, acantilados): el minimapa
      // (estilo pergamino) dibuja arbolitos de tinta en ellas.
      const blocked = new Uint8Array(W * H);
      for (const key of this.collisionTiles) {
        const comma = key.indexOf(',');
        const x = +key.slice(0, comma), y = +key.slice(comma + 1);
        if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1;
      }
      return { cols: W, rows: H, data, blocked };
    }

    /** Color medio de un tile empaquetado como `cobertura·0x1000000 + 0xRRGGBB`,
     *  o -1 si es (casi) transparente. El color es la media SOLO de los píxeles
     *  visibles (ponderada por alfa) — así una flor pequeña conserva su color real
     *  en vez de diluirse hacia negro — y la cobertura (0-255) dice cuánto tile
     *  ocupan. Cachea por `tilesetName:index`. Muestrea la región a 4×4 px. */
    private avgTileColor(index: number): number {
      const tileset = this.tilesetForIndex(index);
      if (!tileset) return -1;
      // Tilesets de pura decoración (matas/flores esparcidas por el mapgen): NO se
      // pintan en el minimapa — solo meten ruido de puntitos sobre el césped.
      if (GameScene.MM_DECOR_TILESETS.has(tileset.name)) return -1;
      const key = `${tileset.name}:${index}`;
      const cached = GameScene.mmTileColors.get(key);
      if (cached !== undefined) return cached;

      const coord = tileset.getTileTextureCoordinates(index) as { x: number; y: number } | null;
      const src = tileset.image?.getSourceImage() as CanvasImageSource | undefined;
      if (!coord || !src) { GameScene.mmTileColors.set(key, -1); return -1; }

      const tw = tileset.tileWidth, th = tileset.tileHeight;
      if (!this.mmSampleCanvas) this.mmSampleCanvas = document.createElement('canvas');
      const c = this.mmSampleCanvas;
      const S = 4;
      c.width = S; c.height = S;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) { GameScene.mmTileColors.set(key, -1); return -1; }
      ctx.clearRect(0, 0, S, S);
      ctx.drawImage(src, coord.x, coord.y, tw, th, 0, 0, S, S);
      const d = ctx.getImageData(0, 0, S, S).data;
      let sa = 0, sr = 0, sg = 0, sb = 0;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        sa += a;
        sr += d[i] * a; sg += d[i + 1] * a; sb += d[i + 2] * a;
      }
      const cov = Math.min(255, Math.round(sa / (S * S)));   // alfa medio 0-255
      if (cov < 8) { GameScene.mmTileColors.set(key, -1); return -1; }   // ~vacío
      const r = Math.round(sr / sa), g = Math.round(sg / sa), b = Math.round(sb / sa);
      const packed = cov * 0x1000000 + ((r << 16) | (g << 8) | b);
      GameScene.mmTileColors.set(key, packed);
      return packed;
    }

    /** Tileset que contiene un índice global de tile (maneja múltiples tilesets). */
    private tilesetForIndex(index: number): Phaser.Tilemaps.Tileset | null {
      for (const ts of this.currentMap.tilesets) {
        if (ts.containsTileIndex(index)) return ts;
      }
      return null;
    }

    /** Construcciones colocadas (cofre/tienda) en px de mundo, para el minimapa. */
    private getMinimapBuildings(): { x: number; y: number; kind: string }[] {
      return this.placedBuildings.map(pb => ({
        x: pb.sprite.x,
        y: pb.sprite.y,
        kind: pb.building.type === 'shop' ? 'shop' : 'chest',
      }));
    }

    /** Recursos recolectables (rocas/árboles) en px de mundo, para el minimapa.
     *  Usa el centro de la huella en el suelo (no el sprite, que en árboles sube mucho). */
    private getMinimapNodes(): { x: number; y: number; kind: string; frame?: number }[] {
      const TS = GameScene.TILE_SIZE;
      return this.nodes.filter(n => !n.mapTree).map(n => {
        const kind = HARVEST_KINDS[n.kind];
        return {
          x: n.sprite.x,
          y: n.sprite.y - kind.offsetY - (kind.footprintH / 2) * TS,
          kind: n.kind,
          frame: this.harvestTierOf(n.kind, n.tier)?.mmFrame,   // icono por tier (roca/gema); árbol → undefined
        };
      });
    }

    /** ¿Sigue vivo este grupo? Los de misión se apagan al cobrarla (o si la misión no es
     *  de la cadena de este personaje: missionSatisfied la da por hecha). */
    private spawnGroupActive(tracker: SpawnTracker): boolean {
      if (!tracker.untilQuest) return true;
      const quests = this.reg.quests;
      if (!quests || quests.missionSatisfied(tracker.untilQuest)) return false;
      const untilLevel = (tracker.config as QuestSpawnConfig).untilLevel;
      if (untilLevel && (this.reg.playerState?.snapshot().lvl ?? 1) >= untilLevel) return false;
      if (tracker.fromQuestGiven && !quests.missionGiven(tracker.fromQuestGiven)) return false;
      return !tracker.fromQuest || quests.missionSatisfied(tracker.fromQuest);
    }

    /** Rellena los grupos activos hasta su máximo (bucle cada 3 s; también al dar una
     *  misión, para que sus enemigos salgan en el acto). */
    private refillSpawnGroups(): void {
      for (const tracker of this.spawnTrackers) {
        // count + pending: solo rellena plazas NUEVAS (p.ej. al subir el maxCount),
        // no las que están esperando su respawn de muerte (esas ya tienen su timer).
        if (!this.spawnGroupActive(tracker)) continue;   // grupo de misión ya cobrada
        const enter = (tracker.config as QuestSpawnConfig).enterFromRight;
        let i = 0;
        while (tracker.count + (tracker.pending ?? 0) + (tracker.queued ?? 0) < this.effectiveMaxCount(tracker.config)) {
          if (!enter) { this.spawnEnemy(tracker.config, tracker); continue; }
          // Los que entran andando, de uno en uno (escalonados), no en fila india pegados.
          tracker.queued = (tracker.queued ?? 0) + 1;
          this.time.delayedCall(i++ * 700, () => {
            tracker.queued = Math.max(0, (tracker.queued ?? 0) - 1);
            this.spawnEnemy(tracker.config, tracker);
          });
        }
      }
    }

    /** Casilla justo FUERA del borde derecho de la vista, a la altura de la zona del grupo
     *  y libre; si no hay ninguna, la normal de la zona. */
    private pickRightEdgeSpawnTile(cfg: SpawnConfig): { x: number; y: number } {
      const TS = GameScene.TILE_SIZE;
      // Desde el jugador (la cámara le sigue centrada): al entrar al mapa la vista aún
      // puede no estar colocada.
      const cam = this.cameras.main;
      const halfW = cam.width / (2 * (cam.zoom || 1));
      const maxX = (this.currentMap?.width ?? 0) - 2;
      const x = Math.min(maxX, Math.floor((this.player.getPosition().x + halfW) / TS) + 1);
      const z = cfg.zone;
      for (let i = 0; i < 12; i++) {
        const y = Phaser.Math.Between(z.tileY, z.tileY + z.height - 1);
        if (!this.collisionTiles.has(`${x},${y}`)) return { x, y };
      }
      return this.pickSpawnTile(cfg);
    }

    initSpawns() {
      const groups: { cfg: SpawnConfig; untilQuest?: string }[] = [
        ...this.currentMapConfig.spawns.map(cfg => ({ cfg })),
        ...(this.currentMapConfig.questSpawns ?? []).map(cfg => ({ cfg, untilQuest: cfg.untilQuest, fromQuest: cfg.fromQuest })),
      ];
      for (const { cfg, untilQuest, fromQuest } of groups as { cfg: SpawnConfig; untilQuest?: string; fromQuest?: string }[]) {
        const tracker: SpawnTracker = { config: cfg, count: 0, untilQuest, fromQuest,
          fromQuestGiven: (cfg as QuestSpawnConfig).fromQuestGiven };
        // Los de misión se registran aunque aún no toquen: el bucle de relleno los
        // enciende en cuanto se cobra su `fromQuest`, sin recargar el mapa.
        this.spawnTrackers.push(tracker);

        // Spawna los enemigos escalonados (uno cada 2s, o cada respawn si es más rápido)
        // para que no aparezcan todos a la vez sin tardar una eternidad en mapas densos.
        // Los de misión salen casi de golpe: son lo primero que ve un jugador nuevo.
        const stagger = untilQuest ? 400 : Math.min(2000, this.effectiveRespawnMs());
        for (let i = 0; i < cfg.maxCount; i++) {
          this.time.delayedCall(i * stagger, () => this.spawnEnemy(cfg, tracker));
        }
      }
    }

    /** Animales de caza: liebre, ciervo, zorro, jabalí y urogallo. Raros y pocos a la vez
     *  (1; 2 si el mapa tiene zona «animales» pintada en dradis, y entonces salen dentro de ella).
     *  Enemigos pasivos (vagan, no atacan), golpeables. Respawn lento propio. */
    private static readonly HUNT_ANIMAL_POOL = [...ANIMAL_TYPES];
    private static readonly ANIMAL_RESPAWN_MIN_MS = 45_000;   // 45 s
    private static readonly ANIMAL_RESPAWN_MAX_MS = 120_000;  // 2 min
    private animalsAlive = 0;

    private get animalZoneTiles() { return this.mapZones.tiles.animales ?? []; }
    private get maxAnimals() { return this.animalZoneTiles.length ? 2 : 1; }

    private initAnimalSpawns(): void {
      this.animalsAlive = 0;
      // Asgard: solo si tiene zona «animales» pintada.
      if (this.currentMapConfig.id === 'hogar' && !this.animalZoneTiles.length) return;
      // 1-1: solo conejos, y únicamente si la mejora de mapa "Desbloquear conejos"
      // está completada (mecánica de la primera caza).
      if (this.currentMapConfig.id === '1-1' && !this.reg.mapUpgrades?.rabbitUnlocked('1-1')) return;
      // El primer animal aparece tras un retardo aleatorio (no nada más entrar).
      this.scheduleHuntAnimal();
    }

    /** Programa el próximo animal tras un retardo largo aleatorio (rareza). */
    private scheduleHuntAnimal(): void {
      const delay = Phaser.Math.Between(GameScene.ANIMAL_RESPAWN_MIN_MS, GameScene.ANIMAL_RESPAWN_MAX_MS);
      this.time.delayedCall(delay, () => this.spawnHuntAnimal());
    }

    /** Spawnea UN animal de caza (si no se ha llegado al máximo). Al morir, reprograma
     *  el siguiente con otro retardo largo. */
    private spawnHuntAnimal(): void {
      if (this.animalsAlive >= this.maxAnimals) return;
      const pool = this.currentMapConfig.id === '1-1' ? ['hare'] : GameScene.HUNT_ANIMAL_POOL;
      const type = pool[Phaser.Math.Between(0, pool.length - 1)];
      const enemyCfg = ENEMY_REGISTRY[type];
      if (!enemyCfg) return;

      const W = this.currentMap.width, H = this.currentMap.height;
      const ZW = 12, ZH = 12;
      const zx = Phaser.Math.Between(3, Math.max(3, W - ZW - 3));
      const zy = Phaser.Math.Between(3, Math.max(3, H - ZH - 3));
      const cfg: SpawnConfig = {
        enemyType: type,
        zone: { tileX: zx, tileY: zy, width: ZW, height: ZH },
        maxCount: 1, behavior: 'passive', visionRadius: 0,
      };
      // Zona «animales» pintada: sale dentro y pasea por su mancha.
      let tileX: number, tileY: number;
      if (this.animalZoneTiles.length) {
        ({ x: tileX, y: tileY } = this.pickZoneTileFor('animales'));
        const region = this.zoneRegionAt('animales', tileX, tileY);
        if (region) cfg.zone = region.box;
      } else {
        ({ x: tileX, y: tileY } = this.pickSpawnTile(cfg));
      }

      const sprite = this.add.sprite(0, 0, `${type}_idle`);
      sprite.setDepth(2);
      const enemy = new Enemy(
        this, sprite,
        new Phaser.Math.Vector2(tileX, tileY),
        this.currentMap, enemyCfg, 'passive', 0,
        () => {
          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
          this.animalsAlive = Math.max(0, this.animalsAlive - 1);
          this.scheduleHuntAnimal();   // el siguiente, otra vez raro
        },
        this.collisionTiles,
      );
      enemy.setWanderZone(cfg.zone.tileX, cfg.zone.tileY, cfg.zone.width, cfg.zone.height, this.animalZoneTiles.length ? 0 : 3);
      this.enemies.push(enemy);
      this.animalsAlive++;
      // Con zona caben 2: el segundo llega con su propio retardo.
      if (this.animalsAlive < this.maxAnimals) this.scheduleHuntAnimal();
    }

    /** Elige un tile de spawn dentro de la zona evitando el entorno del jugador
     *  (para que no aparezcan enemigos encima) y los tiles ocupados (nodos/edificios).
     *  Si la zona es pequeña/saturada y no encuentra hueco, usa el último intento. */
    private pickSpawnTile(cfg: SpawnConfig): { x: number; y: number } {
      const z = cfg.zone;
      const TS = GameScene.TILE_SIZE;
      const MIN_DIST = 4;   // tiles mínimos de separación con el jugador
      const ppos = this.player.getPosition();
      const ptx = Math.floor(ppos.x / TS);
      const pty = Math.floor(ppos.y / TS);
      let last = { x: z.tileX, y: z.tileY };
      for (let i = 0; i < 12; i++) {
        const x = Phaser.Math.Between(z.tileX, z.tileX + z.width  - 1);
        const y = Phaser.Math.Between(z.tileY, z.tileY + z.height - 1);
        last = { x, y };
        const dx = x - ptx, dy = y - pty;
        if (dx * dx + dy * dy < MIN_DIST * MIN_DIST) continue;   // demasiado cerca del jugador
        if (this.collisionTiles.has(`${x},${y}`)) continue;      // ocupado (nodo/edificio)
        return { x, y };
      }
      return last;
    }

    /** Casilla de la zona «enemigos» lejos del jugador y libre (como pickSpawnTile). */
    private pickZoneSpawnTile(): { x: number; y: number } {
      return this.pickZoneTileFor('enemigos');
    }

    /** Casilla al azar de una zona, lejos del jugador y libre. */
    private pickZoneTileFor(kind: MapZoneKind): { x: number; y: number } {
      const TS = GameScene.TILE_SIZE;
      const ppos = this.player.getPosition();
      const ptx = Math.floor(ppos.x / TS), pty = Math.floor(ppos.y / TS);
      let last = this.randomZoneTile(kind)!;
      for (let i = 0; i < 12; i++) {
        const t = this.randomZoneTile(kind)!;
        last = t;
        if ((t.x - ptx) ** 2 + (t.y - pty) ** 2 < 16) continue;
        if (this.collisionTiles.has(`${t.x},${t.y}`)) continue;
        // Ni encima de las vías o puestos de la cueva automática (las rocas ocupan 2×2).
        if (this.reg.caveWorks?.blocksSpawn(this.currentMapConfig.id, t.x, t.y, 2, 2)) continue;
        return t;
      }
      return last;
    }

    /** Máx. de enemigos simultáneos de un grupo, incluyendo la mejora de mapa "Enemigos máx.". */
    private effectiveMaxCount(cfg: SpawnConfig): number {
      const bonus = this.reg.mapUpgrades?.extraMaxEnemies(this.currentMapConfig.id) ?? 0;
      return cfg.maxCount + bonus;
    }

    /** Respawn (ms) reducido por la mejora de mapa "Reaparición" (−1s al completarla, suelo 500ms). */
    private effectiveRespawnMs(): number {
      const reduction = this.reg.mapUpgrades?.respawnReductionMs(this.currentMapConfig.id) ?? 0;
      return Math.max(500, (this.currentMapConfig.respawnMs ?? ENEMY_RESPAWN_MS) - reduction);
    }

    private spawnEnemy(cfg: SpawnConfig, tracker: SpawnTracker) {
      if (tracker.count >= this.effectiveMaxCount(cfg)) return;
      if (!this.spawnGroupActive(tracker)) return;

      const enemyCfg = enemyConfigForMap(ENEMY_REGISTRY[cfg.enemyType], this.currentMapConfig?.id);
      if (!enemyCfg) { console.warn(`Enemy type "${cfg.enemyType}" not in ENEMY_REGISTRY`); return; }

      // Si el mapa tiene zona «enemigos» pintada, salen dentro de ella (y pasean por su mancha).
      const enterRight = !!(cfg as QuestSpawnConfig).enterFromRight;
      const zoned = !enterRight && this.mapZones.tiles.enemigos?.length ? this.pickZoneSpawnTile() : null;
      const { x: tileX, y: tileY } = zoned ?? (enterRight ? this.pickRightEdgeSpawnTile(cfg) : this.pickSpawnTile(cfg));

      // Sprite inicial con la textura idle del tipo de enemigo
      const idleKey = `${cfg.enemyType}_idle`;
      const sprite  = this.add.sprite(0, 0, idleKey);
      sprite.setDepth(2);

      const enemy = new Enemy(
        this, sprite,
        new Phaser.Math.Vector2(tileX, tileY),
        this.currentMap,
        enemyCfg,
        cfg.behavior,
        cfg.visionRadius,
        () => {
          // Elimina del array sin reasignar (GridPhysics mantiene la referencia)
          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
          tracker.count--;
          // Reserva la plaza mientras corre el respawn (pending) para que el bucle de
          // relleno NO tape el hueco antes de tiempo (si no, reaparecía casi al instante).
          tracker.pending = (tracker.pending ?? 0) + 1;
          // Respawn tras el delay efectivo (reducido por la mejora de mapa "Reaparición")
          this.time.delayedCall(this.effectiveRespawnMs(), () => {
            tracker.pending = Math.max(0, (tracker.pending ?? 0) - 1);
            this.spawnEnemy(cfg, tracker);
          });
        },
        this.collisionTiles,
      );

      const wander = zoned ? this.zoneRegionAt('enemigos', tileX, tileY)?.box ?? cfg.zone : cfg.zone;
      enemy.setWanderZone(wander.tileX, wander.tileY, wander.width, wander.height);
      // Los que entran desde la derecha van primero andando hasta un punto de su zona.
      if (enterRight) {
        const z = cfg.zone;
        enemy.walkToTile(Phaser.Math.Between(z.tileX, z.tileX + z.width - 1), Phaser.Math.Between(z.tileY, z.tileY + z.height - 1));
      }
      this.enemies.push(enemy);
      tracker.count++;
    }

    private registerEnemyAnimations(): void {
      const spawnTypes = [...this.currentMapConfig.spawns, ...(this.currentMapConfig.questSpawns ?? [])].map(s => s.enemyType);
      const typesToRegister = new Set<string>();
      for (const base of spawnTypes) {
        typesToRegister.add(base);
        typesToRegister.add(`${base}_elite`);
        typesToRegister.add(`${base}_oblivion`);
      }
      for (const t of GameScene.HUNT_ANIMAL_POOL) typesToRegister.add(t);
      for (const type of typesToRegister) {
        const cfg = ENEMY_REGISTRY[type];
        if (cfg) this.animService.registerEnemyAnimations(cfg);
      }
    }

    /** Hoja stations.png: 6 columnas × 5 filas de ALTO IRREGULAR (la fila de
     *  fraguas es más alta y se solapa con la de abajo). Registramos cada frame
     *  con su rect real (stationFrameRect) para no cortar los sprites, y creamos
     *  una animación en bucle por estación (3 columnas = sus 3 frames). */
    private registerStationAnimations(): void {
      if (!this.textures.exists('stations')) return;
      const tex = this.textures.get('stations');
      if (!tex.has('0')) {
        for (let i = 0; i < 30; i++) {
          const r = stationFrameRect(i);
          tex.add(i, 0, r.x, r.y, r.w, r.h);
        }
      }
      for (const def of this.reg.cityBuild?.buildables ?? []) {
        if (!def.animKey || this.anims.exists(def.animKey)) continue;
        if (def.animFrames) { this.ensureSheetBuildAnim(def); continue; }
        this.anims.create({
          key: def.animKey,
          frames: this.anims.generateFrameNumbers('stations', { frames: [def.frame, def.frame + 1, def.frame + 2] }),
          frameRate: 4,
          repeat: -1,
        });
      }
      // Animación "encendida" de cada estación (fragua, fundición…): se muestra solo
      // mientras su menú está abierto (ver setStationLit). En reposo la estación usa su
      // textura apagada (spriteKey …_off); al abrir el menú se reproduce este anim.
      for (const def of this.reg.cityBuild?.buildables ?? []) {
        if (!def.litAnimKey || !def.litFrames || this.anims.exists(def.litAnimKey)) continue;
        if (!this.textures.exists(def.litTexture ?? '')) continue;
        this.anims.create({
          key: def.litAnimKey,
          frames: this.anims.generateFrameNumbers(def.litTexture!, { frames: def.litFrames }),
          frameRate: def.litFrameRate ?? 6,
          repeat: -1,
        });
      }
    }

    /** Anim de un edificio con hoja propia (animFrames: frames 0..N-1 de su spriteKey). */
    private ensureSheetBuildAnim(def: { animKey?: string; animFrames?: number; animFrameRate?: number; animYoyo?: boolean; spriteKey: string }): void {
      if (!def.animKey || !def.animFrames || this.anims.exists(def.animKey) || !this.textures.exists(def.spriteKey)) return;
      this.anims.create({
        key: def.animKey,
        frames: this.anims.generateFrameNumbers(def.spriteKey, { start: 0, end: def.animFrames - 1 }),
        frameRate: def.animFrameRate ?? 4,
        yoyo: !!def.animYoyo,
        repeat: -1,
      });
    }

    /** Anim de edificio a ratos: suena un rato, se para, espera y vuelve a empezar (el molino
     *  gira cuando sopla, las contraventanas se mecen en ráfagas). Arranca en pausa y con
     *  desfase al azar para que los edificios iguales no vayan sincronizados. Se acaba solo
     *  al destruir el sprite. */
    private playIntermittent(sprite: Phaser.GameObjects.Sprite, key: string,
                             cfg: { playMs: [number, number]; pauseMs: [number, number]; ease?: boolean }): void {
      const rnd = (r: [number, number]) => Phaser.Math.Between(r[0], r[1]);
      let timer: Phaser.Time.TimerEvent | null = null;
      let tween: Phaser.Tweens.Tween | null = null;
      const RAMP = 1500;
      const pause = () => { timer = this.time.delayedCall(rnd(cfg.pauseMs), start); };
      const start = () => {
        if (!sprite.active) return;
        sprite.play(key);
        if (cfg.ease) {
          sprite.anims.timeScale = 0.05;
          tween = this.tweens.add({ targets: sprite.anims, timeScale: 1, duration: RAMP, ease: 'Sine.easeIn' });
        }
        timer = this.time.delayedCall(rnd(cfg.playMs), stop);
      };
      const stop = () => {
        if (!sprite.active) return;
        if (cfg.ease) {
          tween = this.tweens.add({ targets: sprite.anims, timeScale: 0.05, duration: RAMP, ease: 'Sine.easeOut',
            onComplete: () => { if (sprite.active) { sprite.stop(); pause(); } } });
        } else {
          const first = sprite.anims.currentAnim?.frames[0];
          if (first) sprite.anims.stopOnFrame(first); else sprite.stop();
          pause();
        }
      };
      sprite.once(Phaser.GameObjects.Events.DESTROY, () => { timer?.remove(false); tween?.remove(); });
      timer = this.time.delayedCall(Phaser.Math.Between(500, cfg.pauseMs[0]), start);
    }

    /** Enciende (anim de fuego) o apaga (textura …_off estática) la estación `pb`.
     *  La forja se enciende mientras PRODUCE (ver anyProducing$), no al abrir su menú. */
    private setStationLit(pb: typeof this.placedBuildings[0], lit: boolean): void {
      const def = this.reg.cityBuild?.def(pb.building.type);
      if (!def) return;
      if (lit && def.litAnimKey && this.anims.exists(def.litAnimKey)) {
        pb.sprite.play(def.litAnimKey);
      } else {
        pb.sprite.stop();
        pb.sprite.setTexture(def.spriteKey, def.frame);
      }
    }

    private registerDropTextures(): void {
      // Cobre, plata, oro, azul y morado (divisas estilo WoW: la moneda que cae depende del montón)
      for (const [key, tex] of [['coin_spin', 'drop_coin'], ['coin_spin_silver', 'drop_coin_silver'], ['coin_spin_copper', 'drop_coin_copper'], ['coin_spin_blue', 'drop_coin_blue'], ['coin_spin_purple', 'drop_coin_purple']]) {
        if (this.anims.exists(key) || !this.textures.exists(tex)) continue;
        this.anims.create({
          key,
          frames: this.anims.generateFrameNumbers(tex, { start: 0, end: 3 }),
          frameRate: 8,
          repeat: -1,
        });
      }

    }

    /** Tinte del círculo según estado (el sprite es blanco): abierto verde, 'back' azul,
     *  bloqueado/sellado rojo apagado (sin latido ni chispas). */
    private static readonly PORTAL_OPEN_TINT = 0x9dffb0;
    private static readonly PORTAL_BACK_TINT = 0xb8e2ff;
    private static readonly PORTAL_BLOCKED_TINT = 0xc43b3b;
    private static readonly PORTAL_BLOCKED_ALPHA = 0.65;

    /** Aplica el aspecto abierto/bloqueado a un círculo de portal (tinte + latido). */
    private setPortalCircleOpen(circle: Phaser.GameObjects.Image, pulse: Phaser.Tweens.Tween, open: boolean, back: boolean): void {
      if (open) {
        circle.setTint(back ? GameScene.PORTAL_BACK_TINT : GameScene.PORTAL_OPEN_TINT);
        pulse.resume();
      } else {
        circle.setTint(GameScene.PORTAL_BLOCKED_TINT);
        pulse.pause();
        circle.setAlpha(GameScene.PORTAL_BLOCKED_ALPHA);
      }
    }

    /** Chispa que sube desde un punto al azar del círculo (solo portales abiertos). */
    private spawnPortalSpark(p: typeof this.activePortals[0]): void {
      if (p.locked || !p.circle.active) return;
      const back = p.config.direction === 'back';
      const w = p.circle.displayWidth * 0.32, h = p.circle.displayHeight * 0.32;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      const x = p.circle.x + Math.cos(a) * w * r;
      const y = p.circle.y + Math.sin(a) * h * r;
      const spark = this.add.rectangle(x, y, 4, 4, back ? GameScene.PORTAL_BACK_TINT : GameScene.PORTAL_OPEN_TINT)
        .setDepth(y).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: spark, y: y - 70, duration: 1600, ease: 'Linear', onComplete: () => spark.destroy() });
      this.tweens.add({ targets: spark, alpha: 1, duration: 240, yoyo: true, hold: 900 });
    }

    initPortals() {
      const TS = GameScene.TILE_SIZE;
      const SQUASH = 0.5;             // aplastado del halo (perspectiva de suelo)
      const D = TS * 2.8;             // ancho del halo en el suelo
      const SCALE = 2;                // 62×45 → 124×90, escala entera (pixel art nítido)
      const noRun = this.reg.gameSettings?.skipExploration ?? false;
      this.currentMapConfig.portals.forEach(cfg => {
        // Sin exploración: entradas al Modo Mundo ocultas; la salida de cada mapa lleva a Asgard.
        if (noRun && cfg.targetMapId === 'world-run' && cfg.direction !== 'back') return;
        const portal = noRun && cfg.targetMapId === 'world-run' ? { ...cfg, targetMapId: 'hogar' } : cfg;
        const cx = portal.tilePos.x * TS + TS / 2;
        const cy = portal.tilePos.y * TS + TS / 2;
        // Portal de retroceso ('back' → mapa anterior): siempre AZUL.
        // Portal de avance ('next'): VERDE desbloqueado / ROJO bloqueado.
        // Ids sin def (hogar, world-run) cuentan como desbloqueados → verde.
        const featureId = mapFeatureId(portal.targetMapId);
        const back = portal.direction === 'back';
        // SELLADO: tiene flag de desbloqueo y aún no está marcado → rojo, no transitable
        // (al acercarse el botón de acción pide su coste en materiales para abrirlo).
        const sealed = !!portal.unlockFlag && !(this.reg.unlocks?.hasFlag(portal.unlockFlag));
        const unlocked = back ? true : ((this.reg.unlocks?.isUnlocked(featureId) ?? true) && this.portalQuestDone(portal));
        const open = !sealed && unlocked;
        const color = back ? 0x60c0ff : (open ? 0x50e070 : 0xff4d4d);
        const blocked = !back && !open;

        // Círculo de invocación PLANO en el suelo, centrado donde pisa el jugador al estar
        // en el tile del portal (sus pies ≈ borde inferior del tile). Depth 0: suelo, por
        // debajo del jugador y de los enemigos; el halo (ADD) debajo hace de resplandor.
        const groundY = cy + TS * 0.3;
        const halo = this.add.ellipse(cx, groundY, D, D * SQUASH, color, blocked ? 0.22 : 0.14)
          .setDepth(0).setBlendMode(Phaser.BlendModes.ADD);
        const circle = this.add.image(cx, groundY, 'portal_circle').setScale(SCALE).setDepth(0);
        const pulse = this.tweens.add({
          targets: circle, alpha: { from: 0.75, to: 1 }, duration: 900,
          yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: Math.random() * 900,
        });
        this.setPortalCircleOpen(circle, pulse, back || open, back);

        const entry = { config: portal, cx, cy, circle, pulse, halo, featureId, locked: back ? false : !open, sealed };
        this.activePortals.push(entry);
        // Chispas que suben del círculo mientras está abierto.
        this.time.addEvent({ delay: 380, loop: true, startAt: Math.random() * 380, callback: () => this.spawnPortalSpark(entry) });
      });
    }

    /** Animación de los portales por proximidad: inactivo a ritmo normal; el vórtice
     *  acelera (cuadrático) según te acercas. El turbo de entrada lo dispara checkPortals. */
    private updatePortals(playerPos: Phaser.Math.Vector2, delta: number): void {
      if (!this.activePortals.length) return;
      const TS = GameScene.TILE_SIZE;
      const px = playerPos.x, py = playerPos.y - TS / 2;
      const MAX_TS = 2.5;                          // timeScale de la anim al estar encima
      const nearR = TS * 10, enterR = TS * 1.1;    // enterR = radio de activación
      for (const p of this.activePortals) {
        // Estado bloqueado/desbloqueado (por si se desbloquea el destino o se paga el
        // sello EN VIVO): recolorear solo cuando cambia. Un portal está ABIERTO (verde)
        // solo si su feature está desbloqueada Y su sello (si tiene) está marcado; si no,
        // bloqueado (rojo). Los 'back' (azules) no se tocan.
        if (p.config.direction !== 'back') {
          const flag = p.config.unlockFlag;
          const sealed = !!flag && !(this.reg.unlocks?.hasFlag(flag));
          const unlocked = (this.reg.unlocks?.isUnlocked(p.featureId) ?? true) && this.portalQuestDone(p.config);
          const open = !sealed && unlocked;
          if (open === p.locked) {   // p.locked = !open anterior → el estado ha cambiado
            p.locked = !open;
            p.halo.setFillStyle(open ? 0x50e070 : 0xff4d4d);
            this.setPortalCircleOpen(p.circle, p.pulse, open, false);
          }
        }

        const dx = px - p.cx, dy = py - p.cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const f = Phaser.Math.Clamp((nearR - dist) / (nearR - enterR), 0, 1);
        p.pulse.timeScale = 1 + f * f * (MAX_TS - 1);
        p.halo.setAlpha(0.12 + f * 0.3);
      }
    }

    /** ¿Ya está cobrada la misión que abre el portal (`requiresQuest`) y dada la de
     *  `requiresQuestGiven`? Sin misión, sí. */
    private portalQuestDone(cfg: PortalConfig): boolean {
      const q = this.reg.quests;
      if (!q) return true;
      return (!cfg.requiresQuest || q.missionSatisfied(cfg.requiresQuest))
          && (!cfg.requiresQuestGiven || q.missionGiven(cfg.requiresQuestGiven));
    }

    /** Aviso flotante sobre un portal cerrado por misión (como mucho uno cada 2 s). */
    private portalQuestHintAt = 0;
    private showPortalQuestHint(p: { config: PortalConfig; cx: number; cy: number }): void {
      if (this.time.now < this.portalQuestHintAt) return;
      this.portalQuestHintAt = this.time.now + 2000;
      const needDone = !!p.config.requiresQuest && !this.reg.quests?.missionSatisfied(p.config.requiresQuest);
      const quest = this.reg.quests?.byId(needDone ? p.config.requiresQuest : p.config.requiresQuestGiven);
      const name = quest ? this.t(quest.name) : '';
      const text = !needDone && quest?.giver
        ? this.t('PORTAL.LOCKED_GIVER', { npc: quest.giver })
        : this.t('PORTAL.LOCKED_QUEST', { quest: name });
      spawnFloatingText(this, p.cx, p.cy - GameScene.TILE_SIZE * 2.2, text,
        { fontSize: 26, color: '#ffd700', strokeThickness: 6, rise: 40, duration: 1800 });
    }

    checkPortals(playerPos: Phaser.Math.Vector2) {
      if (this.portalCooldown) return;
      const TS = GameScene.TILE_SIZE;
      // Posición del jugador en el MISMO espacio que el centro del portal (mismo
      // offset de -TS/2 en Y que usaba el cálculo de tile original).
      const px = playerPos.x;
      const py = playerPos.y - TS / 2;
      // Radio de activación: un poco más de un tile, para que salte al tocar el
      // portal (o un pelín antes) en lugar de exigir el tile central exacto.
      const range = TS * 1.1;
      const r2 = range * range;

      for (const p of this.activePortals) {
        // Portal sellado (flag sin marcar): no transita — se abre pagando su coste en el
        // botón de acción (ver bloque de interacción). Comprobación en vivo por si el
        // flag cambió tras crear la escena.
        if (p.config.unlockFlag && !this.reg.unlocks?.hasFlag(p.config.unlockFlag)) continue;
        const cx = p.config.tilePos.x * TS + TS / 2;
        const cy = p.config.tilePos.y * TS + TS / 2;
        const dx = px - cx;
        const dy = py - cy;
        if (dx * dx + dy * dy <= r2) {
          // Cerrado por misión: no transita; avisa de qué misión falta.
          if (!this.portalQuestDone(p.config)) { this.showPortalQuestHint(p); continue; }
          // Turbo de entrada: el vórtice se acelera y el halo se enciende durante el fundido
          // (update() sale antes al haber cooldown).
          p.pulse.timeScale = 4;
          this.tweens.add({ targets: p.halo, alpha: 0.7, duration: 260, ease: 'Cubic.easeIn' });
          this.portalCooldown = true;
          this.cameras.main.fadeOut(250, 0, 0, 0);
          this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
            // Modo Mundo (runner): escena aparte, no es un mapa de grid. Arrancamos
            // WorldRunScene y paramos GameScene (su SHUTDOWN apaga también el HUD).
            if (p.config.targetMapId === 'world-run') {
              // El runner reaparece al jugador en la ENTRADA del mapa del que sale
              // (su hito de distancia); 'hogar' no tiene hito → arranca en el km 0.
              // Ya estamos DENTRO del fundido y con portalCooldown activo, así que
              // arrancamos la escena directamente: llamar a launchWorldRun() aquí
              // aborta por su propio guard `if (portalCooldown) return` y no entraría
              // nunca al Modo Exploración.
              this.scene.start('WorldRunScene', { entryMapId: this.currentMapConfig.id });
              this.scene.stop();
              return;
            }
            this.reg.world.setArrival(p.config.targetMapId, p.config.arriveAt);
            this.reg.world.setCurrentMap(p.config.targetMapId);
            // Cruzar un portal rompe la recolección: limpiamos cualquier mining/chopping
            // colgado para que no se cuele al mapa destino (create() lo conservaría). El
            // nuevo mapa fija su actividad (killing/idle) en create().
            const act = this.reg.activity?.current;
            if (act === 'mining' || act === 'chopping') this.reg.activity?.set('idle');
            this.scene.restart();
          });
          break;
        }
      }
    }

    // "LEVEL UP!" dorado sobre el personaje al subir de nivel (5s, sigue al jugador)
    private initLevelUpWatcher(): void {
      this.lastLvl = null;
      this.lvlSub?.unsubscribe();
      this.lvlSub = this.reg.playerState.lvl$.subscribe((lvl: number) => {
        // El primer valor tras crear la escena es el nivel cargado, no una subida
        if (this.lastLvl !== null && lvl > this.lastLvl) this.showLevelUp();
        this.lastLvl = lvl;
      });
    }

    /** Botín AFK recogido: los objetos salen disparados del personaje en abanico (no muy
     *  lejos), caen al suelo, y al momento el personaje los atrae y los «recoge» con su
     *  chispa. También salen unas monedas si hubo oro. Solo visual: los objetos ya están en la mochila (LayoutComponent.collectGains). */
    private playAfkLootBurst(icons: { texture?: string; frame?: number; icon?: string; scale?: number; anim?: string }[]): void {
      if (!this.player || !icons.length) return;
      // Texturas que falten (PNG sueltos del inventario) se cargan al vuelo y se reintenta.
      const missing = icons.filter(i => !(i.texture && this.textures.exists(i.texture)) && i.icon && !this.textures.exists('afk:' + i.icon));
      if (missing.length) {
        for (const m of missing) this.load.image('afk:' + m.icon, m.icon!);
        this.load.once('complete', () => this.playAfkLootBurst(icons.map(i => ({ ...i }))));
        this.load.once('loaderror', () => { /* sin arte: ese sprite no sale */ });
        this.load.start();
        return;
      }
      const n = icons.length;
      const start = this.player.getPosition();
      const h = this.player.getSprite().displayHeight;
      const base = Math.random() * Math.PI * 2;
      icons.forEach((ic, i) => {
        const native = !!(ic.texture && this.textures.exists(ic.texture));
        const key = native ? ic.texture! : 'afk:' + ic.icon;
        if (!this.textures.exists(key)) return;
        const sp = this.add.sprite(start.x, start.y - h * 0.4, key, native ? (ic.frame ?? 0) : 0).setDepth(6000).setAlpha(0);
        if (native && ic.anim && this.anims.exists(ic.anim)) sp.play(ic.anim);
        if (native) sp.setScale(ic.scale ?? 2); else sp.setDisplaySize(40, 40);
        const full = sp.scaleX;
        sp.setScale(0);
        const ang = base + (Math.PI * 2 * i) / n + Phaser.Math.FloatBetween(-0.25, 0.25);
        const dist = Phaser.Math.Between(90, 150);
        const tx = start.x + Math.cos(ang) * dist;
        const ty = start.y + Math.sin(ang) * dist * 0.6;
        const delay = i * 35;
        // Sale disparado en arco y cae.
        this.tweens.add({ targets: sp, alpha: 1, scale: full, delay, duration: 200, ease: 'Back.Out' });
        this.tweens.add({ targets: sp, x: tx, delay, duration: 420, ease: 'Quad.Out' });
        this.tweens.chain({
          targets: sp,
          tweens: [
            { y: Math.min(sp.y, ty) - 60, delay, duration: 180, ease: 'Quad.Out' },
            { y: ty, duration: 240, ease: 'Quad.In' },
            { y: ty - 10, duration: 90, ease: 'Quad.Out' },     // botecito
            { y: ty, duration: 90, ease: 'Quad.In' },
          ],
        });
        // Tras un respiro en el suelo, el personaje lo atrae (sigue al jugador si anda).
        this.time.delayedCall(1150 + i * 45, () => {
          if (!sp.active) return;
          const from = { x: sp.x, y: sp.y };
          const k = { t: 0 };
          this.tweens.add({
            targets: k, t: 1, duration: 320, ease: 'Quad.In',
            onUpdate: () => {
              if (!sp.active || !this.player) return;
              const p = this.player.getPosition();
              sp.setPosition(from.x + (p.x - from.x) * k.t, from.y + (p.y - h * 0.4 - from.y) * k.t);
              sp.setScale(full * (1 - 0.5 * k.t));
            },
            onComplete: () => {
              if (!sp.active) return;
              const ring = this.add.circle(sp.x, sp.y, 6, 0xfff2a8, 0).setStrokeStyle(2, 0xffe680, 0.9).setDepth(6000);
              this.tweens.add({ targets: ring, scale: 2.6, alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });
              sp.destroy();
              if (i % 3 === 0) this.reg.audio?.play(ic.anim ? 'coin' : 'pickup');
            },
          });
        });
      });
    }

    /** Efectos eléctricos (rayos, contorno, ondas) pegados al jugador. */
    private _elec: ElectricFx | null = null;
    private get elec(): ElectricFx {
      return this._elec ??= new ElectricFx(this, () => this.player?.getSprite());
    }
    private _sword: SwordFx | null = null;
    private get sword(): SwordFx {
      return this._sword ??= new SwordFx(this, () => this.player?.getSprite());
    }

    /** Efecto de subida de nivel · lienzo «Cartel de subida de nivel», efecto «J · Rayo del
     *  cielo»: le cae un rayo (dos fogonazos con destello), se abre una onda eléctrica por el
     *  suelo y el personaje queda cargado: contorno recorrido por la electricidad, rayitos
     *  chisporroteando y un halo azul detrás (lvlUpBack) mientras dura el cartel. */
    private spawnLevelUpFx(x: number, y: number): void {
      const sprite = this.player.sprite;
      const H = Math.max(sprite.displayHeight, 64);
      const fx = this.elec;
      fx.skyStrike('blue', this.reg.gameSettings?.screenShake ?? true);
      fx.ring('blue', H * 1.5, 700);
      fx.stars('blue', 8, 1.4);
      fx.outline(2600, 'blue');
      fx.crackle(4300, 'blue');

      // Halo azulado detrás del personaje, latiendo.
      if (!this.textures.exists('lvlup_halo')) {
        const S = 128, R = S / 2;
        const tex = this.textures.createCanvas('lvlup_halo', S, S);
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(R, R, 0, R, R, R);
        grad.addColorStop(0, 'rgba(210,240,255,0.7)');
        grad.addColorStop(0.45, 'rgba(70,170,255,0.32)');
        grad.addColorStop(1, 'rgba(60,150,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, S, S);
        tex.refresh();
      }
      const back = this.add.container(x, y).setDepth(sprite.depth - 10);
      this.lvlUpBack = back;
      const halo = this.add.image(0, -H * 0.4, 'lvlup_halo').setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      halo.setDisplaySize(H * 1.7, H * 1.9);
      const haloScale = halo.scaleX;
      back.add(halo);
      this.tweens.add({ targets: halo, alpha: 1, duration: 200 });
      this.tweens.add({
        targets: halo, scaleX: haloScale * 1.12, scaleY: halo.scaleY * 1.12,
        duration: 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
      });
    }

    /** Cartel de subida de nivel · diseño «D · Arcade» (lienzo «Cartel de subida de
     *  nivel»): «LEVEL UP!» pixel con degradado dorado→naranja, contorno y sombra marrón,
     *  saltito continuo y chispas; alrededor del personaje, los efectos A + D + E
     *  (spawnLevelUpFx). Dura 5 s y sigue al jugador (update() mueve cartel y efectos). */
    private showLevelUp(): void {
      this.clearLevelUp();
      const pos = this.player.getPosition();
      this.spawnLevelUpFx(pos.x, pos.y);

      // Texto + chispas en un contenedor que sigue al jugador.
      const box = this.add.container(pos.x, pos.y - 160).setDepth(6000);
      const txt = this.add.text(0, 0, this.t('HUD.LEVEL_UP'), {
        fontFamily: '"Pixelify Sans", Arial, sans-serif',
        fontSize: '58px',
        fontStyle: 'bold',
        color: '#ffd34a',
        stroke: '#3a1f0e',
        strokeThickness: 12,
        padding: { x: 6, y: 10 },
      }).setOrigin(0.5, 1);
      txt.setShadow(0, 6, '#3a1f0e', 0, true, true);
      const g = txt.context.createLinearGradient(0, 0, 0, txt.height);
      g.addColorStop(0, '#fff6c8');
      g.addColorStop(0.45, '#ffd34a');
      g.addColorStop(1, '#ff9a2a');
      txt.setFill(g);
      box.add(txt);

      // Chispas cuadradas (pixel) alrededor del texto, parpadeando.
      const w = txt.width / 2, h = txt.height;
      const sparks: [number, number, number][] = [
        [-w - 14, -h * 0.9, 7], [w + 10, -h * 0.55, 7], [-w + 18, -h - 14, 5], [w - 24, -h - 22, 5],
      ];
      sparks.forEach(([sx, sy, s], i) => {
        const sp = this.add.rectangle(sx, sy, s, s, 0xfff6c8).setAlpha(0);
        box.add(sp);
        this.tweens.add({
          targets: sp, alpha: { from: 0, to: 1 }, duration: 380, yoyo: true, repeat: -1,
          delay: 120 * i, ease: 'Sine.easeInOut',
        });
      });

      // Pop de entrada y después saltito continuo.
      box.setScale(0);
      this.tweens.add({
        targets: box, scale: 1, duration: 250, ease: 'Back.easeOut',
        onComplete: () => {
          if (!txt.active) return;
          this.tweens.add({ targets: txt, y: -10, duration: 450, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        },
      });
      this.lvlUpBox = box;

      // A los 4.5 s se desvanece medio segundo y desaparece (5 s en total).
      this.time.delayedCall(4500, () => {
        if (!box.active) return;
        this.tweens.add({
          targets: [box, this.lvlUpBack, this.lvlUpFront].filter(o => o?.active), alpha: 0, duration: 500,
          onComplete: () => { if (this.lvlUpBox === box) this.clearLevelUp(); },
        });
      });
    }

    private clearLevelUp(): void {
      this.lvlUpBox?.destroy();
      this.lvlUpBack?.destroy();
      this.lvlUpFront?.destroy();
      this.lvlUpBox = null;
      this.lvlUpBack = null;
      this.lvlUpFront = null;
    }

    initCamera() {
      // 0.4 de zoom de diseño × DPR: con el canvas a resolución nativa, la
      // escala efectiva de los sprites queda alineada con el píxel físico
      this.cameras.main.setZoom(GameScene.CAMERA_DESIGN_ZOOM * NATIVE_DPR);
      // Limpiar en NEGRO (no en el azul #48C4F8 del juego): durante el cambio de
      // escena hay 1-2 frames en que el mapa aún no cubre y se veía un "frame azul"
      // + parpadeos. Con la cámara en negro ese hueco y los parpadeos son
      // negro-sobre-negro = invisibles. El mapa cubre todo en juego normal.
      this.cameras.main.setBackgroundColor('#000000');
    }

    /** Mapa bajo tierra (bioma cueva): sin entorno, parallax ni ambiente. */
    private underground = false;

    /** Margen extra (world px) para que las capas sobren del viewport visible y
     *  nunca asomen bordes negros aunque la cámara/zoom cambien. */
    private static readonly PX_PAD = 256;

    /** Fondo con parallax detrás del mapa. Soporta temas procedurales (dos capas
     *  tileables), imagen escénica (paralax.jpg teñida) e hipervelocidad (estelas).
     *  Las piezas existen siempre; el tema activo decide cuáles se ven y qué se anima. */
    private initParallax(): void {
      this.pxTime = 0;
      this.pxWarpP.length = 0;
      const sea = PARALLAX_THEMES['sea'];
      if (sea.kind === 'procedural') {
        this.makeLayerTexture('px_far_sea',  sea.far);
        this.makeLayerTexture('px_near_sea', sea.near);
      }
      // Tamaño/posición reales se fijan en updateParallax desde cam.worldView.
      this.pxFar   = this.add.tileSprite(0, 0, 64, 64, 'px_far_sea').setOrigin(0).setDepth(-100);
      this.pxNear  = this.add.tileSprite(0, 0, 64, 64, 'px_near_sea').setOrigin(0).setDepth(-99);
      this.pxImage = this.add.image(0, 0, 'paralax_scene').setOrigin(0.5).setDepth(-100).setVisible(false);
      this.pxWarp  = this.add.graphics().setDepth(-98).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
      // Fuera del mapa se ve el propio bioma (bosque, desierto…), no el parallax: el suelo
      // generado cubre toda la vista, así que las capas de parallax se quedan ocultas.
      // Bajo tierra (cuevas) no hay ni entorno ni parallax: fuera del mapa, el negro de la cámara.
      this.underground = biomeOf(this.currentMapConfig) === 'cave';
      this.surround = this.underground ? null : BiomeSurround.create(this, this.currentMap, this.currentMapConfig.id,
        biomeOf(this.currentMapConfig), GameScene.TILE_SIZE, 3);
      if (this.surround || this.underground) {
        this.pxFar.setVisible(false);
        this.pxNear.setVisible(false);
        return;
      }
      // Cambio en caliente desde Ajustes (BehaviorSubject → aplica el actual ya).
      this.pxSub = this.reg.gameSettings?.parallaxTheme$
        .subscribe((tid: ParallaxThemeId) => this.applyParallaxTheme(tid));
      if (!this.pxSub) this.applyParallaxTheme((this.reg.gameSettings?.parallaxTheme ?? 'sea') as ParallaxThemeId);
      this.updateParallax(0);   // cubre ya el primer frame
    }

    /** Cambia el tema: genera (una vez) sus texturas, alterna qué capas se ven y
     *  prepara el efecto animado (estelas) según corresponda. */
    private applyParallaxTheme(id: ParallaxThemeId): void {
      if (this.surround || this.underground) return;
      if (!this.pxFar || !this.pxNear || !this.pxImage || !this.pxWarp) return;
      const theme = PARALLAX_THEMES[id] ?? PARALLAX_THEMES['sea'];
      this.pxTheme = theme;
      this.clearParallaxFx();
      switch (theme.kind) {
        case 'procedural':
          this.pxImage.setVisible(false);
          this.pxWarp.setVisible(false);
          this.setProceduralLayers(id, theme.far, theme.near);
          break;
        case 'warp':
          this.pxImage.setVisible(false);
          this.pxNear.setVisible(false);
          this.makeLayerTexture(`px_far_${id}`, theme.far);
          this.pxFar.setTexture(`px_far_${id}`).setVisible(true);
          this.pxWarp.setVisible(true);
          this.pxWarpStart = this.pxTime;
          {
            const nColors = theme.colors?.length ?? 0;
            this.pxWarpP = Array.from({ length: theme.count }, () => ({
              nx: Math.random() - 0.5, fy: Math.random(), spd: 0.4 + Math.random() * 0.9,
              ci: nColors ? Math.floor(Math.random() * nColors) : 0,
            }));
          }
          break;
        case 'image':
          this.pxFar.setVisible(false);
          this.pxWarp.setVisible(false);
          this.pxImage.setTexture(theme.texture).setTint(theme.tint).setVisible(true);
          if (theme.overlay) {
            this.makeLayerTexture(`px_ovl_${id}`, theme.overlay);
            this.pxNear.setTexture(`px_ovl_${id}`).setVisible(true);
          } else {
            this.pxNear.setVisible(false);
          }
          break;
      }
    }

    private setProceduralLayers(id: string, far: ParallaxLayer, near: ParallaxLayer): void {
      this.makeLayerTexture(`px_far_${id}`,  far);
      this.makeLayerTexture(`px_near_${id}`, near);
      this.pxFar!.setTexture(`px_far_${id}`).setVisible(true);
      this.pxNear!.setTexture(`px_near_${id}`).setVisible(true);
    }

    /** Limpia las estelas de hipervelocidad (al cambiar de tema). */
    private clearParallaxFx(): void {
      this.pxWarp?.clear();
    }

    /** Cada frame: ajusta las capas al área de mundo visible (cam.worldView). */
    private updateParallax(delta: number): void {
      if (this.surround) { this.surround.update(); return; }
      if (this.underground) return;
      if (!this.pxFar || !this.pxNear || !this.pxImage || !this.pxWarp) return;
      this.pxTime += delta;
      const v = this.cameras.main.worldView;
      const theme = this.pxTheme;
      switch (theme.kind) {
        case 'procedural':
          this.driveTileLayer(this.pxFar,  theme.far,  v);
          this.driveTileLayer(this.pxNear, theme.near, v);
          break;
        case 'warp':
          this.driveTileLayer(this.pxFar, theme.far, v);
          this.updateWarp(theme, v, delta);
          break;
        case 'image':
          this.driveSceneImage(this.pxImage, theme, v);
          if (theme.overlay && this.pxNear.visible) this.driveTileLayer(this.pxNear, theme.overlay, v);
          break;
      }
    }

    /** Redibuja las estelas de hipervelocidad: caen en vertical de arriba abajo. La
     *  velocidad/grosor varía por estela (capas), pero el movimiento es recto. Con
     *  `rampMs` arranca casi parado (puntos = estrellas) y acelera a estelas largas. */
    private updateWarp(theme: { color: number; colors?: number[]; speed: number; startSpeed?: number; rampMs?: number }, v: Phaser.Geom.Rectangle, delta: number): void {
      const g = this.pxWarp!;
      g.clear();
      const vh = v.height;
      // Velocidad efectiva: con rampa, acelera (ease-in) de startSpeed a speed y se queda.
      let s = theme.speed;
      if (theme.rampMs) {
        const from = theme.startSpeed ?? 0.04;
        const t = Math.min(1, (this.pxTime - this.pxWarpStart) / theme.rampMs);
        s = from + (theme.speed - from) * (t * t);
      }
      const norm = theme.speed > 0 ? s / theme.speed : 1;   // 0 = parado, 1 = a tope
      for (const p of this.pxWarpP) {
        // avance en fracciones de alto/ms → velocidad constante sea cual sea el zoom
        p.fy += (p.spd * s * 0.0014) * delta;
        const len = (0.012 + p.spd * 0.14 * norm) * vh;     // corto (punto) parado → largo a tope
        if (p.fy * vh > vh + len) { p.fy = -len / vh; p.nx = Math.random() - 0.5; }
        const x  = v.x + (0.5 + p.nx) * v.width;
        const y2 = v.y + p.fy * vh;
        const color = theme.colors ? theme.colors[p.ci] : theme.color;
        g.lineStyle(2 + p.spd * 4, color, Math.min(1, 0.30 + p.spd * 0.6));
        g.lineBetween(x, y2 - len, x, y2);
      }
    }

    /** Capa tileable: cubre el viewport (con margen) y desplaza su textura según el
     *  scroll (factor < 1 = más lento = más lejos) + deriva temporal suave. */
    private driveTileLayer(ts: Phaser.GameObjects.TileSprite, layer: ParallaxLayer, v: Phaser.Geom.Rectangle): void {
      const pad = GameScene.PX_PAD;
      ts.setPosition(v.x - pad, v.y - pad).setSize(v.width + pad * 2, v.height + pad * 2);
      ts.tilePositionX = v.x * layer.factor + this.pxTime * layer.driftX;
      ts.tilePositionY = v.y * layer.factor + this.pxTime * layer.driftY;
    }

    /** Imagen escénica: la escala para CUBRIR el viewport con un 30% de margen y la
     *  desplaza con un poco de parallax (scroll·factor) + un vaivén lento tipo Ken
     *  Burns, todo acotado al margen para que nunca asomen los bordes de la imagen. */
    private driveSceneImage(img: Phaser.GameObjects.Image, theme: { factor: number; drift: number }, v: Phaser.Geom.Rectangle): void {
      const src = img.texture.getSourceImage() as { width: number; height: number };
      const cover = Math.max(v.width / src.width, v.height / src.height) * 1.3;
      img.setScale(cover);
      const maxX = Math.max(0, (src.width  * cover - v.width)  / 2);
      const maxY = Math.max(0, (src.height * cover - v.height) / 2);
      const swayX = Math.sin(this.pxTime * 0.00004) * maxX * theme.drift;
      const swayY = Math.cos(this.pxTime * 0.00003) * maxY * theme.drift;
      const ox = Phaser.Math.Clamp(-v.x * theme.factor + swayX, -maxX, maxX);
      const oy = Phaser.Math.Clamp(-v.y * theme.factor + swayY, -maxY, maxY);
      img.setPosition(v.centerX + ox, v.centerY + oy);
    }

    /** Textura tileable de una capa de parallax: relleno opaco opcional + manchas
     *  radiales suaves (dibujadas con copias envueltas en los bordes → repite sin
     *  costura). Se cachea por `key`, así que cada tema se genera una sola vez. */
    private makeLayerTexture(key: string, layer: ParallaxLayer): void {
      if (this.textures.exists(key)) return;
      const size = 256;
      const t = this.textures.createCanvas(key, size, size);
      if (!t) return;
      const ctx = t.getContext();
      if (layer.baseFill) {
        ctx.fillStyle = layer.baseFill;
        ctx.fillRect(0, 0, size, size);
      }
      for (const b of layer.blobs) this.paintBlobs(ctx, size, b.rgb, b.alpha, b.count, b.maxR);
      t.refresh();
    }

    /** Pinta `count` manchas radiales suaves del color `rgb` (alpha→0 en el borde),
     *  repitiendo cada una en las 8 copias envueltas para que la textura tile sin junta. */
    private paintBlobs(ctx: CanvasRenderingContext2D, size: number, rgb: string, alpha: number, count: number, maxR: number): void {
      for (let i = 0; i < count; i++) {
        const x = Math.random() * size, y = Math.random() * size;
        const r = maxR * (0.4 + Math.random() * 0.6);
        for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
          const cx = x + ox, cy = y + oy;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, `rgba(${rgb},${alpha})`);
          g.addColorStop(1, `rgba(${rgb},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }

    createGameControls() {
      this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        // En modo colocación el toque mueve el ghost / confirma / cancela.
        if (this.buildPlacement) { this.handleBuildPointer(pointer); return; }
        // En modo "mover edificio" el toque selecciona el edificio a reubicar.
        if (this.moveSelecting) { this.handleMoveSelect(pointer); return; }
        // En modo "borrar edificio" el toque selecciona el edificio a borrar.
        if (this.deleteSelecting) { this.handleDeleteSelect(pointer); return; }
        // Pulsar un edificio con ventana propia (la tienda, la fragua…) NO la abre al
        // bajar el dedo: ese mismo toque puede ser el joystick (mitad izquierda). Se
        // guarda pendiente y solo se abre con un toque CORTO y quieto (ver pointerup);
        // si se mantiene o se arrastra, el jugador camina y no salta ningún menú.
        const open = this.windowTapTarget(pointer);
        if (open) {
          this.pendingWindowTap = { id: pointer.id, x: pointer.x, y: pointer.y, t: this.time.now, open };
          return;
        }
        // Con un diálogo de NPC abierto, un toque en el mapa lo hace avanzar (igual que
        // el espacio o tocar el cuadro): pasa de página/línea y solo cierra en la última.
        if (this.reg.dialogue?.isOpen) { this.reg.dialogue.requestNext(); return; }
        this.reg.asgard.closeAllMenus();
        this.onGameClick(pointer);
      });

      // Arrastrar el ghost por el mapa mientras se mantiene pulsado.
      this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
        if (this.buildPlacement?.dragging && pointer.isDown) this.moveGhostToPointer(pointer);
        const tap = this.pendingWindowTap;
        if (tap && tap.id === pointer.id &&
            Phaser.Math.Distance.Between(tap.x, tap.y, pointer.x, pointer.y) > GameScene.TAP_SLOP_PX * NATIVE_DPR) {
          this.pendingWindowTap = null;   // se ha arrastrado → es movimiento, no toque
        }
      });
      this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
        if (this.buildPlacement) this.buildPlacement.dragging = false;
        const tap = this.pendingWindowTap;
        if (!tap || tap.id !== pointer.id) return;
        this.pendingWindowTap = null;
        const quick = this.time.now - tap.t <= GameScene.TAP_MAX_MS;
        const still = Phaser.Math.Distance.Between(tap.x, tap.y, pointer.x, pointer.y) <= GameScene.TAP_SLOP_PX * NATIVE_DPR;
        if (quick && still) tap.open();
      });
      this.input.on('pointerupoutside', () => { this.pendingWindowTap = null; });

      this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
      this.spaceKey.on('down', () => {
        // Si ya hay un diálogo abierto, el espacio actúa como un toque en el cuadro:
        // avanza de página/línea si quedan más; solo cierra en la última.
        if (this.reg.dialogue?.isOpen) { this.reg.dialogue.requestNext(); return; }
        this.reg.autoAttack?.pauseAutomation();
        const chest = this.nearestOpenableChest();
        if (chest) { this.openChest(chest); return; }
        const fixture = this.nearFixture();
        if (fixture) { this.openFixture(fixture); return; }
        const win = this.nearestWindowBuilding();
        if (win) { this.openBuildingWindow(win); return; }
        const npc = this.nearestNpc();
        if (npc) { this.talkToNpc(npc); return; }
        const pickup = this.nearestPickup();
        if (pickup) { this.collectPickup(pickup); return; }
        const bush = this.nearestFruitBush();
        if (bush) { this.harvestFruitBush(bush); return; }
        if (this.player.isAttacking) return;
        this.strike();
      });
    }

    createPhysics() {
      this.collisionTiles = this.buildCollisionTiles();
      this.gridPhysics  = new GridPhysics(this.player, this.currentMap, this.enemies, this.collisionTiles);
      // Animales de granja (corral de Asgard y decorado): sólidos para el jugador.
      const solids: (readonly FarmAnimal[])[] = [[], [], []];
      this.gridPhysics.solidsProvider = () => {
        solids[0] = this.farmAnimals;
        solids[1] = this.farmPen?.list ?? [];
        solids[2] = this.interior?.solids ?? [];
        return solids;
      };
      this.gridControls = new GridControls(this.input, this.gridPhysics, this.mobileInput,
        (md, ad) => this.onDashDoubleTap(md, ad));
    }

    private buildCollisionTiles(): Set<string> {
      const blocked = new Set<string>();
      const tw = this.currentMap.tileWidth;
      for (const objLayer of this.currentMap.objects) {
        // Phaser deja `properties` como {} (no array) en capas sin propiedades,
        // p. ej. «Objetos»/«Zonas» de los mapas de dradis.
        const props = Array.isArray(objLayer.properties) ? objLayer.properties : [];
        const hasCollides = props.some(
          (p: any) => p.name === 'collides' && p.value === true
        );
        if (!hasCollides) continue;
        for (const obj of objLayer.objects) {
          const x0 = Math.floor(obj.x / tw);
          const y0 = Math.floor(obj.y / tw);
          const x1 = Math.ceil((obj.x + (obj.width ?? tw)) / tw);
          const y1 = Math.ceil((obj.y + (obj.height ?? tw)) / tw);
          for (let tx = x0; tx < x1; tx++) {
            for (let ty = y0; ty < y1; ty++) {
              blocked.add(`${tx},${ty}`);
            }
          }
        }
      }
      return blocked;
    }

    createDrops() {
      this.gridDrops = new GridDrops(this.player, this, this.reg.inventory, this.reg.playerState, this.reg.charStats, this.reg.world, this.reg.mapDominion);
    }

    onGameClick(_pointer: Phaser.Input.Pointer) { }

    private onDashDoubleTap(moveDir: Direction, animDir: Direction): void {
      if (!this.isDashEquipped()) return;
      this.pendingDashMoveDir = moveDir;
      this.pendingDashAnimDir = animDir;
      this.reg.skillActivation?.request('dash', 0);
    }

    private isDashEquipped(): boolean {
      if (this.unlockedHudSkillIds().some(id => id === 'dash')) return true;
      const slots = this.reg.skillEquip?.slots;
      if (slots && Object.values(slots).some(id => id === 'dash')) return true;
      return false;
    }


    initEnemyAttackListener() {
      this.events.on('enemyAttackPlayer', ({ damage, isCrit, sourceX, sourceY, knockback, attacker }: { damage: number; isCrit?: boolean; sourceX?: number; sourceY?: number; knockback?: boolean; attacker?: string }) => {
        const now = this.time.now;
        // Anti-stack: ventana mínima para que dos golpes que impactan el MISMO instante
        // no se sientan uno doble injusto. El ritmo real de daño lo marca el cooldown
        // de CADA enemigo → más enemigos encima = más daño (antes 500ms globales
        // capaban a las hordas al DPS de un solo enemigo).
        if (now - this.lastDamageTime < 150) return;
        this.lastDamageTime = now;

        // Modo admin con «Invulnerable» (damagePlayer ya ignora el daño) → tampoco
        // feedback de golpe (tinte/temblor/destello/número, que parecía un bug).
        if (this.reg.admin?.invincible) return;

        const evasion = this.reg.charStats?.currentEvasion ?? 0;
        if (evasion > 0 && Math.random() * 100 < evasion) {
          this.showPlayerMiss();
          this.reg.gameLog?.playerAvoid(attacker, 'evade');
          return;
        }

        const defense         = this.reg.charStats?.currentDefense ?? 0;
        const effectiveDamage = Math.max(0, damage - defense);
        if (effectiveDamage === 0) {
          this.showPlayerImmune();
          this.reg.gameLog?.playerAvoid(attacker, 'block');
          return;
        }
        this.reg.playerBridge.damagePlayer(effectiveDamage);
        this.reg.gameLog?.playerHurt(attacker, effectiveDamage, !!isCrit);
        this.flashPlayer();
        // Contundencia al recibir: temblor siempre; el destello ROJO de pantalla solo
        // en golpes que duelen de verdad (≥ 1/4 de la vida máxima) — con golpes
        // frecuentes y flojos la pantalla parpadeaba sin parar.
        this.fxShake(isCrit ? 160 : 90, isCrit ? 0.006 : 0.003);
        const hpMax = this.reg.playerBridge.player?.status?.HPMax ?? 100;
        if (effectiveDamage >= hpMax * 0.25) {
          this.fxFlash(isCrit ? 200 : 120, 120, 0, 0);
        }
        this.showPlayerDamage(effectiveDamage, isCrit);
        // Empuja al jugador hacia atrás: crítico enemigo o golpes con empujón
        // propio (la embestida siempre atropella).
        if ((isCrit || knockback) && sourceX != null && sourceY != null) {
          this.knockbackPlayer(sourceX, sourceY);
        }
      });

      this.events.on('enemyDied', ({ type, position }: { type: string, position: Phaser.Math.Vector2 }) => {
        const mapId = this.reg.world.getCurrentMap().id;
        this.reg.kill?.recordKill(mapId, type);
        this.reg.gathering?.addEquippedPetExp(1);   // 1 exp por enemigo a la mascota equipada

        // Los animales de caza no tienen élite/oblivion ni progresión de kills.
        if (ANIMAL_TYPES.includes(type)) return;

        if (type.endsWith('_oblivion')) return;

        if (type.endsWith('_elite')) {
          this.eliteKills++;
          this.sessionKills[type] = (this.sessionKills[type] ?? 0) + 1;
          this.reg.mapStats?.updateSessionKills(this.sessionKills);
          const threshold = MAP_OBLIVION_THRESHOLD[mapId] ?? 5;
          // Oblivion bloqueado hasta desbloquearlo en las mejoras del mapa.
          if (this.reg.mapUpgrades?.oblivionUnlocked(mapId) && this.eliteKills % threshold === 0) {
            const baseType = type.replace('_elite', '');
            this.spawnSpecial(`${baseType}_oblivion`, position);
          }
          return;
        }

        this.sessionKills[type] = (this.sessionKills[type] ?? 0) + 1;
        this.reg.mapStats?.updateSessionKills(this.sessionKills);
        const threshold = MAP_ELITE_THRESHOLD[mapId] ?? 20;
        // Élite bloqueado hasta desbloquearlo en las mejoras del mapa.
        if (this.reg.mapUpgrades?.eliteUnlocked(mapId) && this.sessionKills[type] % threshold === 0) {
          this.spawnSpecial(`${type}_elite`, position);
        }
      });
    }

    private spawnSpecial(enemyType: string, nearPosition: Phaser.Math.Vector2): void {
      const cfg = enemyConfigForMap(ENEMY_REGISTRY[enemyType], this.currentMapConfig?.id);
      if (!cfg) { console.warn(`spawnSpecial: "${enemyType}" no está en ENEMY_REGISTRY`); return; }

      const baseTileX = Math.floor(nearPosition.x / GameScene.TILE_SIZE);
      const baseTileY = Math.floor(nearPosition.y / GameScene.TILE_SIZE);
      const tileX     = baseTileX + Phaser.Math.Between(-2, 2);
      const tileY     = baseTileY + Phaser.Math.Between(-2, 2);

      const idleKey = `${cfg.spriteType ?? cfg.type}_idle`;
      const sprite  = this.add.sprite(0, 0, idleKey);
      sprite.setDepth(2);

      const enemy = new Enemy(
        this, sprite,
        new Phaser.Math.Vector2(tileX, tileY),
        this.currentMap,
        cfg,
        'aggressive',
        8,
        () => {
          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
        },
        this.collisionTiles,
      );

      this.enemies.push(enemy);
    }

    // Golpe del jugador: lanza la animación y aplica el daño al ~40% de su
    // duración para que coincida con el frame de impacto (como los enemigos).
    /** `faceDir`: dirección fija del golpe (modo híbrido: el jugador gira solo para el tajo
     *  y, al aplicar el daño, ya vuelve a mirar hacia donde anda). */
    private strike(faceDir?: Direction): void {
      // Si mira a un recurso con la herramienta equipada → recolecta (el arma está
      // oculta y la capa de la herramienta hace el swing). Si no → ataque normal.
      const node = this.nearestHarvestable();
      if (node) {
        if (node.mapTree) this.setActiveHarvest('tree');
        this.player.playerAttack();
        this.time.delayedCall(140, () => {
          if (node.sprite.active && this.nodes.includes(node)) this.harvestNode(node);
        });
        return;
      }
      // Recurso de cara pero SIN su herramienta equipada → balanceo + aviso
      // "need pickaxe"/"need axe" (en vez de un ataque normal contra la nada).
      const missing = this.nearestNode(false);
      if (missing) {
        this.setActiveHarvest(null);
        this.player.playerAttack();
        this.showNeedToolText(missing);
        return;
      }
      // Ataque normal (enemigo / al aire): es "otra acción" → guarda la herramienta y
      // vuelve a mostrar el arma. setActiveHarvest(null) ya devuelve la actividad a
      // 'killing' (mapa con enemigos) o 'idle', así que tras minar/talar el avatar de
      // la barra vuelve a la espada sin fijar la actividad aquí a mano.
      this.setActiveHarvest(null);
      if (this.rangedWeapon) { this.rangedStrike(); return; }
      // Combo de 3: tajo, tajo y REMATE (más lento, más daño, empuje fuerte y hit-stop).
      // Se reinicia si pasa más de COMBO_GRACE_MS entre el final de un tajo y el siguiente.
      const now = this.time.now;
      if (now > this.comboExpiresAt) this.comboStep = 0;
      const finisher = this.comboStep === GameScene.COMBO_HITS - 1;
      this.comboStep = finisher ? 0 : this.comboStep + 1;
      const ts = this.attackTimeScale() * (finisher ? GameScene.COMBO_FINISHER_SLOW : 1);
      this.player.playerAttack(false, ts);
      const anim  = this.player.getSprite().anims.currentAnim;
      const swingMs = anim ? anim.duration / ts : 600;
      this.comboExpiresAt = now + swingMs + GameScene.COMBO_GRACE_MS;
      const delay = Math.round(swingMs * 0.4);
      this.time.delayedCall(delay, () => {
        if (this.reg.playerBridge?.isDead) return;
        const { dmg: rolled, isCrit } = this.rollAttack();
        const dmg  = finisher ? Math.floor(rolled * GameScene.COMBO_FINISHER_MULT) : rolled;
        const hits = this.gridPhysics.attackEnemy(dmg, isCrit, faceDir, finisher);
        if (hits > 0) {
          // Peso en CADA golpe que conecta: crítico = hit-stop + shake fuerte;
          // normal = micro-temblor (antes el golpe normal no tenía "punch").
          // Tono ±6% en cada golpe para que una racha no suene a metralleta; crítico y
          // remate más graves.
          const pitch = (isCrit ? 0.88 : 1) * (finisher ? 0.85 : 1) * (0.94 + Math.random() * 0.12);
          this.reg.audio?.play(isCrit || finisher ? 'hit_crit' : 'hit', isCrit || finisher ? 1 : 0.85, pitch);
          if (isCrit)        this.critFeedback();
          else if (finisher) this.finisherFeedback();
          else               this.fxShake(45, 0.0016);
        }
      });
    }

    // ── Recolección (minería / tala) ─────────────────────────────────────────────
    // Recursos repartidos por los mapas (no en el hogar): rocas (pico) y árboles
    // (hacha). Bloquean el paso y solo se dañan con su herramienta equipada en el slot
    // de recolección. 3 golpes → destrucción. Config en HARVEST_KINDS.

    /** Tier efectivo de un nodo: el suyo propio si lo trae (`tier`, sitios fijos de
     *  Asgard) o, si no, el del mapa actual: rocas→mineTier (siempre hay), gemas→gemTier
     *  (null si el mapa no tiene gemas), árboles→treeTier. */
    private harvestTierOf(id: HarvestKindId, tier?: number): MiningTier | null {
      if (id === 'rock') return miningTier(tier ?? this.currentMapConfig.mineTier);
      if (id === 'gem')  return gemTier(tier ?? this.currentMapConfig.gemTier);
      if (id === 'tree') return treeTier(tier ?? this.currentMapConfig.treeTier);
      return null;
    }
    /** Textura del sprite de un nodo (la del tier si lo tiene; si no, la fija del kind). */
    private harvestTexture(id: HarvestKindId, tier?: number): string {
      return this.harvestTierOf(id, tier)?.rockTexture ?? HARVEST_KINDS[id].texture;
    }
    /** Escala visual de un nodo (la del tier si la define; si no, la del kind). */
    private harvestScale(id: HarvestKindId, tier?: number): number {
      return this.harvestTierOf(id, tier)?.scale ?? HARVEST_KINDS[id].scale;
    }

    /** Asgard: rocas y árboles en posiciones FIJAS (esquina sup. izq. de la huella 2×2,
     *  en tiles) para practicar con el pico y el hacha de la mesa de trabajo. Cantera al
     *  noreste y arboleda al suroeste; elegidas libres de agua/colisión y lejos de
     *  portales, spawn, Mordekai, el cofre y los recogibles del suelo. 5 de cada. Al
     *  picar/talar uno reaparece en SU sitio a los HOGAR_NODE_RESPAWN_MS, hasta que Mordekai
     *  ofrece la misión HOGAR_NODES_STOP_QUEST: desde entonces lo picado/talado ya no
     *  vuelve (flag de personaje `asgard.node.<tipo>.<sitio>`). Sin mejoras de mapa.
     *  `tier` opcional = tier propio del sitio (sin él, el del mapa = tier 1). Las rocas de
     *  tier 0 son de PIEDRA (sueltan "Piedra") y reaparecen SIEMPRE, también tras la misión
     *  de corte: son la fuente fija de piedra de la ciudad. */
    private static readonly HOGAR_NODE_SPOTS: Partial<Record<HarvestKindId, { x: number; y: number; tier?: number }[]>> = {
      rock: [
        // Solo rocas de PIEDRA (tier 0): el cobre se quitó de Asgard (se mina en los mapas).
        // A la derecha de la meseta del núcleo (casillas del mapa completo 200×150).
        { x: 115, y: 42, tier: 0 }, { x: 119, y: 45, tier: 0 }, { x: 114, y: 47, tier: 0 },
        { x: 118, y: 50, tier: 0 }, { x: 121, y: 53, tier: 0 },
      ],
      tree: [
        // Bosquecillo abajo a la izquierda.
        { x: 83, y: 99 }, { x: 83, y: 94 }, { x: 79, y: 97 }, { x: 81, y: 104 }, { x: 88, y: 102 },
      ],
    };
    /** Asgard: lo que tarda un árbol/roca en reaparecer en su sitio tras talarlo/picarlo. */
    private static readonly HOGAR_NODE_RESPAWN_MS = 30_000;
    /** Misión que, al ofrecerse, corta la reaparición de los árboles/rocas de Asgard y de
     *  los recogibles del suelo (ramitas y piedras). */
    private static readonly HOGAR_NODES_STOP_QUEST = 'noexp_kugo';

    /** ¿Ya no reaparecen los árboles/rocas de Asgard? (Mordekai ya ofreció la misión 7). */
    private hogarNodesStopped(): boolean {
      return !!this.reg.quests?.isOffered(GameScene.HOGAR_NODES_STOP_QUEST);
    }

    /** Sitio de Asgard que reaparece siempre (no le afecta la misión de corte): rocas de piedra. */
    private hogarSpotPermanent(id: HarvestKindId, spot: number): boolean {
      return id === 'rock' && GameScene.HOGAR_NODE_SPOTS.rock?.[spot]?.tier === 0;
    }

    private hogarNodeFlag(id: HarvestKindId, spot: number): string {
      return `asgard.node.${id}.${spot}`;
    }

    /** Asgard: planta cada árbol/roca en su sitio fijo (salvo los ya gastados para
     *  siempre tras la misión 7). Su reaparición la lleva destroyNode → respawn por sitio. */
    private initHogarNodes(): void {
      const stopped = this.hogarNodesStopped();
      for (const id of Object.keys(GameScene.HOGAR_NODE_SPOTS) as HarvestKindId[]) {
        if (!this.textures.exists(this.harvestTexture(id))) continue;
        GameScene.HOGAR_NODE_SPOTS[id].forEach((_sp, i) => {
          if (stopped && !this.hogarSpotPermanent(id, i) && this.reg.unlocks?.hasFlag(this.hogarNodeFlag(id, i))) return;
          this.spawnHogarNode(id, i);
        });
      }
    }

    /** Asgard: planta el nodo `id` en su sitio `spot` si está libre (true si lo planta). */
    private spawnHogarNode(id: HarvestKindId, spot: number): boolean {
      const kind = HARVEST_KINDS[id], sp = GameScene.HOGAR_NODE_SPOTS[id][spot];
      const keys: string[] = [];
      for (let dx = 0; dx < kind.footprintW; dx++)
        for (let dy = 0; dy < kind.footprintH; dy++) keys.push(`${sp.x + dx},${sp.y + dy}`);
      if (keys.some(k => this.collisionTiles.has(k))) return false;   // ocupado (edificio…)
      this.spawnNode(id, kind, sp.x, sp.y, keys, sp.tier);
      this.nodes[this.nodes.length - 1].hogarSpot = spot;
      return true;
    }

    /** Asgard: tras talar/picar, el nodo vuelve a SU sitio a los 30 s… o nunca, si ya
     *  tocaba la misión 7 (entonces queda gastado para siempre para este personaje).
     *  Si el jugador está encima del hueco, reintenta en 2 s para no encerrarlo. */
    private onHogarNodeDestroyed(id: HarvestKindId, spot: number): void {
      const stops = () => this.hogarNodesStopped() && !this.hogarSpotPermanent(id, spot);
      if (stops()) { this.reg.unlocks?.setFlag(this.hogarNodeFlag(id, spot), 'char'); return; }
      const retry = (delay: number) => this.time.delayedCall(delay, () => {
        if (stops()) { this.reg.unlocks?.setFlag(this.hogarNodeFlag(id, spot), 'char'); return; }
        const kind = HARVEST_KINDS[id], sp = GameScene.HOGAR_NODE_SPOTS[id][spot];
        const TS = GameScene.TILE_SIZE, pos = this.player?.getPosition();
        if (pos) {
          const px = Math.floor(pos.x / TS), py = Math.floor(pos.y / TS);
          if (px >= sp.x && px < sp.x + kind.footprintW && py >= sp.y && py < sp.y + kind.footprintH) { retry(2_000); return; }
        }
        if (!this.spawnHogarNode(id, spot)) retry(2_000);
      });
      retry(GameScene.HOGAR_NODE_RESPAWN_MS);
    }

    /** Árboles del mapa: cada árbol pintado (capa «Objetos») cuyo dibujo tenga tier en
     *  TREE_SPECIES es talable. Su colisión ya está en el mapa, así que no reserva huella. */
    private initMapTrees(): void {
      for (const img of this.mapObjects) {
        const wood = woodTierOfTexture(img.texture.key);
        if (!wood) continue;
        this.nodes.push({
          sprite: img, hits: 0, mineHp: wood.hp, mineHpMax: wood.hp, tileKeys: [], kind: 'tree', tier: wood.tier,
          mapTree: { fullKey: img.texture.key, w: img.displayWidth, h: img.displayHeight, sx: img.scaleX, sy: img.scaleY, felled: false },
        });
      }
    }

    /** Asgard: planta los anillos de árboles que cierran el claro del arranque (tier 1 dentro,
     *  luego 2 y 3; abiertos a la derecha hacia el portal de 1-1). Se salta los ya talados
     *  (flag de personaje) y los que pisarían algo que ya ocupa su sitio (edificio, roca,
     *  recogible, corral…). Va después de todo eso para no taparlo. */
    private initAsgardGrove(): void {
      const TS = GameScene.TILE_SIZE;
      for (const t of groveTrees()) {
        if (this.reg.unlocks?.hasFlag(groveFlag(t.idx))) continue;
        const key = `mapobj:${t.ring.texture}`;
        if (!this.textures.exists(key)) continue;
        const keys = t.tiles.map(p => `${p.x},${p.y}`);
        if (keys.some(k => this.collisionTiles.has(k))) continue;
        const wood = woodTierOfTexture(key);
        if (!wood) continue;
        const baseY = t.baseRow * TS;
        const img = this.add.image(t.x * TS, baseY, key).setOrigin(0.5, 1)
          .setDisplaySize(t.ring.w * TS, t.ring.h * TS).setDepth(baseY);
        for (const k of keys) this.collisionTiles.add(k);
        this.mapObjects.push(img);   // mecerse con el viento como los del mapa
        this.nodes.push({
          sprite: img, hits: 0, mineHp: wood.hp, mineHpMax: wood.hp, tileKeys: keys, kind: 'tree', tier: wood.tier,
          mapTree: { fullKey: key, w: img.displayWidth, h: img.displayHeight, sx: img.scaleX, sy: img.scaleY, felled: false },
          grove: { idx: t.idx, tiles: t.tiles },
        });
      }
    }

    /** El bosque del claro son ~550 árboles grandes: cada 150 ms se ocultan los que quedan
     *  fuera de la vista (Phaser no descarta imágenes fuera de cámara y se notaba en los FPS). */
    private groveCullMs = 0;
    private cullGrove(delta: number): void {
      if (this.currentMapConfig?.id !== 'hogar') return;
      this.groveCullMs -= delta;
      if (this.groveCullMs > 0) return;
      this.groveCullMs = 150;
      const v = this.cameras.main.worldView, M = 96;
      for (const n of this.nodes) {
        if (!n.grove) continue;
        const i = n.sprite, hw = i.displayWidth / 2;
        i.setVisible(i.x + hw > v.x - M && i.x - hw < v.right + M && i.y > v.y - M && i.y - i.displayHeight < v.bottom + M);
      }
    }

    /** ¿Hay un enemigo persiguiendo al jugador a menos de `px`? (Con pelea encima, el
     *  botón de acción ataca: no se pone a talar el árbol de al lado.) */
    private enemyEngagedWithin(px: number): boolean {
      const p = this.player.getPosition();
      for (const e of this.enemies) {
        if (e.isDead || !(e as any).isChasing) continue;
        const dx = e.sprite.x - p.x, dy = e.sprite.y - p.y;
        if (dx * dx + dy * dy <= px * px) return true;
      }
      return false;
    }

    /** Tala un árbol del mapa: gasta energía, da XP y madera de su tier, deja el tocón y
     *  lo programa para volver a crecer. */
    private fellMapTree(node: HarvestNode): void {
      const m = node.mapTree!, s = node.sprite, TS = GameScene.TILE_SIZE;
      const wood = woodTier(node.tier);
      this.destroyNodeHpBar(node);
      m.felled = true;
      s.setData('felled', true);
      this.reg.chopEnergy?.spend(wood.tier);
      this.reg.gatheringSkills?.addXp('woodcutting', wood.xp + (this.reg.charStats?.currentWoodcuttingExp ?? 0));
      const base = ITEM_CATALOG.find(e => e.name === wood.dropName);
      if (base) {
        const origin = new Phaser.Math.Vector2(s.x, s.y - TS);
        const ps = this.player.getSprite();
        const dir = Math.atan2(origin.y - ps.y, s.x - ps.x);
        this.gridDrops?.spawnDrop(origin.clone(), { ...base, minQty: 1, maxQty: 1 }, origin, dir);
      }
      this.showChopPlate();   // energía y XP ya actualizadas
      this.spawnDebris(s.x, s.y - TS * 0.8, 16, HARVEST_KINDS.tree.debris);
      this.fxShake(120, 0.005);
      this.tweens.killTweensOf(s);
      if (node.grove) {
        // Árbol del claro de Asgard: se va para siempre (sin tocón) y deja libre su hueco.
        this.reg.unlocks?.setFlag(groveFlag(node.grove.idx), 'char');
        for (const k of node.tileKeys) this.collisionTiles.delete(k);
        const ni = this.nodes.indexOf(node);
        if (ni !== -1) this.nodes.splice(ni, 1);
        const oi = this.mapObjects.indexOf(s);
        if (oi !== -1) this.mapObjects.splice(oi, 1);
        if (node.axeHint) { this.tweens.killTweensOf(node.axeHint); node.axeHint.destroy(); node.axeHint = undefined; }
        this.tweens.add({ targets: s, alpha: 0, duration: 260, ease: 'Quad.easeOut', onComplete: () => s.destroy() });
        return;
      }
      this.tweens.add({
        targets: s, alpha: 0, duration: 160, ease: 'Quad.easeOut',
        onComplete: () => {
          if (!s.active) return;
          const stump = stumpKeysFor(m.fullKey).find(k => this.textures.exists(k));
          s.setAngle(0);
          if (stump) { s.setTexture(stump); s.setScale(3); s.setAlpha(1); }   // 3 = escala del mapa
          else { s.setScale(m.sx, m.sy); s.setAlpha(0.25); }
        },
      });
      this.time.delayedCall(TREE_REGROW_MS, () => {
        if (!s.active) return;
        this.tweens.killTweensOf(s);
        s.setTexture(m.fullKey);
        s.setDisplaySize(m.w, m.h);
        s.setAlpha(0);
        this.tweens.add({ targets: s, alpha: 1, duration: 600 });
        node.mineHp = node.mineHpMax;
        m.felled = false;
        s.setData('felled', false);
      });
    }

    /** Enseña (o refresca) la placa de tala bajo el personaje: nivel y XP de Tala + energía. */
    private showChopPlate(): void {
      const energy = this.reg.chopEnergy;
      if (!this.reg.gatheringSkills || !energy) return;
      this.chopPlate ??= new ChopPlate(this, 'axe_hint');
      // Se relee cada frame mientras la placa se ve: así el punto que se recarga avanza.
      this.chopPlate.show(() => {
        const q = this.reg.gatheringSkills.progress('woodcutting');
        return {
          level: q.max ? 'MAX' : `${this.t('GATHER_SKILLS.LEVEL_SHORT')} ${q.level}`,
          xpInto: q.intoLevel, xpNeeded: q.needed,
          energy: energy.current, energyMax: energy.max,
          msToNext: energy.msToNext, regenMs: energy.regenMs,
        };
      });
    }

    /** Aviso sobre un árbol que no se puede talar (falta nivel o energía). Uno cada 700 ms. */
    private chopBlockedAt = 0;
    private showChopBlocked(node: HarvestNode, text: string): void {
      if (this.time.now - this.chopBlockedAt < 700) return;
      this.chopBlockedAt = this.time.now;
      spawnFloatingText(this, node.sprite.x, node.sprite.y - GameScene.TILE_SIZE * 2,
        text, { fontSize: 26, color: '#ffd700', strokeThickness: 6, rise: 40, duration: 1300 });
    }

    private initHarvestNodes(): void {
      const mapId = this.currentMapConfig.id;
      this.initMapTrees();
      if (mapId === 'hogar') { this.initHogarNodes(); this.initAsgardGrove(); return; }
      for (const id of Object.keys(HARVEST_KINDS) as HarvestKindId[]) {
        const kind = HARVEST_KINDS[id];
        // Árboles: ya no se plantan sueltos; se talan los del propio mapa (initMapTrees).
        if (id === 'tree') continue;
        // Gemas: solo si el mapa tiene gemTier Y están desbloqueadas en la ventana de mapa.
        if (id === 'gem' && (!this.harvestTierOf('gem') || !this.reg.mapUpgrades?.gemUnlocked(mapId))) continue;
        if (!this.textures.exists(this.harvestTexture(id))) continue;   // sin sprite → no se genera
        // Menas, gemas y árboles usan máximo + respawn temporizado; el resto se colocan
        // todos de golpe al entrar al mapa.
        const target = id === 'rock' ? this.maxOre() : id === 'gem' ? this.maxGem() : id === 'tree' ? this.maxTree() : kind.count;
        for (let placed = 0, tries = 0; placed < target && tries < 400; tries++) {
          if (this.trySpawnNode(id, kind)) placed++;
        }
      }
      this.scheduleOreRespawn();
      this.scheduleGemRespawn();
    }

    /** Máx. de menas (rocas) a la vez = 1 base + mejora de mapa "Menas máx.". */
    private maxOre(): number {
      if (this.currentMapConfig.id === 'hogar') return GameScene.HOGAR_NODE_SPOTS.rock.length;
      return (this.currentMapConfig.oreBase ?? 1) + (this.reg.mapUpgrades?.extraOre(this.currentMapConfig.id) ?? 0);
    }

    /** Respawn de menas (ms) = base − reducción de la mejora "Respawn de menas" (suelo 5s). */
    private effectiveOreRespawnMs(): number {
      const reduction = this.reg.mapUpgrades?.oreRespawnReductionMs(this.currentMapConfig.id) ?? 0;
      return Math.max(5000, ORE_RESPAWN_MS - reduction);
    }

    private countOreNodes(): number {
      return this.nodes.reduce((n, node) => n + (node.kind === 'rock' ? 1 : 0), 0);
    }

    /** Máx. de gemas a la vez en el mapa (de momento 1, tras desbloquearlas). */
    private maxGem(): number { return 1; }

    private countGemNodes(): number {
      return this.nodes.reduce((n, node) => n + (node.kind === 'gem' ? 1 : 0), 0);
    }

    /** Programa el respawn de gemas: tiempo ALEATORIO entre min y max (mejoras de mapa
     *  los reducen). Solo spawnea si están desbloqueadas y hay hueco bajo el máximo. */
    private scheduleGemRespawn(): void {
      const mapId = this.currentMapConfig.id;
      const mu = this.reg.mapUpgrades;
      if (mapId === 'hogar' || !this.harvestTierOf('gem') || !mu) return;   // mapa sin gemas
      const delay = Phaser.Math.Between(mu.gemRespawnMinMs(mapId), mu.gemRespawnMaxMs(mapId));
      this.time.delayedCall(delay, () => {
        if (mu.gemUnlocked(mapId) && this.countGemNodes() < this.maxGem()) {
          this.trySpawnNode('gem', HARVEST_KINDS['gem']);
        }
        this.scheduleGemRespawn();   // se reprograma con otro tiempo aleatorio
      });
    }

    /** Programa el respawn de menas: cada effectiveOreRespawnMs aparece una nueva si hay
     *  hueco bajo el máximo. Se reprograma sola para reflejar cambios de la mejora. */
    private scheduleOreRespawn(): void {
      this.time.delayedCall(this.effectiveOreRespawnMs(), () => {
        if (this.countOreNodes() < this.maxOre()) this.trySpawnNode('rock', HARVEST_KINDS['rock']);
        this.scheduleOreRespawn();
      });
    }

    /** Máx. de árboles a la vez = 1 base + mejora de mapa "Árboles máx.". */
    private maxTree(): number {
      if (this.currentMapConfig.id === 'hogar') return GameScene.HOGAR_NODE_SPOTS.tree.length;
      return 1 + (this.reg.mapUpgrades?.extraTrees(this.currentMapConfig.id) ?? 0);
    }

    /** Respawn de árboles (ms) = base − mejora "Respawn de árboles" (suelo 5s). */
    private effectiveTreeRespawnMs(): number {
      const reduction = this.reg.mapUpgrades?.treeRespawnReductionMs(this.currentMapConfig.id) ?? 0;
      return Math.max(5000, TREE_RESPAWN_MS - reduction);
    }

    private countTreeNodes(): number {
      return this.nodes.reduce((n, node) => n + (node.kind === 'tree' ? 1 : 0), 0);
    }

    /** Programa el respawn de árboles: cada effectiveTreeRespawnMs aparece uno nuevo si
     *  hay hueco bajo el máximo. Réplica del respawn de menas. */
    private scheduleTreeRespawn(): void {
      this.time.delayedCall(this.effectiveTreeRespawnMs(), () => {
        if (this.countTreeNodes() < this.maxTree()) this.trySpawnNode('tree', HARVEST_KINDS['tree']);
        this.scheduleTreeRespawn();
      });
    }

    private trySpawnNode(id: HarvestKindId, kind: HarvestKind): boolean {
      // Asgard: posiciones fijas → el primer hueco libre de su lista (si un edificio
      // ocupa alguno, se salta). Sin hueco → no spawnea.
      const spots = this.currentMapConfig.id === 'hogar' ? GameScene.HOGAR_NODE_SPOTS[id] : null;
      if (spots) {
        for (const sp of spots) {
          const keys: string[] = [];
          for (let dx = 0; dx < kind.footprintW; dx++)
            for (let dy = 0; dy < kind.footprintH; dy++) keys.push(`${sp.x + dx},${sp.y + dy}`);
          if (keys.some(k => this.collisionTiles.has(k))) continue;   // ocupado (nodo vivo/edificio)
          this.spawnNode(id, kind, sp.x, sp.y, keys, sp.tier);
          return true;
        }
        return false;
      }
      const w = this.currentMap.width;
      const h = this.currentMap.height;
      const TS = GameScene.TILE_SIZE;
      const spawn = this.currentMapConfig.spawnPos ?? { x: 6, y: 6 };
      // tx/ty = esquina superior izquierda de la huella footprintW×footprintH.
      // Si el mapa tiene zona pintada para este recurso, sale dentro de ella.
      const zoneKind: MapZoneKind = id === 'rock' ? 'minerales' : id === 'gem' ? 'gemas' : 'arboles';
      const zt = this.randomZoneTile(zoneKind);
      const tx = zt ? zt.x : Phaser.Math.Between(3, w - kind.footprintW - 2);
      const ty = zt ? zt.y : Phaser.Math.Between(3, h - kind.footprintH - 2);
      if (tx < 0 || ty < 0 || tx + kind.footprintW > w || ty + kind.footprintH > h) return false;
      const cells: [number, number][] = [];
      for (let dx = 0; dx < kind.footprintW; dx++)
        for (let dy = 0; dy < kind.footprintH; dy++) cells.push([tx + dx, ty + dy]);
      const keys = cells.map(([cx, cy]) => `${cx},${cy}`);
      // Todas las tiles deben estar libres y ser pisables
      if (keys.some(k => this.collisionTiles.has(k))) return false;
      if (cells.some(([cx, cy]) => this.gridPhysics.isTileBlocked(cx * TS + TS / 2, cy * TS + TS / 2))) return false;
      // No demasiado cerca del punto de aparición del jugador
      if (Math.abs(tx - spawn.x) < 3 && Math.abs(ty - spawn.y) < 3) return false;
      // Ni pegado a un portal (taparía el paso o su ventana de sello).
      if ((this.currentMapConfig.portals ?? []).some(p =>
        Math.abs(tx - p.tilePos.x) < 4 && Math.abs(ty - p.tilePos.y) < 4)) return false;
      this.spawnNode(id, kind, tx, ty, keys);
      return true;
    }

    private spawnNode(id: HarvestKindId, kind: HarvestKind, tileX: number, tileY: number, tileKeys: string[], tier?: number): void {
      const TS = GameScene.TILE_SIZE;
      // Centrado horizontal sobre la huella; anclado por su base (origin abajo) a la
      // fila inferior, + offsetY para asentar el tronco/base sobre el suelo.
      const baseY = (tileY + kind.footprintH) * TS;   // Y del suelo donde "se apoya"
      const cx = (tileX + kind.footprintW / 2) * TS;
      const cy = baseY + kind.offsetY;
      // Roca/gema → sprite del tier del mapa; árbol → su textura fija.
      const sprite = this.add.image(cx, cy, this.harvestTexture(id, tier));
      sprite.setOrigin(0.5, 1);
      sprite.setScale(this.harvestScale(id, tier));
      // Depth por Y (como el jugador, que usa depth = su Y de pies): si el jugador está
      // por encima (más al norte) que la base del recurso, el recurso lo tapa (copa del
      // árbol); si está por debajo, el jugador pasa por delante.
      sprite.setDepth(baseY);
      for (const k of tileKeys) this.collisionTiles.add(k);   // bloquea su huella
      // Sombra de elipse bajo la base (como los edificios), solo en tiers que la piden.
      let shadow: Phaser.GameObjects.Ellipse | undefined;
      if (this.harvestTierOf(id, tier)?.shadow) {
        shadow = this.add.ellipse(cx, cy - sprite.displayHeight * 0.08,
          sprite.displayWidth * 0.95, sprite.displayHeight * 0.35, 0x000000, 0.28);
        shadow.setDepth(1.9);   // sobre el suelo, bajo todo lo que se ordena por Y
      }
      // El recurso nace con la vida de su tier (menas, gemas y árboles); cada golpe le
      // resta la fuerza del jugador (minado/tala).
      const mineHp = this.harvestTierOf(id, tier)?.mineHp ?? 20;
      this.nodes.push({ sprite, hits: 0, mineHp, mineHpMax: mineHp, tileKeys, kind: id, tier, shadow });
    }

    /** Herramienta de la categoría dada equipada en su slot de recolección, o null. */
    private equippedTool(category: string, slotId: string): InventoryItem | null {
      const item = this.reg.gathering?.slots.find(s => s.id === slotId)?.item ?? null;
      return item && item.category === category ? item : null;
    }

    /** Recurso más cercano en rango y en la dirección de mirada cuya herramienta esté
     *  equipada. Define el contexto/capa de herramienta y el objetivo del golpe. */
    private nearestHarvestable(): HarvestNode | null {
      return this.nearestNode(true);
    }

    /** Recurso más cercano en rango y dirección de mirada. `withTool` true = solo los
     *  recolectables (herramienta equipada); false = solo aquellos cuya herramienta
     *  FALTA (para avisar "need <tool>" al golpearlos sin ella). */
    private nearestNode(withTool: boolean): HarvestNode | null {
      if (this.nodes.length === 0) return null;
      const pos = this.player.getPosition();
      const vec = this.dirVector(this.player.getDirection());
      const RANGE = GameScene.TILE_SIZE * 2.5;   // huella 2×2: alcance algo mayor
      let nearest: HarvestNode | null = null;
      let nearestDist = Infinity;
      const TS = GameScene.TILE_SIZE;
      const tool: Partial<Record<HarvestKindId, boolean>> = {};
      let engaged: boolean | undefined;   // se calcula una vez, solo si hay árboles del mapa a tiro
      for (const node of this.nodes) {
        const kind = HARVEST_KINDS[node.kind];
        const hasTool = tool[node.kind] ??= !!this.equippedTool(kind.toolCategory, kind.toolSlotId);
        if (hasTool !== withTool) continue;
        let dx = node.sprite.x - pos.x, dy: number, dist: number;
        if (node.mapTree) {
          // Árbol del mapa: su tronco ocupa una franja de 1 casilla de alto justo sobre la
          // base, de 1/4 del ancho del dibujo a cada lado. Hay que estar pegado a ella.
          if (node.mapTree.felled) continue;
          if (node.grove) {
            // Árbol del claro: su tronco son casillas del anillo (en los lados, en columna).
            // Distancia a la más cercana.
            let best = Infinity, bdx = 0, bdy = 0;
            for (const t of node.grove.tiles) {
              const tx = t.x * TS + TS / 2 - pos.x, ty = t.y * TS + TS / 2 - pos.y;
              const d = Math.hypot(tx, ty);
              if (d < best) { best = d; bdx = tx; bdy = ty; }
            }
            if (best > TS * 1.6) continue;
            if (engaged ??= this.enemyEngagedWithin(TS * 5)) continue;
            dx = bdx; dy = bdy; dist = Math.max(0.01, best - TS * 0.5);
            if ((dx * vec.x + dy * vec.y) <= 0) continue;
            if (dist < nearestDist) { nearestDist = dist; nearest = node; }
            continue;
          }
          dy = node.sprite.y - TS * 0.5 - pos.y;
          if (Math.abs(dx) > TS * 6 || Math.abs(dy) > TS * 3) continue;
          const gap = Math.max(0, Math.abs(dx) - node.mapTree.w / 4);
          dist = Math.sqrt(gap * gap + dy * dy);
          if (dist > TS * 1.5) continue;
          if (engaged ??= this.enemyEngagedWithin(TS * 5)) continue;   // en pelea manda el ataque
          if (dist === 0) dist = 0.01;
        } else {
          // Punto de interacción = centro de la huella en el suelo (no la copa del árbol)
          const baseY = node.sprite.y - kind.offsetY - (kind.footprintH / 2) * TS;
          dy = baseY - pos.y;
          dist = Math.sqrt(dx * dx + dy * dy);
        }
        if (dist > RANGE || dist === 0) continue;
        if ((dx * vec.x + dy * vec.y) <= 0) continue;   // no está en la dirección de mirada
        if (dist < nearestDist) { nearestDist = dist; nearest = node; }
      }
      return nearest;
    }

    /** Aviso flotante "need pickaxe"/"need axe" sobre un recurso golpeado sin su
     *  herramienta (estilo del número de daño de enemigos, en rojo). */
    private showNeedToolText(node: HarvestNode): void {
      const kind = HARVEST_KINDS[node.kind];
      spawnFloatingText(this,
        node.sprite.x + Phaser.Math.Between(-20, 20),
        node.sprite.y - GameScene.TILE_SIZE * 1.8,   // bien por encima del recurso
        this.t(kind.toolSlotId === 'axe' ? 'CHOP.NEED_AXE' : 'CHOP.NEED_PICKAXE'),
        { fontSize: 32, color: '#ffd700', strokeThickness: 7, rise: 45, duration: 1300 });
    }

    /** Eficiencia de minado del personaje (stat derivado): floor(DEX/5) + pico + talento.
     *  Cuanta más, más golpes acierta contra menas duras (tiers altos piden más). */
    private playerMiningEfficiency(): number {
      return this.reg.charStats?.currentMiningEfficiency ?? 0;
    }

    /** Eficiencia del personaje para un recurso: tala (hacha) para árboles, minería
     *  (pico) para menas/gemas. */
    private playerHarvestEfficiency(kind: HarvestKindId): number {
      return kind === 'tree'
        ? (this.reg.charStats?.currentWoodcuttingEfficiency ?? 0)
        : this.playerMiningEfficiency();
    }

    /** Nº de unidades que suelta un recurso según el ratio de eficiencia (jugador/requerida):
     *  floor(ratio) garantizadas + 1 más con prob. = parte decimal (mín. 1). reqEff 0 → 1. */
    private efficiencyDropCount(playerEff: number, reqEff: number): number {
      if (reqEff <= 0) return 1;
      const ratio = playerEff / reqEff;
      const floor = Math.floor(ratio);
      const extra = Math.random() < (ratio - floor) ? 1 : 0;
      return Math.max(1, floor + extra);
    }

    /** Fuerza de minado: daño por golpe acertado a la vida de la mena (stat derivado). */
    private playerMiningPower(): number {
      return this.reg.charStats?.currentMiningPower ?? 0;
    }

    /** Fuerza del personaje para un recurso: tala (hacha) para árboles, minería (pico)
     *  para menas/gemas. Daño por golpe acertado a la vida del recurso. */
    private playerHarvestPower(kind: HarvestKindId): number {
      return kind === 'tree'
        ? (this.reg.charStats?.currentWoodcuttingPower ?? 0)
        : this.playerMiningPower();
    }

    /** Número de daño flotante sobre una mena al picarla (como el daño a enemigos). */
    private showMiningDamage(node: HarvestNode, amount: number): void {
      spawnFloatingText(this,
        node.sprite.x + Phaser.Math.Between(-18, 18), node.sprite.y - GameScene.TILE_SIZE * 1.2,
        `-${amount}`, { fontSize: 24, color: '#ffe08a', strokeThickness: 5, rise: 36, duration: 800 });
    }

    /** Barra de vida del recurso: se crea de forma perezosa cuando el recurso baja del
     *  100% de vida y permanece visible (actualizándose con cada golpe) hasta que se
     *  recolecta. A vida completa no existe/no se ve. */
    private showNodeHpBar(node: HarvestNode): void {
      const s = node.sprite;
      const W = Math.max(72, s.displayWidth * 0.9);
      const H = 14;
      const x = s.x;
      const y = s.getTopCenter().y - 24;   // un poco por encima del recurso

      if (!node.hpBarTrack || !node.hpBarFill) {
        node.hpBarTrack = this.add.rectangle(x, y, W, H, 0x21130e, 0.9)
          .setOrigin(0.5, 0.5).setStrokeStyle(3, 0x3a2c20).setDepth(4800);
        node.hpBarFill = this.add.rectangle(x - W / 2 + 2, y, W - 4, H - 4, 0xc0392b)
          .setOrigin(0, 0.5).setDepth(4801);
      }

      const pct = Phaser.Math.Clamp((node.mineHp ?? 0) / (node.mineHpMax || 1), 0, 1);
      node.hpBarFill.setSize((W - 4) * pct, H - 4);
    }

    /** Destruye la barra de vida (al recolectar el recurso). */
    private destroyNodeHpBar(node: HarvestNode): void {
      node.hpBarTrack?.destroy();
      node.hpBarFill?.destroy();
      node.hpBarTrack = undefined;
      node.hpBarFill  = undefined;
    }

    /** Texto flotante "MISS" sobre una mena cuando el golpe falla por falta de eficiencia. */
    private showMissText(node: HarvestNode): void {
      spawnFloatingText(this,
        node.sprite.x + Phaser.Math.Between(-18, 18), node.sprite.y - GameScene.TILE_SIZE * 1.2,
        'MISS', { fontSize: 26, color: '#d8d8d8', rise: 40, duration: 900 });
    }

    private harvestNode(node: HarvestNode): void {
      const kind = HARVEST_KINDS[node.kind];
      // Tala: cada tipo de árbol pide un nivel de Tala, y talarlo gasta energía.
      if (node.kind === 'tree') {
        const wood = woodTier(node.tier);
        const level = this.reg.gatheringSkills?.progress('woodcutting').level ?? 1;
        if (level < wood.level) { this.showChopBlocked(node, this.t('CHOP.NEED_LEVEL', { level: wood.level })); return; }
        const energy = this.reg.chopEnergy;
        if (energy && energy.current <= 0) {
          const secs = Math.ceil(energy.msToNext / 1000);
          const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
          this.showChopBlocked(node, this.t('CHOP.NO_ENERGY', { time }));
          this.showChopPlate();
          return;
        }
        this.showChopPlate();
      }
      // Actividad AFK: lo último golpeado manda (minando una roca / talando un árbol).
      this.reg.activity?.set(kind.skill === 'woodcutting' ? 'chopping' : 'mining');

      // Eficiencia (minería o tala): el golpe acierta con prob = eficiencia del jugador /
      // eficiencia requerida del recurso. Un fallo muestra "MISS" y NO cuenta para
      // destruirlo. reqEff 0 → siempre acierta.
      {
        const reqEff = this.harvestTierOf(node.kind, node.tier)?.efficiency ?? 0;
        if (reqEff > 0 && Math.random() > Math.min(1, this.playerHarvestEfficiency(node.kind) / reqEff)) {
          this.showMissText(node);
          // El pico rebota sin hacer mella (los árboles fallan en silencio)
          if (kind.skill === 'mining') this.reg.audio?.play('pick_miss', 1, 0.94 + Math.random() * 0.12);
          return;
        }
      }

      const s = node.sprite;
      const baseScale = this.harvestScale(node.kind, node.tier);   // escala real del tier, no la global
      // Los árboles del mapa tienen su propia escala (la del dibujo en el .tmj).
      const bsx = node.mapTree?.sx ?? baseScale, bsy = node.mapTree?.sy ?? baseScale;

      // Golpe acertado: resta la fuerza (minado/tala) a la vida del recurso y muestra el
      // número de daño. Mismo modelo para menas, gemas y árboles.
      const dmg = Math.max(1, this.playerHarvestPower(node.kind));
      node.mineHp = (node.mineHp ?? 0) - dmg;
      this.showMiningDamage(node, dmg);
      const destroyed = node.mineHp <= 0;

      // Barra de vida: aparece solo al hacer daño y se actualiza con cada golpe.
      if (!destroyed) this.showNodeHpBar(node);

      // Flash blanco de impacto
      s.setTintFill(0xffffff);
      this.time.delayedCall(70, () => { if (s.active) s.clearTint(); });

      // Sacudida + aplastado breve
      this.tweens.killTweensOf(s);
      const baseX = s.x;
      this.tweens.add({
        targets: s, scaleX: bsx * 1.1, scaleY: bsy * 0.88, duration: 60, yoyo: true, ease: 'Quad.easeOut',
        onComplete: () => { if (s.active && !node.mapTree?.felled) { s.setScale(bsx, bsy); s.x = baseX; } },
      });
      this.tweens.add({
        targets: s, x: baseX + Phaser.Math.Between(-5, 5), duration: 40, yoyo: true, repeat: 2,
        onComplete: () => { if (s.active) s.x = baseX; },
      });

      // Chispa + escombros + temblor de cámara (en el punto de impacto, no en la copa)
      const impactY = s.y - GameScene.TILE_SIZE * 0.8;
      this.spawnImpactSpark(s.x, impactY);
      this.spawnDebris(s.x, impactY, 8, kind.debris);
      this.fxShake(70, 0.0035);
      // Golpe acertado: madera → hacha; roca/mena → esquirla; gema → ping cristalino. Tono ±6%.
      const sfx = node.kind === 'tree' ? 'chop' : node.kind === 'gem' ? 'pick_gem' : 'pick';
      this.reg.audio?.play(sfx, 1, 0.94 + Math.random() * 0.12);

      if (destroyed) this.destroyNode(node);
    }

    /** Distancia (en casillas) a la que aparece el hacha sobre un árbol talable. */
    private static readonly AXE_HINT_RANGE = 4;

    /** Hacha flotando sobre cada árbol talable mientras el jugador está cerca. Aparece y
     *  se va con un fundido; mientras se ve, sube y baja. */
    private updateAxeHints(): void {
      if (!this.player || !this.textures.exists('axe_hint')) return;
      const TS = GameScene.TILE_SIZE;
      const p = this.player.getPosition();
      const range = GameScene.AXE_HINT_RANGE * TS;
      for (const node of this.nodes) {
        if (node.kind !== 'tree' || node.mapTree || !node.sprite.active) continue;
        const s = node.sprite;
        const near = Phaser.Math.Distance.Between(p.x, p.y, s.x, s.y - TS / 2) <= range;
        let hint = node.axeHint;
        if (near && !hint) {
          const y = s.y - s.displayHeight + TS * 0.1;
          hint = node.axeHint = this.add.image(s.x, y, 'axe_hint').setOrigin(0.5, 1)
            .setScale(TS * 2 / 32).setDepth(s.depth + 100000).setAlpha(0);
          this.tweens.add({ targets: hint, y: y - TS * 0.2, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        }
        if (!hint) continue;
        const target = near ? 1 : 0;
        if (hint.getData('target') !== target) {
          hint.setData('target', target);
          this.tweens.add({ targets: hint, alpha: target, duration: 200 });
        }
      }
    }

    private destroyNode(node: HarvestNode): void {
      if (node.mapTree) { this.fellMapTree(node); return; }
      if (node.kind === 'tree') this.reg.chopEnergy?.spend(node.tier ?? 1);   // árbol plantado (Asgard)
      const idx = this.nodes.indexOf(node);
      if (idx !== -1) this.nodes.splice(idx, 1);
      if (node.axeHint) { this.tweens.killTweensOf(node.axeHint); node.axeHint.destroy(); node.axeHint = undefined; }
      if (node.hogarSpot !== undefined) this.onHogarNodeDestroyed(node.kind, node.hogarSpot);
      this.destroyNodeHpBar(node);
      for (const k of node.tileKeys) this.collisionTiles.delete(k);   // libera la huella

      const kind = HARVEST_KINDS[node.kind];
      // Progresión de la skill de recolección (minería / tala): XP al recolectar.
      // En minería, el atributo "exp mining" suma XP extra por mena.
      const bonusXp = kind.skill === 'mining'      ? (this.reg.charStats?.currentMiningExp ?? 0)
                    : kind.skill === 'woodcutting' ? (this.reg.charStats?.currentWoodcuttingExp ?? 0)
                    : 0;
      this.reg.gatheringSkills?.addXp(kind.skill, (node.kind === 'tree' ? woodTier(node.tier).xp : kind.xp) + bonusXp);
      if (node.kind === 'tree') this.showChopPlate();
      const s = node.sprite;
      // Suelta el recurso del nodo (árbol → madera; roca/gema → item del tier del mapa).
      if (kind.drop) {
        const dropName = this.harvestTierOf(node.kind, node.tier)?.dropName ?? kind.drop.name;
        const base = ITEM_CATALOG.find(e => e.name === dropName);
        if (base) {
          // Talentos de minería multiplican el botín de las rocas: mult = 1 + suma de
          // miningDrop (base 1 sin gema → ×2). Solo aplica a la skill 'mining'.
          const dropMult = kind.skill === 'mining'
            ? 1 + (this.reg.talent?.getBonus().miningDrop ?? 0)
            : 1;
          // Multi-drop por eficiencia: ratio = eficiencia del jugador (minería o tala) /
          // eficiencia del recurso. Suelta floor(ratio) garantizados + 1 más con prob. =
          // la parte decimal (mín. 1). Ej.: ratio 2.5 → 2 + 50% de soltar una 3ª.
          const reqEff = this.harvestTierOf(node.kind, node.tier)?.efficiency ?? 0;
          const effQty = this.efficiencyDropCount(this.playerHarvestEfficiency(node.kind), reqEff);
          const qty = Phaser.Math.Between(kind.drop.min, kind.drop.max) * effQty * dropMult;
          const baseY = s.y - GameScene.TILE_SIZE;
          const origin = new Phaser.Math.Vector2(s.x, baseY);
          // Cada unidad sale DISPARADA desde el nodo en un abanico de 180° por delante del
          // jugador (dirección jugador → nodo): cae lejos de él, así se ve salir y no se
          // autorrecoge al instante pisándola.
          const ps = this.player.getSprite();
          const dir = Math.atan2(baseY - ps.y, s.x - ps.x);
          for (let i = 0; i < qty; i++) {
            const loot = { ...base, minQty: 1, maxQty: 1 };
            this.gridDrops?.spawnDrop(origin.clone(), loot, origin, dir);
          }
        }
      }
      this.spawnDebris(s.x, s.y - GameScene.TILE_SIZE * 0.8, 16, kind.debris);   // estallido mayor
      this.fxShake(120, 0.005);
      this.tweens.killTweensOf(s);
      const baseScale = this.harvestScale(node.kind, node.tier);
      this.tweens.add({
        targets: s, scaleX: baseScale * 1.2, scaleY: baseScale * 1.2, alpha: 0, duration: 220, ease: 'Quad.easeOut',
        onComplete: () => s.destroy(),
      });
      const sh = node.shadow;
      if (sh) this.tweens.add({ targets: sh, alpha: 0, duration: 220, onComplete: () => sh.destroy() });
    }

    /** Pequeño destello blanco que se expande y desvanece en el punto de impacto. */
    private spawnImpactSpark(x: number, y: number): void {
      const spark = this.add.circle(x, y, 8, 0xffffff, 0.9);
      spark.setDepth(6000);
      this.tweens.add({
        targets: spark, scale: 3, alpha: 0, duration: 220, ease: 'Quad.easeOut',
        onComplete: () => spark.destroy(),
      });
    }

    /** Trozos (piedra/madera/hojas) saliendo despedidos en arco y desvaneciéndose. */
    private spawnDebris(x: number, y: number, count: number, colors: number[]): void {
      for (let i = 0; i < count; i++) {
        const size = Phaser.Math.Between(4, 8);
        const chip = this.add.rectangle(x, y, size, size, colors[i % colors.length]);
        chip.setDepth(6000);
        const ang  = Phaser.Math.FloatBetween(-Math.PI, 0);   // hacia arriba
        const dist = Phaser.Math.Between(28, 70);
        this.tweens.add({
          targets: chip,
          x: x + Math.cos(ang) * dist,
          y: y + Math.sin(ang) * dist + 22,   // cae un poco al final
          angle: Phaser.Math.Between(-180, 180),
          alpha: 0,
          duration: Phaser.Math.Between(300, 520),
          ease: 'Quad.easeOut',
          onComplete: () => chip.destroy(),
        });
      }
    }

    /** Vector unitario de la dirección de mirada del jugador. */
    private dirVector(dir: Direction): { x: number; y: number } {
      const D = 1 / Math.sqrt(2);
      switch (dir) {
        case Direction.UP:         return { x: 0,  y: -1 };
        case Direction.DOWN:       return { x: 0,  y: 1 };
        case Direction.LEFT:       return { x: -1, y: 0 };
        case Direction.RIGHT:      return { x: 1,  y: 0 };
        case Direction.UP_LEFT:    return { x: -D, y: -D };
        case Direction.UP_RIGHT:   return { x: D,  y: -D };
        case Direction.DOWN_LEFT:  return { x: -D, y: D };
        case Direction.DOWN_RIGHT: return { x: D,  y: D };
        default:                   return { x: 0,  y: 1 };
      }
    }

    // Ataque básico a distancia (bastón equipado): dispara una bola de fuego al
    // enemigo más cercano usando el daño MÁGICO. NO consume maná (no pasa por
    // executeSkill): es el golpe normal, solo que a distancia.
    private rangedStrike(): void {
      const cfg = SKILL_REGISTRY['fireball'];
      const target = this.findNearestEnemy(cfg.range * 3);
      const ts = this.attackTimeScale();
      this.player.playerAttack(true, ts);   // bastón → estocada (thrust), sincroniza con su capa
      // Sin objetivo: la estocada se lanza igual (que el botón no se sienta muerto),
      // solo que al aire y sin proyectil.
      if (!target) return;
      // El proyectil sale al ~60% de la animación de ataque.
      const anim  = this.player.getSprite().anims.currentAnim;
      const delay = anim ? Math.round(anim.duration * 0.6 / ts) : 250;
      this.time.delayedCall(delay, () => {
        if (this.reg.playerBridge?.isDead || target.isDead) return;
        const { dmg, isCrit } = this.rollAttack(this.playerMagicDamage);
        this.launchProjectile(cfg, dmg, target, { basic: true, crit: isCrit });
        if (isCrit) this.critFeedback();
      });
    }

    /** Combo del golpe básico: paso actual (0..COMBO_HITS-1) y hasta cuándo se mantiene. */
    private comboStep = 0;
    private comboExpiresAt = 0;
    private static readonly COMBO_HITS = 3;
    /** Margen tras acabar un tajo para encadenar el siguiente sin perder el combo. */
    private static readonly COMBO_GRACE_MS = 450;
    /** Remate (3er golpe): daño ×1,5 y animación un 15% más lenta (más peso). */
    private static readonly COMBO_FINISHER_MULT = 1.5;
    private static readonly COMBO_FINISHER_SLOW = 0.85;

    /** Remate del combo que conecta (sin crítico): hit-stop corto + temblor medio. */
    private finisherFeedback(): void {
      this.scene.pause();
      setTimeout(() => {
        this.scene.resume();
        this.fxShake(80, 0.0026);
      }, 40);
    }

    // Hit-stop + sacudida de cámara: pausa real de la escena un instante.
    // setTimeout (no this.time): el reloj de la escena queda congelado.
    private critFeedback(): void {
      this.scene.pause();
      setTimeout(() => {
        this.scene.resume();
        this.fxShake(100, 0.0035);
      }, 60);
    }

    // Efectos de pantalla (temblor/destello) respetando el ajuste "screenShake": si el
    // jugador lo desactiva (partidas AFK largas), no hay sacudidas ni flashes.
    private fxShake(duration: number, intensity: number): void {
      if (this.reg.gameSettings?.screenShake ?? true) this.cameras.main.shake(duration, intensity);
    }
    private fxFlash(duration: number, r: number, g: number, b: number): void {
      if (this.reg.gameSettings?.screenShake ?? true) this.cameras.main.flash(duration, r, g, b);
    }

    /** Daño de una habilidad de potencia «base»: % (skillDamagePercent) del daño físico o
     *  mágico del personaje según la escuela de su nodo (mágico por defecto). */
    private skillDamageFor(abilityId: string, base: number): number {
      if (!base || base <= 0) return base;
      if (this.reg.admin?.oneShot) return 1000;
      const node = this.reg.talent?.nodes.find(n => n.effect?.ability === abilityId);
      const physical = (node?.effect?.school ?? 'magic') === 'physical';
      const weapon = physical ? this.playerDamage : this.playerMagicDamage;
      return Math.max(1, Math.floor((weapon || 10) * skillDamagePercent(base) / 100));
    }

    private rollAttack(baseDamage = this.playerDamage): { dmg: number; isCrit: boolean } {
      // Modo admin con «Golpe de 1000»: golpe fijo (para testear sin grindear stats).
      if (this.reg.admin?.oneShot) return { dmg: 1000, isCrit: false };
      const critChance = this.reg.charStats?.currentCritChance ?? 10;
      const isCrit     = Math.random() * 100 < critChance;
      const critMult   = isCrit ? (this.reg.charStats?.currentCritDamage ?? 150) / 100 : 1;
      // Varianza ±15%: que los golpes no peguen siempre el mismo número exacto.
      const variance = rollDamageVariance();
      return { dmg: Math.floor(baseDamage * variance * critMult), isCrit };
    }

    /** Multiplicador de velocidad del golpe básico (animación + momento del daño):
     *  1 + velocidad de ataque/100 (stat derivado de DEX + equipo + buffs). */
    private attackTimeScale(): number {
      return 1 + (this.reg.charStats?.currentAttackSpeed ?? 0) / 100;
    }

    /** Línea de visión: muestrea el segmento cada medio tile; un tile con colisión la
     *  corta. La usan el bastón y las skills para no apuntar a través de muros. */
    private hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
      const step  = GameScene.TILE_SIZE / 2;
      const dist  = Phaser.Math.Distance.Between(x1, y1, x2, y2);
      const steps = Math.floor(dist / step);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        if (this.gridPhysics.isTileBlocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
      }
      return true;
    }

    private flashPlayer() {
      const sprite = this.player.getSprite();
      sprite.setTint(0xff4444);
      this.time.delayedCall(150, () => sprite.clearTint());
    }

    private showPlayerImmune(): void {
      const sprite = this.player.getSprite();
      spawnFloatingText(this,
        sprite.x + Phaser.Math.Between(-20, 20), sprite.y - sprite.displayHeight * 0.5,
        'IMMUNE', { fontSize: 22, color: '#f0a020', strokeThickness: 5 });
    }

    private showPlayerMiss(): void {
      const sprite = this.player.getSprite();
      spawnFloatingText(this,
        sprite.x + Phaser.Math.Between(-20, 20), sprite.y - sprite.displayHeight * 0.5,
        'EVADE', { fontSize: 24, color: '#1abc9c', strokeThickness: 5 });
    }

    private showPlayerDamage(amount: number, isCrit = false): void {
      const sprite = this.player.getSprite();
      spawnFloatingText(this,
        sprite.x + Phaser.Math.Between(-20, 20), sprite.y - sprite.displayHeight * 0.5,
        isCrit ? `-${amount}!` : `-${amount}`, {
          fontSize:        isCrit ? 36 : 28,
          color:           isCrit ? '#ff8800' : '#ff4444',   // crítico en naranja y más grande
          strokeThickness: isCrit ? 7 : 6,
        });
    }

    // Empujón corto del jugador alejándose del enemigo que ha hecho crítico.
    // El movimiento del jugador es por píxeles (no snap a rejilla), así que un
    // tween directo del sprite es seguro; se frena si el destino choca con tile.
    private knockbackPlayer(fromX: number, fromY: number): void {
      const sprite = this.player.getSprite();
      const dx = sprite.x - fromX;
      const dy = sprite.y - fromY;
      const d  = Math.sqrt(dx * dx + dy * dy) || 1;
      const push = 26;
      const nx = sprite.x + (dx / d) * push;
      const ny = sprite.y + (dy / d) * push;
      if (this.gridPhysics.isTileBlocked(nx, ny)) return;

      this.tweens.killTweensOf(sprite);
      this.tweens.add({
        targets: sprite,
        x: nx, y: ny,
        duration: 110,
        ease: 'Power2',
      });
    }

    // ── Ambiente vivo (ambient-fx.ts) ────────────────────────────────────────────

    /** Le cuenta a AmbientFx cómo es el mapa: agua, copas de árbol, matas, luces… */
    private initAmbient(): void {
      // Bajo tierra no hay cielo: ni día/noche, ni clima, ni pájaros o mariposas.
      if (biomeOf(this.currentMapConfig) === 'cave') return;
      const TS = GameScene.TILE_SIZE;
      const map = this.currentMap;
      const W = map.width, H = map.height;

      // Agua: casillas azuladas según el color del suelo que ya se calculó para el minimapa.
      const water = new Uint8Array(W * H);
      const terrain = (this.registry.get(MINIMAP_DATA_KEY) as MinimapData | undefined)?.terrain;
      if (terrain && terrain.cols === W && terrain.rows === H) {
        for (let i = 0; i < W * H; i++) {
          const c = terrain.data[i];
          if (!c) continue;
          const r = (c >>> 16) & 255, g = (c >>> 8) & 255, b = c & 255;
          if (b > r + 30 && b > g - 12) water[i] = 1;
        }
      }
      const isWater = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && water[y * W + x] === 1;
      const waterInner: { x: number; y: number }[] = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        if (!water[y * W + x]) continue;
        let all = true;
        for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1 && all; dx++) if (!water[(y + dy) * W + x + dx]) all = false;
        if (all) waterInner.push({ x, y });
      }

      // Copas de árbol pintadas (tileset Trees_rocks, mitad de arriba = árboles y arbustos)
      // y matas/flores de decorado (tileset Details).
      const canopy: { x: number; y: number }[] = [];
      const grass = new Set<string>();
      for (const ld of map.layers) {
        if (!ld.tilemapLayer) continue;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const tile = ld.data[y]?.[x];
          if (!tile || tile.index < 0) continue;
          const ts = this.tilesetForIndex(tile.index);
          if (!ts) continue;
          if (ts.name === 'Details') grass.add(`${x},${y}`);
          else if (ts.name === 'Trees_rocks') {
            const local = tile.index - ts.firstgid;
            const row = Math.floor(local / Math.max(1, ts.columns));
            if (row * ts.tileHeight < 150) canopy.push({ x: x * TS + TS / 2, y: y * TS + TS / 2 });
          }
        }
      }

      const objKey = (o: Phaser.GameObjects.Image) => o.texture.key;
      const treeObjs = this.mapObjects.filter(o => /tree|bush|oak|pine/i.test(objKey(o)) && !/broken|stump/i.test(objKey(o)));
      const flowerObjs = this.mapObjects.filter(o => /flower|grass|plant/i.test(objKey(o)));
      const houseObjs = this.mapObjects.filter(o => /building_/i.test(objKey(o)));
      // Las flores/matas sueltas de la capa «Objetos» también cuentan como hierba
      // (atraen mariposas y crujen al pisarlas), con un poco de margen alrededor.
      for (const o of [...flowerObjs, ...treeObjs.filter(b => /bush/i.test(objKey(b)))]) {
        const tx = Math.floor(o.x / TS), ty = Math.floor((o.y - 1) / TS);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) grass.add(`${tx + dx},${ty + dy}`);
      }

      const host: AmbientHost = {
        tile: TS,
        mapWpx: W * TS,
        mapHpx: H * TS,
        dayNight: () => this.reg.gameSettings?.dayNight ?? false,
        desert: biomeOf(this.currentMapConfig) === 'desert',
        waterInner,
        isWater,
        isBlocked: (x, y) => this.collisionTiles.has(`${x},${y}`),
        canopy,
        grass,
        playerFeet: () => this.player.getPosition(),
        swayers: () => [
          ...this.nodes.filter(n => n.kind === 'tree' && !n.mapTree && n.sprite.active).map(n => ({ img: n.sprite, amp: 1.1, leaves: true })),
          ...treeObjs.filter(img => !img.getData('felled')).map(img => ({ img, amp: 1, leaves: true })),
          ...(this.surround?.trees ?? []).map(img => ({ img, amp: 1, leaves: true })),
          ...flowerObjs.map(img => ({ img, amp: 3 })),
          ...(this.farmPlots?.plants() ?? []).map(img => ({ img, amp: 3 })),
        ],
        shinies: () => [
          ...this.nodes.filter(n => n.kind !== 'tree' && n.sprite.active).map(n => n.sprite),
          ...this.activeChests.filter(c => c.sprite.active).map(c => c.sprite),
        ],
        lights: () => this.ambientLights(houseObjs),
        // Pluma que suelta una bandada al espantarse: sale despedida desde el pájaro igual
        // que el botín de un enemigo al morir (mismo spawnDrop, mismo salto y recogida).
        dropFeather: (x, y) => {
          const loot = ITEM_CATALOG.find(e => e.name === 'Pluma');
          if (!this.gridDrops || !loot) return;
          const from = new Phaser.Math.Vector2(x, y);
          this.gridDrops.spawnDrop(from.clone(), loot, from);
        },
      };
      this.ambient = new AmbientFx(this, host);
      // Clima forzado desde admin › Clima (BehaviorSubject: aplica también el actual al entrar)
      this.weatherSub?.unsubscribe();
      this.weatherSub = this.reg.summon?.weather$.subscribe(k => this.ambient?.setWeather(k)) ?? null;
      // Depuración desde consola: scene.ambient.setRain(1)
    }

    /** Luces del mapa: fuegos de forja/fundición encendidos, farolillos de los edificios
     *  y ventanas de las casas del mapa (estas solo de noche). */
    private ambientLights(houses: Phaser.GameObjects.Image[]): AmbientLight[] {
      const out: AmbientLight[] = [];
      const TS = GameScene.TILE_SIZE;
      for (const pb of this.placedBuildings) {
        const s = pb.sprite;
        if (!s.active || pb.building.type === 'fence' || pb.building.type === 'farmland' || pb.chestEntry) continue;
        const def = this.reg.cityBuild?.def(pb.building.type);
        const lit = !!def?.litAnimKey && s.anims?.isPlaying && s.anims.currentAnim?.key === def.litAnimKey;
        const w = s.displayWidth, h = s.displayHeight;
        if (lit && pb.building.type === 'forge') {
          out.push({ x: s.x - w * 0.08, y: s.y + h * 0.1, r: TS * 3.2, color: 0xff9a3c, strength: 0.55, fire: true,
                     sparks: { x: s.x - w * 0.08, y: s.y - h * 0.38 } });
        } else if (lit) {
          out.push({ x: s.x, y: s.y, r: TS * 2.8, color: 0xff9a3c, strength: 0.5, fire: true,
                     sparks: { x: s.x, y: s.y - h * 0.42 } });
        } else {
          out.push({ x: s.x, y: s.y + h * 0.2, r: TS * 1.8, color: 0xffc27a, strength: 0.32 });
        }
      }
      for (const o of houses) {
        if (!o.active) continue;
        out.push({ x: o.x, y: o.y - o.displayHeight * 0.3, r: o.displayWidth * 0.55, color: 0xffb860, strength: 0.42 });
      }
      return out;
    }

    /** Admin → Objetos → Animales: suelta un animal de granja junto al jugador, paseando
     *  por un recuadro de casillas libres a su alrededor (ya no salen solos en Asgard). */
    private summonAnimal(id: string): void {
      const p = this.player.getPosition();
      const cx = Math.floor(p.x / GameScene.TILE_SIZE), cy = Math.floor(p.y / GameScene.TILE_SIZE);
      const W = this.currentMap.width, H = this.currentMap.height;
      const area = new Set<string>();
      const free: { x: number; y: number }[] = [];
      for (let y = Math.max(1, cy - 6); y <= Math.min(H - 2, cy + 6); y++) {
        for (let x = Math.max(1, cx - 8); x <= Math.min(W - 2, cx + 8); x++) {
          const k = `${x},${y}`;
          area.add(k);
          if (!this.collisionTiles.has(k) && Math.hypot(x - cx, y - cy) >= 2) free.push({ x, y });
        }
      }
      if (!free.length) return;
      free.sort((m, n) => Math.hypot(m.x - cx, m.y - cy) - Math.hypot(n.x - cx, n.y - cy));
      const start = free[Phaser.Math.Between(0, Math.min(free.length, 12) - 1)];
      const animal = createFarmAnimal(this, id, start, area, this.collisionTiles);
      if (animal) this.farmAnimals.push(animal);
    }

    private initMapStatsTimers() {
      // Actualiza el conteo de enemigos activos cada 500ms
      this.time.addEvent({
        delay: 500,
        loop: true,
        callback: () => this.reg.mapStats?.updateActive(this.enemies.map(e => e.type)),
      });

      // Comprueba si hay que spawnear más enemigos (cuando el max sube)
      this.time.addEvent({
        delay: 3000,
        loop: true,
        callback: () => this.refillSpawnGroups(),
      });
    }

    /** Arranca el Modo Exploración (runner) con fundido, desde el mapa actual: el
     *  runner reaparece en la ENTRADA de ese mapa (su hito de distancia). Lo usan
     *  tanto el portal 'world-run' como la lista de mapas del panel del mundo. */
    private launchWorldRun(): void {
      if (this.portalCooldown) return;
      this.portalCooldown = true;
      this.cameras.main.fadeOut(250, 0, 0, 0);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('WorldRunScene', { entryMapId: this.currentMapConfig.id });
        this.scene.stop();
      });
    }

    /** La lista de mapas (panel del mundo) pide entrar al Modo Exploración. */
    private initEnterRunListener(): void {
      this.enterRunSub = this.reg.playerBridge.enterRunRequest$.subscribe(() => this.launchWorldRun());
    }

    private initSummonListener(): void {
      this.summonAnimalSub = this.reg.summon.animal$.subscribe(id => this.summonAnimal(id));
      // Admin › Clima y animaciones: animaciones de prueba junto al jugador
      this.animationSub = this.reg.summon.animation$.subscribe(id => {
        const u = this.reg.unlocks;
        if (id === 'italien-reset' || id === 'italien-finish') {
          if (!u) return;
          if (id === 'italien-reset') resetItalienStory(u); else finishItalienWork(u);
          this.reg.playerBridge.restartGameScene();
          return;
        }
        if (id !== 'ship-crash' || !this.player) return;
        const p = this.player.getPosition();
        // Historia de Italien sin empezar → esta es SU nave: se queda y se puede hablar con ella.
        if (u && italienStage(u) === 'none') {
          const TS = GameScene.TILE_SIZE;
          this.crashItalienShip({ x: Math.floor((p.x + 260) / TS), y: Math.floor((p.y + 20) / TS) });
          return;
        }
        playShipCrash(this, p.x + 260, p.y + 20, {
          shake: (d, i) => this.fxShake(d, i),
          flash: (d, r, g, b) => this.fxFlash(d, r, g, b),
        });
      });
      this.summonSub = this.reg.summon.request$.subscribe(enemyType => {
        const playerPos = this.player.getPosition();
        const tileX = Math.floor(playerPos.x / GameScene.TILE_SIZE) + 3;
        const tileY = Math.floor(playerPos.y / GameScene.TILE_SIZE);
        this.summonEnemyAt(enemyType, tileX, tileY);
      });
    }

    private initItemDropListener(): void {
      this.itemDropSub = this.reg.summon.itemDrop$.subscribe(entry => {
        const pos  = this.player.getPosition();
        const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
        const dist  = Phaser.Math.Between(120, 200);
        const spawn = new Phaser.Math.Vector2(
          pos.x + Math.cos(angle) * dist,
          pos.y + Math.sin(angle) * dist,
        );
        this.gridDrops.spawnDrop(spawn, entry);
      });

      // Items que no caben al cambiar de mochila → al suelo, junto al jugador
      this.dropToWorldSub = this.reg.inventory.dropToWorld$.subscribe(item => {
        const pos   = this.player.getPosition();
        const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
        const dist  = Phaser.Math.Between(40, 90);
        const spawn = new Phaser.Math.Vector2(
          pos.x + Math.cos(angle) * dist,
          pos.y + Math.sin(angle) * dist,
        );
        this.gridDrops.dropInventoryItem(spawn, item);
      });

      // Item que el jugador tira arrastrándolo al mapa → sale volando desde él y cae
      // LEJOS (fuera del radio de recogida). Se queda hasta recogerlo o cambiar de mapa.
      this.throwToWorldSub = this.reg.inventory.throwToWorld$.subscribe(item => {
        const pos   = this.player.getPosition();
        const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
        const dist  = Phaser.Math.Between(130, 180);
        const spawn = new Phaser.Math.Vector2(
          pos.x + Math.cos(angle) * dist,
          pos.y + Math.sin(angle) * dist * 0.7,
        );
        this.gridDrops.dropInventoryItem(spawn, item, { from: new Phaser.Math.Vector2(pos.x, pos.y), thrown: true });
      });
    }

    private initChestListener(): void {
      // Registra las 10 animaciones de apertura (una por columna del spritesheet).
      // chests.png: 10 cols × 4 rows, 32×32 px. Frames izq-dcha, arriba-abajo.
      // Cofre col: idle=col (fila 0 = cerrado), anim=[col+10, col+20, col+30]
      for (let col = 0; col < 10; col++) {
        const key = `chest_open_${col}`;
        if (!this.anims.exists(key)) {
          this.anims.create({
            key,
            frames: [
              { key: 'chests', frame: col + 10 },
              { key: 'chests', frame: col + 20 },
              { key: 'chests', frame: col + 30 },
            ],
            frameRate: 6,
            repeat: 0,
          });
        }
      }

      // Cofre fijo de ciudad en el mapa Asgard. Solo si su feature está disponible
      // (unlock 'panel.chest' = nivel 3, o modo admin): un jugador nuevo no debe verlo.
      if (this.currentMapConfig.id === 'hogar' && this.townChestAvailable) {
        this.spawnTownChest();
      }

      // Cofre central del mapa (cofre 2): en todos los mapas salvo 1-1 (allí, en el refugio).
      this.spawnMapChest();
      this.spawnMineForeman();
      this.spawnCaveWorks();
      // Ruinas / refugio del capítulo 2 (solo 1-1).
      this.spawnRefugio();

      this.chestSub = this.reg.summon.chestSpawn$.subscribe(col => {
        const pos = this.player.getPosition();
        const TS  = GameScene.TILE_SIZE;
        // Aparece 3 tiles a la derecha del jugador
        const x = pos.x + TS * 3;
        const y = pos.y;

        const sprite = this.add.sprite(x, y, 'chests', col);
        sprite.setScale(4);
        sprite.setDepth(2);

        // Calcular tiles bloqueadas (128×128 px centrado en x,y)
        const half = (32 * 4) / 2;
        const tx0 = Math.floor((x - half) / TS);
        const tx1 = Math.floor((x + half - 1) / TS);
        const ty0 = Math.floor((y - half) / TS);
        const ty1 = Math.floor((y + half - 1) / TS);
        const blocked: string[] = [];
        for (let tx = tx0; tx <= tx1; tx++) {
          for (let ty = ty0; ty <= ty1; ty++) {
            const k = `${tx},${ty}`;
            blocked.push(k);
            this.collisionTiles.add(k);
          }
        }

        const chest = { sprite, col, blocked, opening: false };
        this.activeChests.push(chest);

        // Al terminar la animación: vuelve al frame cerrado y se queda en el mapa.
        // opening=true ya impide que vuelva a interactuarse.
        sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
          sprite.setFrame(col);
        });
      });
    }

    /** Distancia a la que el jugador puede interactuar con un cofre (px). */
    private static readonly CHEST_INTERACT_RANGE = 96;

    private nearestOpenableChest(): typeof this.activeChests[0] | null {
      const pos = this.player.getPosition();
      const range = GameScene.CHEST_INTERACT_RANGE;
      for (const chest of this.activeChests) {
        if (chest.opening) continue;
        if (chest.isTownChest && this.reg.summon.townChestIsOpen$.value) continue;
        // Distancia a los BORDES del sprite (no al centro): así el espacio abre el cofre
        // estando pegado, aunque su centro quede lejos (igual que la tienda).
        const b = chest.sprite.getBounds();
        const dx = Math.max(b.left - pos.x, 0, pos.x - b.right);
        const dy = Math.max(b.top  - pos.y, 0, pos.y - b.bottom);
        if (dx * dx + dy * dy <= range * range) return chest;
      }
      return null;
    }

    /** ¿Debe existir el cofre de ciudad? Su feature 'panel.chest' se desbloquea al nivel
     *  3; en modo admin, siempre. Gatea tanto el sprite del mundo como la marca del
     *  minimapa, para que un jugador nuevo no vea el cofre en Asgard. */
    private get townChestAvailable(): boolean {
      return !!(this.reg.admin?.isAdmin || this.reg.unlocks?.isUnlocked('panel.chest'));
    }

    private spawnTownChest(): void {
      const TS  = GameScene.TILE_SIZE;
      // A la derecha del spawn del jugador (tile 100,67). Almacén reservado 'home'.
      this.addTownChest(109 * TS + TS / 2, 67 * TS + TS / 2, HOME_CHEST_ID);
    }

    /** NPCs fijos de la ciudad (Asgard): personajes decorativos que se quedan
     *  quietos. Por ahora Kugo, plantado cerca del spawn con su idle mirando abajo. */
    private initCityNpcs(): void {
      for (const n of CITY_NPCS) {
        const animKey = `${n.texKey}_idle_down`;
        const idle = n.idle ?? { start: 312, end: 313 };   // por defecto: layout LPC de 13 col
        this.ensureNpcAnim(n.texKey, animKey, idle.start, idle.end);
        this.spawnCityNpc(n.name, n.texKey, animKey, n.tileX, n.tileY, undefined, n.questId, idle.start);
      }
    }

    /** NPCs reclutables del mapa actual (Kugo e Italien en 1-1): cada uno aparece
     *  mientras no se le haya reclutado. Tras hablarle se desbloquea como personaje
     *  y ya no se spawnea. */
    private initRecruitNpcs(): void {
      // Acto 1: en 1-1 solo se ve a Kugo; Italien y Rake esperan a que acabe el acto
      // (hablar con Kugo, `noexp_kugo`). Sin el arco 1 en la cadena, cuenta como hecho.
      const act1Done = !!this.reg.quests?.missionSatisfied('noexp_kugo');
      for (const r of RECRUIT_NPCS.filter(rn => rn.mapId === this.currentMapConfig.id)) {
        if (!act1Done && GameScene.ACT1_HIDDEN_RECRUITS.has(r.name)) continue;
        // Italien ya no espera en el claro: llega en su nave (initItalienStory).
        if (r.name === 'Italien') continue;
        // Ya reclutado → no aparece… salvo que una misión pida hablar con él (Kugo, misión 7).
        // Capítulo 2: también se queda si reparte misiones (Kugo) o ya te dio la del refugio.
        const giver = !!this.reg.quests?.questForGiver(r.name) || (r.name === 'Kugo' && !!this.reg.quests?.isOffered('kugo_refugio'));
        if (this.reg.unlocks?.isCharacterUnlocked(r.name) && !this.reg.quests?.pendingTalk(r.name) && !giver) continue;
        if (!this.textures.exists(r.texKey)) continue;
        const animKey = `${r.texKey}_idle_down`;
        this.ensureNpcAnim(r.texKey, animKey);
        // questId (cualquier valor) activa su marcador !/? cuando reparte misiones.
        this.spawnCityNpc(r.name, r.texKey, animKey, r.tileX, r.tileY, r, r.name);
      }
    }

    // ── Historia de Italien (italien-story.ts) ─────────────────────────────────

    /** Temporizador sobre Italien en su mesa de Asgard (se quita al unirse).  */
    private italienBench: { label: Phaser.GameObjects.Text; timer: Phaser.Time.TimerEvent } | null = null;
    /** Restos de la nave de Italien en este mapa (desaparecen cuando él se va a Asgard). */
    private italienWreck: ShipWreck | null = null;

    private initItalienStory(): void {
      this.italienBench = null;
      this.italienWreck = null;
      const u = this.reg.unlocks;
      if (!u) return;
      const stage = italienStage(u);
      const mapId = this.currentMapConfig.id;
      const spot = italienShipSpot(u);
      if (stage === 'none' && mapId === ITALIEN_SHIP_MAP) {
          // Cae al acabar el acto 1 (sin el arco 1 en la cadena, cuenta como hecho).
          if (!this.reg.quests?.missionSatisfied('noexp_kugo')) return;
        this.time.delayedCall(2500, () => this.crashItalienShip());
        return;
      }
      // La nave solo está mientras Italien no se ha ido a Asgard.
      if ((stage === 'crashed' || stage === 'out') && mapId === spot.map) {
        const w = this.italienShipPos();
        this.addItalienWreck(placeShipWreck(this, w.x, w.y), stage === 'crashed');
        if (stage === 'out') { const o = this.italienOutTile(); this.spawnItalien(o.x, o.y); }
      }
      if (mapId === 'hogar' && italienWorkStart(u)) this.initItalienBench(stage === 'working');
    }

    /** Casilla del centro de los restos (la guardada al caer o la de serie). */
    private italienShipTile(): { x: number; y: number } {
      const u = this.reg.unlocks;
      return u ? italienShipSpot(u) : ITALIEN_SHIP_TILE;
    }

    /** Centro (px) de los restos: a ras de suelo en su casilla. */
    private italienShipPos(): { x: number; y: number } {
      const TS = GameScene.TILE_SIZE, t = this.italienShipTile();
      return { x: t.x * TS + TS / 2, y: t.y * TS + TS / 2 };
    }

    /** Dónde se queda Italien al salir: abajo a la derecha de los restos (mismo desfase que en 1-1). */
    private italienOutTile(): { x: number; y: number } {
      const t = this.italienShipTile();
      return { x: t.x + ITALIEN_OUT_TILE.x - ITALIEN_SHIP_TILE.x, y: t.y + ITALIEN_OUT_TILE.y - ITALIEN_SHIP_TILE.y };
    }

    /** Cae la nave de Italien. Sin casilla, en su sitio de 1-1; con casilla (admin «Nave que
     *  cae» con la historia sin empezar), ahí, y se guarda dónde para que se quede. */
    private crashItalienShip(tile?: { x: number; y: number }): void {
      const u = this.reg.unlocks;
      if (!u || !this.sys.isActive() || italienStage(u) !== 'none') return;
      if (!tile && this.currentMapConfig.id !== ITALIEN_SHIP_MAP) return;
      for (const f of u.globalFlagsWithPrefix(ITALIEN_AT_PREFIX)) u.clearFlag(f, 'global');
      if (tile) u.setFlag(`${ITALIEN_AT_PREFIX}${this.currentMapConfig.id}.${tile.x}.${tile.y}`, 'global');
      u.setFlag(ITALIEN_SHIP_FLAG, 'global');
      const w = this.italienShipPos();
      playShipCrash(this, w.x, w.y, {
        shake: (d, i) => this.fxShake(d, i),
        flash: (d, r, g, b) => this.fxFlash(d, r, g, b),
      }, { persistent: true, onWreck: wr => this.addItalienWreck(wr, true) });
    }

    /** Restos sólidos; si Italien sigue dentro, la nave se puede «hablar» (botón de hablar). */
    private addItalienWreck(w: ShipWreck, talkable: boolean): void {
      this.italienWreck = w;
      const TS = GameScene.TILE_SIZE;
      const { x, y } = this.italienShipPos(), t = this.italienShipTile();
      for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 0; dy++) {
        this.collisionTiles.add(`${t.x + dx},${t.y + dy}`);
      }
      // Punto hablable en el centro del cráter con alcance propio: se habla desde cualquier lado.
      if (talkable) this.cityNpcs.push({ sprite: w.hull, x, y: y - TS / 2, name: ITALIEN_SHIP_NPC, range: TS * 4 });
    }

    /** Italien quieto en una casilla (cuerpo LPC, idle mirando abajo). */
    private spawnItalien(tileX: number, tileY: number): typeof this.cityNpcs[0] | null {
      if (!this.textures.exists('npc_italien')) return null;
      const animKey = 'npc_italien_idle_down';
      this.ensureNpcAnim('npc_italien', animKey);
      this.spawnCityNpc('Italien', 'npc_italien', animKey, tileX, tileY);
      return this.cityNpcs[this.cityNpcs.length - 1];
    }

    /** Quita la nave con un fundido y libera sus casillas (Italien se ha ido a Asgard). */
    private removeItalienWreck(): void {
      const w = this.italienWreck;
      if (!w) return;
      this.italienWreck = null;
      const t = this.italienShipTile();
      for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 0; dy++) this.collisionTiles.delete(`${t.x + dx},${t.y + dy}`);
      w.fadeOut();
    }

    /** Hablar con la nave: sale Italien (salta de los restos a su sitio). Lo que cuenta lo
     *  dice al hablarle a él, como cualquier NPC. */
    private openItalienShip(): void {
      const u = this.reg.unlocks;
      if (!u || italienStage(u) !== 'crashed') return;
      this.cityNpcs = this.cityNpcs.filter(n => n.name !== ITALIEN_SHIP_NPC);
      u.setFlag(ITALIEN_OUT_FLAG, 'global');
      const o = this.italienOutTile();
      const npc = this.spawnItalien(o.x, o.y);
      if (npc) {
        const s = npc.sprite, { x, y } = this.italienShipPos();
        const toX = s.x, toY = s.y;
        s.setPosition(x, y - 60).setAlpha(0);
        this.tweens.add({ targets: s, alpha: 1, duration: 150 });
        this.tweens.add({ targets: s, x: toX, duration: 520, ease: 'Linear' });
        this.tweens.add({ targets: s, y: { from: y - 60, to: toY - 90 }, duration: 260, ease: 'Quad.easeOut',
          onComplete: () => this.tweens.add({ targets: s, y: toY, duration: 260, ease: 'Quad.easeIn' }) });
      }
    }

    /** Charla con Italien según la historia. false = no es cosa de la historia (línea normal). */
    private talkToItalienStory(): boolean {
      const u = this.reg.unlocks;
      if (!u) return false;
      const stage = italienStage(u);
      const player = this.playerName();
      if (stage === 'out') {
        // Se presenta y se va a Asgard a montar su mesa: empieza a contar el trabajo y, al
        // cerrar la charla, se desvanece y la nave desaparece.
        u.setFlag(`${ITALIEN_WORK_PREFIX}${Date.now()}`, 'global');
        const lines = [...[1, 2, 3].map(i => `NPC.ITALIEN_SHIP_${i}`), ...[1, 2].map(i => `NPC.ITALIEN_LEAVE_${i}`)];
        this.reg.dialogue?.show('Italien', lines.map(k => this.t(k, { player })));
        this.leaveAfterDialogue('Italien', () => this.removeItalienWreck());
        return true;
      }
      if (stage === 'working') {
        const left = italienWorkLeft(u);
        if (left > 0) {
          this.reg.dialogue?.show('Italien', this.t('NPC.ITALIEN_WORKING', { player, time: fmtLeft(left) }));
          return true;
        }
        // Terminado: se une al equipo.
        u.setFlag(ITALIEN_RECRUIT_FLAG, 'global');
        this.reg.dialogue?.show('Italien', [1, 2].map(i => this.t(`NPC.ITALIEN_JOIN_${i}`, { player })));
        this.italienBench?.label.destroy();
        this.italienBench?.timer.remove();
        this.leaveAfterDialogue('Italien');
        return true;
      }
      return false;
    }

    /** Cuando se cierra el diálogo, el NPC se desvanece y deja libre su sitio. */
    private leaveAfterDialogue(name: string, then?: () => void): void {
      const ev = this.time.addEvent({ delay: 300, loop: true, callback: () => {
        if (this.reg.dialogue?.isOpen) return;
        ev.remove();
        const npc = this.cityNpcs.find(n => n.name === name);
        if (!npc) return;
        this.cityNpcs = this.cityNpcs.filter(n => n !== npc);
        const TS = GameScene.TILE_SIZE;
        const tx = Math.floor(npc.x / TS), ty = Math.floor(npc.y / TS);
        for (let dx = -1; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) this.collisionTiles.delete(`${tx + dx},${ty + dy}`);
        this.tweens.add({ targets: npc.sprite, alpha: 0, duration: 600, onComplete: () => npc.sprite.destroy() });
        then?.();
      } });
    }

    /** Asgard: la mesa de Italien y, mientras trabaja, él detrás dándole al martillo con el
     *  temporizador encima (como las parcelas del huerto) o «¡Listo!». */
    private initItalienBench(working: boolean): void {
      const TS = GameScene.TILE_SIZE;
      // Italien en ITALIEN_BENCH_TILE (3 a la izquierda de Mordekai) y la mesa delante.
      const spot = { x: ITALIEN_BENCH_TILE.x, y: ITALIEN_BENCH_TILE.y + 1 };
      const bx = spot.x * TS + TS / 2, by = spot.y * TS + TS / 2;
      if (this.textures.exists('workbench')) {
        this.add.image(bx, by + TS / 2, 'workbench', 0).setOrigin(0.5, 1).setScale(3).setDepth(by + TS / 2);
        this.add.ellipse(bx, by + TS / 2 - 4, 96, 18, 0x000000, 0.3).setDepth(by - TS);
      }
      for (let dx = -1; dx <= 1; dx++) this.collisionTiles.add(`${spot.x + dx},${spot.y}`);
      if (!working) return;
      const npc = this.spawnItalien(spot.x, spot.y - 1);
      if (!npc) return;
      // Martillazos sobre la mesa (slash mirando abajo, fila 14 de la hoja LPC).
      const workKey = 'npc_italien_work';
      if (!this.anims.exists(workKey)) {
        this.anims.create({ key: workKey, frames: this.anims.generateFrameNumbers('npc_italien', { start: 14 * 13, end: 14 * 13 + 5 }),
          frameRate: 9, repeat: -1, repeatDelay: 450 });
      }
      npc.sprite.play(workKey);
      const label = this.add.text(npc.sprite.x, npc.sprite.y - npc.sprite.displayHeight * 0.42, '', {
        fontFamily: 'Pixelify Sans, Arial', fontStyle: 'bold', stroke: '#2a180c', strokeThickness: 5, fontSize: '24px', color: '#ffd79a',
      }).setOrigin(0.5, 1).setDepth(5000);
      const paint = () => {
        const u = this.reg.unlocks;
        if (!u || !label.active) return;
        const left = italienWorkLeft(u);
        if (left > 0) label.setText(fmtLeft(left)).setColor('#ffd79a');
        else label.setText(this.t('NPC.ITALIEN_READY')).setColor('#bfe86a');
      };
      paint();
      this.italienBench = { label, timer: this.time.addEvent({ delay: 500, loop: true, callback: paint }) };
    }

    /** Idle (mirando abajo) de un NPC. Frames por defecto 312-313 (layout LPC de 13
     *  col); las hojas propias (p.ej. Mordekai, 24 col) pasan sus frames idle. */
    private ensureNpcAnim(texKey: string, animKey: string, start = 312, end = 313): void {
      if (this.anims.exists(animKey)) return;
      this.anims.create({
        key: animKey,
        frames: this.anims.generateFrameNumbers(texKey, { start, end }),
        frameRate: 2,
        repeat: -1,
      });
    }

    /** Coloca un NPC quieto en el tile (tileX,tileY): mismo tamaño/profundidad que el
     *  jugador, idle en bucle, y su tile bloqueado para que no se le pueda pisar. */
    private spawnCityNpc(name: string, texKey: string, animKey: string, tileX: number, tileY: number, recruit?: typeof RECRUIT_NPCS[0], questId?: string, initialFrame = 312): void {
      const TS = GameScene.TILE_SIZE;
      // --- Ajustes del NPC (tocar estos si no cuadra) ---
      // Misma escala que el jugador (initPlayer: 2.5): con 2.8 los NPCs salían más
      // grandes y se veían más pixelados que el PJ pese a usar la misma hoja LPC.
      const SCALE       = 2.5;   // tamaño del sprite (igual que el jugador)
      const FOOT_OFFSET = 29;    // px que sube el sprite para que los pies caigan en el tile (∝ escala)
      // Caja de colisión en TILES, relativa al tile de los pies (tileX,tileY). El jugador
      // colisiona por los PIES, así que la caja se ancla a la BASE del NPC: ancha (3) y con
      // la fila de los pies + la de abajo, PERO sin fila por encima (COL_UP=0) → nada de
      // collider "por atrás" (que sobraba), y ancho/abajo generosos. Ancho impar = centrado.
      const COL_W   = 3;         // ancho (tiles)
      const COL_UP  = 0;         // filas por encima de los pies (detrás del NPC) → ninguna
      const COL_DOWN = 1;        // filas por debajo de los pies (delante/base)

      const footX = tileX * TS + TS / 2;
      const footY = tileY * TS + TS / 2;

      const npc = this.add.sprite(footX, footY - FOOT_OFFSET, texKey, initialFrame);
      npc.setScale(SCALE);
      npc.setDepth(footY);
      if (this.anims.exists(animKey)) npc.play(animKey);

      // Sombra elíptica a los PIES REALES del sprite. OJO: NO va en `footY` (el tile):
      // el personaje LPC se dibuja con los pies bastante por debajo del centro, así que
      // una sombra en footY quedaba flotando tras el cuerpo y no se veía. La anclamos al
      // sprite (alto*0.40 por debajo del centro = los pies). Profundidad basada en `y`
      // (footY-1): detrás del NPC y por ENCIMA de las capas del mapa (que van en depth
      // 0,1,2,3… por capa, antes la tapaban).
      const feetY = npc.y + npc.displayHeight * 0.40;
      this.add.ellipse(footX, feetY, npc.displayWidth * 0.36, npc.displayWidth * 0.14, 0x000000, 0.38)
        .setDepth(footY - 1);

      // Punto de interacción para hablar: los pies del NPC.
      this.cityNpcs.push({ sprite: npc, x: footX, y: footY, name, recruit, questId });

      // Bloquea la caja completa alrededor del cuerpo.
      const halfW = Math.floor(COL_W / 2);
      for (let dx = -halfW; dx <= halfW; dx++) {
        for (let ty = tileY - COL_UP; ty <= tileY + COL_DOWN; ty++) {
          this.collisionTiles.add(`${tileX + dx},${ty}`);
        }
      }
    }

    // ── Aliados (otros personajes de la cuenta en este mapa) ──────────────────
    // Los OTROS personajes de la cuenta cuyo último mapa es este aparecen quietos donde
    // los dejaste (idle mirando abajo, con su equipo) y cada uno da un buffo mientras
    // estés aquí (AllyService; la barra de vida lo enseña en su segunda fila).

    private allySeq = 0;

    private initAllies(): void {
      const svc = this.reg.allies;
      if (!svc) return;
      const seq = ++this.allySeq;
      const mapId = this.currentMapConfig.id;
      svc.load(mapId).then(list => {
        if (seq !== this.allySeq || !this.sys.isActive() || this.currentMapConfig?.id !== mapId) return;
        // Un reclutable con el mismo nombre ya está pintado en este mapa (Kugo en 1-1): no duplicar.
        const drawn = new Set(this.cityNpcs.map(n => n.name));
        const todo = list.filter(a => !drawn.has(a.name));
        if (!todo.length) return;
        let queued = false;
        for (const a of todo) {
          const key = `ally_${a.name}`;
          if (!this.textures.exists(key)) {
            this.load.spritesheet(key, bodySpriteFor(a.name), { frameWidth: 64, frameHeight: 64 });
            queued = true;
          }
          for (const it of Object.values(a.equipment ?? {})) {
            if (it && this.queueEquipSheets(EQUIP_LAYER_REGISTRY[it.name])) queued = true;
          }
        }
        const spawnAll = () => {
          if (seq !== this.allySeq || !this.sys.isActive()) return;
          this.registerEquipLayerAnims();
          todo.forEach((a, i) => this.spawnAlly(a, i));
        };
        if (queued) { this.load.once(Phaser.Loader.Events.COMPLETE, spawnAll); this.load.start(); }
        else spawnAll();
      });
    }

    /** Pinta un aliado: cuerpo + capas de equipo en su pose de reposo, en la casilla donde
     *  lo dejaste (o una libre cerca del punto de aparición), sin pisar al jugador. */
    private static readonly ALLY_SPREAD = [{ x: 3, y: 2 }, { x: -3, y: 2 }, { x: 0, y: 4 }, { x: 5, y: -1 }, { x: -5, y: -1 }];
    private spawnAlly(a: Ally, index = 0): void {
      const TS = GameScene.TILE_SIZE;
      const key = `ally_${a.name}`;
      if (!this.textures.exists(key)) return;
      // Donde lo dejaste; si nunca se jugó, repartidos alrededor del punto de aparición.
      const sp = this.currentMapConfig.spawnPos ?? { x: 6, y: 6 };
      const off = GameScene.ALLY_SPREAD[index % GameScene.ALLY_SPREAD.length];
      // Punto EXACTO donde apoyaba los pies al dejarlo, tal cual (aunque quede junto a un
      // muro o al lado del jugador: no bloquea el paso). Solo si ese punto ya no se puede
      // pisar (han construido encima) o la partida es antigua (sin píxeles) se busca la
      // casilla libre más cercana.
      const mp = a.mapPos;
      const exact = mp?.px !== undefined && mp.py !== undefined && !this.gridPhysics.isTileBlocked(mp.px, mp.py);
      const tile = exact ? { x: mp!.x, y: mp!.y } : this.freeAllyTile(mp ?? { x: sp.x + off.x, y: sp.y + off.y });
      if (!tile) return;
      const home = exact ? { x: mp!.px!, y: mp!.py! } : { x: tile.x * TS + TS / 2, y: tile.y * TS + TS / 2 };

      // Un Player propio: mismo cuerpo, equipo y animaciones que cuando lo juegas.
      const body = this.add.sprite(0, 0, key);
      body.scale = 2.5;
      const p = new Player();
      p.useBody(key);
      p.setInitialSprites({ mainScene: this, sprite: body, tilePos: new Phaser.Math.Vector2(tile.x, tile.y) });
      p.setPositionXY(home.x, home.y);
      body.setDepth(home.y);
      const shadow = EQUIP_LAYER_REGISTRY['Shadow'];
      if (shadow?.sheets?.every(s => this.textures.exists(s.key))) p.addLayer('shadow', shadow.sheets[0].key, shadow.depth, shadow);
      for (const [slotId, it] of Object.entries(a.equipment ?? {})) {
        const cfg = it ? EQUIP_LAYER_REGISTRY[it.name] : null;
        if (!cfg) continue;
        if (cfg.mode === 'anim') {
          if (!cfg.sheets?.length || !cfg.sheets.every(s => this.textures.exists(s.key))) continue;
          p.addLayer(slotId, cfg.sheets[0].key, cfg.depth, cfg);
        } else if (cfg.key && this.textures.exists(cfg.key)) {
          p.addLayer(slotId, cfg.key, cfg.depth);
        }
      }
      p.syncLayers();
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) this.allyTiles.add(`${tile.x + dx},${tile.y + dy}`);
      this.allyFighters.push(new AllyFighter(this.allyHost(), a, p, home, this.allySkills(a)));
    }

    /** Aliados del mapa (otros personajes de la cuenta), cada uno con su Player. */
    private allyFighters: AllyFighter[] = [];
    private allyHostRef: AllyHost | null = null;

    /** Habilidades que el aliado lanza al luchar: las que tenía equipadas, en orden, de
     *  las que van contra un enemigo (impacto o proyectil) y puede usar su personaje. */
    private allySkills(a: Ally): AllySkill[] {
      const out: AllySkill[] = [];
      for (const id of a.skills ?? []) {
        const node = this.reg.talent?.nodes.find(n => n.id === id);
        const cfg = node?.effect?.ability ? SKILL_REGISTRY[node.effect.ability] : null;
        if (!cfg || cfg.target === 'self') continue;
        if (cfg.effectType !== 'impact' && cfg.effectType !== 'projectile') continue;
        if (cfg.onlyFor && cfg.onlyFor !== a.name) continue;
        out.push({ cfg, damage: Math.max(1, node!.effect.base ?? cfg.damage) });
      }
      return out;
    }

    private allyHost(): AllyHost {
      if (this.allyHostRef) return this.allyHostRef;
      const scene = this;
      this.allyHostRef = {
        scene,
        tileSize: GameScene.TILE_SIZE,
        enemies: () => scene.enemies,
        blockedPx: (x, y) => scene.gridPhysics.isTileBlocked(x, y),
        castSkill: (cfg, damage, from, target) => {
          if (cfg.effectType === 'projectile') scene.launchProjectile(cfg, damage, target, undefined, from);
          else scene.playImpact(cfg, damage, target);
        },
        rangedHit: (damage, from, target) =>
          scene.launchProjectile(SKILL_REGISTRY['fireball'], damage, target, { basic: true, crit: false }, from),
        playerPos: () => scene.player.getPosition(),
        playerNeedsHeal: () => {
          const st = scene.reg.playerBridge?.player?.status;
          return !!st && !scene.reg.playerBridge.isDead && st.HP > 0 && st.HP < st.HPMax * GameScene.ALLY_HEAL_BELOW;
        },
        healPlayer: from => scene.allyHeal(from),
      };
      return this.allyHostRef;
    }

    /** Un aliado cura al jugador por debajo de este % de vida, este % de su vida máxima. */
    private static readonly ALLY_HEAL_BELOW = 0.5;
    private static readonly ALLY_HEAL_PCT = 0.12;

    /** Cura de un aliado: un destello verde viaja de él al jugador y le sube la vida. */
    private allyHeal(from: { x: number; y: number }): void {
      const bridge = this.reg.playerBridge;
      const max = bridge?.player?.status?.HPMax ?? 0;
      if (!max) return;
      const orb = this.add.circle(from.x, from.y, 7, 0x7dff5a, 0.95).setDepth(5200).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: orb, duration: 320, ease: 'Sine.easeIn',
        x: { getEnd: () => this.player.getPosition().x },
        y: { getEnd: () => this.player.getPosition().y - this.player.sprite.displayHeight * 0.4 },
        onComplete: () => {
          orb.destroy();
          if (!bridge.isDead) bridge.healPlayer(Math.max(1, Math.floor(max * GameScene.ALLY_HEAL_PCT)), true);
        },
      });
    }

    /** Mueve a los aliados: luchan mientras dura «¡Al ataque!»; si no, vuelven a su sitio. */
    private updateAllies(delta: number): void {
      if (!this.allyFighters.length) return;
      const rally = (this.reg.buff?.remaining(ALLY_RALLY_ID) ?? 0) > 0 && !this.reg.playerBridge?.isDead;
      for (const f of this.allyFighters) f.update(delta, rally);
    }

    /** «¡Al ataque!»: el jugador da la orden (onda dorada) y cada aliado responde con un grito. */
    private playRally(): void {
      const pos = this.player.getPosition();
      const ring = this.add.circle(pos.x, pos.y - 20, 20).setStrokeStyle(5, 0xffd24a, 0.95).setDepth(5200);
      this.tweens.add({ targets: ring, scale: 9, alpha: 0, duration: 520, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });
      this.reg.audio?.play('hit', 0.9, 0.6);
      this.allyFighters.forEach((f, i) => {
        this.time.delayedCall(120 + i * 110, () => {
          if (!f.player.sprite?.active) return;
          spawnFloatingText(this, f.x, f.y - f.player.sprite.displayHeight * 0.85, this.t('ALLY.RALLY_SHOUT'), {
            fontSize: 22, color: '#ffd24a', stroke: '#3a2200', rise: 34, duration: 900,
          });
        });
      });
    }

    private allyTiles = new Set<string>();

    /** Casilla libre más cercana a `from` (anillos crecientes): con suelo, sin colisión,
     *  sin NPC/aliado (ni pegado a otro) y a más de 2 casillas del jugador. */
    private freeAllyTile(from: { x: number; y: number }): { x: number; y: number } | null {
      const TS = GameScene.TILE_SIZE;
      const W = this.currentMap.width, H = this.currentMap.height;
      const pp = this.player?.getPosition();
      const px = pp ? Math.floor(pp.x / TS) : -99, py = pp ? Math.floor(pp.y / TS) : -99;
      const npcTiles = new Set<string>();
      for (const n of this.cityNpcs) {
        const tx = Math.floor(n.x / TS), ty = Math.floor(n.y / TS);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) npcTiles.add(`${tx + dx},${ty + dy}`);
      }
      const ok = (x: number, y: number) => {
        if (x < 0 || y < 1 || x >= W || y >= H) return false;
        if (Math.abs(x - px) <= 2 && Math.abs(y - py) <= 2) return false;
        for (const k of [`${x},${y}`, `${x},${y - 1}`]) {
          if (this.collisionTiles.has(k) || this.allyTiles.has(k) || npcTiles.has(k)) return false;
        }
        let any = false;
        for (let i = 0; i < this.currentMap.layers.length; i++) {
          const t = this.currentMap.getTileAt(x, y, false, i);
          if (t) { any = true; if (t.properties?.collides) return false; }
        }
        return any;
      };
      for (let r = 0; r <= 6; r++) {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (ok(from.x + dx, from.y + dy)) return { x: from.x + dx, y: from.y + dy };
        }
      }
      return null;
    }

    /** ¿Sigue el jugador cerca del NPC que habla? Con margen (rango de hablar + 1,5
     *  casillas) para que un paso no cierre el bocadillo. Si quien habla no es un NPC del
     *  mapa, vale el NPC cercano de siempre. */
    private dialogueSpeakerInRange(): boolean {
      const name = this.reg.dialogue?.speakerName;
      const npc = name ? this.cityNpcs.find(n => n.name === name) : null;
      if (!npc) return !!this.cachedNearNpc;
      const TS = GameScene.TILE_SIZE;
      const pos = this.player.getPosition();
      const r = (npc.range ?? TS * 2.2) + TS * 1.5;
      const dx = npc.x - pos.x, dy = npc.y - pos.y;
      return dx * dx + dy * dy <= r * r;
    }

    /** NPC hablable más cercano (dentro de rango), o null. */
    private nearestNpc(): { sprite: Phaser.GameObjects.Sprite; x: number; y: number; name: string } | null {
      if (this.cityNpcs.length === 0) return null;
      const pos = this.player.getPosition();
      const RANGE = GameScene.TILE_SIZE * 2.2;
      let nearest: typeof this.cityNpcs[0] | null = null;
      let nearestDist = Infinity;
      for (const npc of this.cityNpcs) {
        const dx = npc.x - pos.x;
        const dy = npc.y - pos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > (npc.range ?? RANGE)) continue;
        if (dist < nearestDist) { nearestDist = dist; nearest = npc; }
      }
      return nearest;
    }

    /** Portal SELLADO (con flag de desbloqueo aún sin marcar) al alcance del jugador, o
     *  null. No transita: se interactúa para abrir su ventana de coste en materiales. */
    private nearestSealedPortal(): typeof this.activePortals[0] | null {
      if (this.activePortals.length === 0) return null;
      const TS = GameScene.TILE_SIZE;
      const pos = this.player.getPosition();
      const RANGE = TS * 2.6;   // aparece al pisar el disco del portal (D ≈ 3.4 tiles)
      const r2 = RANGE * RANGE;
      let nearest: typeof this.activePortals[0] | null = null;
      let nearestD = Infinity;
      for (const p of this.activePortals) {
        const flag = p.config.unlockFlag;
        if (!flag || this.reg.unlocks?.hasFlag(flag)) continue;   // solo sellados sin abrir
        const cx = p.config.tilePos.x * TS + TS / 2;
        const cy = p.config.tilePos.y * TS + TS / 2;
        const dx = pos.x - cx;
        const dy = (pos.y - TS / 2) - cy;   // mismo offset en Y que checkPortals()
        const d = dx * dx + dy * dy;
        if (d <= r2 && d < nearestD) { nearestD = d; nearest = p; }
      }
      return nearest;
    }

    /** Abre la ventana de desbloqueo del portal sellado (bridge → PortalUnlockComponent).
     *  Arma la petición con el flag/scope/coste de la config del portal. */
    private openSealedPortal(p: typeof this.activePortals[0]): void {
      const cfg = p.config;
      if (!cfg.unlockFlag) return;
      this.reg.portalUnlock?.open({
        flag: cfg.unlockFlag,
        scope: cfg.unlockScope ?? 'char',
        cost: (cfg.unlockCost ?? []).map(c => ({ name: c.name, qty: c.qty })),
      });
    }

    /** Muestra/oculta y ANCLA la ventana flotante del portal sellado. Se llama cada frame
     *  con el portal sellado cercano (o null). Proyecta el centro superior del disco de
     *  mundo→CSS (1 unidad de mundo = CAMERA_DESIGN_ZOOM px CSS) para que el componente DOM
     *  se pinte justo encima del portal y lo siga al moverse la cámara. */
    /** Bocadillo de diálogo: publica cada frame la posición en pantalla (px CSS) de la
     *  cabeza del NPC que habla, para que el bocadillo de Angular se pinte encima. Si quien
     *  habla no está en este mapa (diálogo abierto por código), se limpia → va abajo centrado. */
    private updateDialogueAnchor(): void {
      const d = this.reg.dialogue;
      if (!d) return;
      const who = d.isOpen ? d.speakerName : null;
      const npc = who ? this.cityNpcs.find(n => n.name === who && n.sprite.active && n.sprite.visible) : undefined;
      if (!npc) { if (d.anchor) d.clearAnchor(); return; }
      const s = npc.sprite;
      const wv = this.cameras.main.worldView;
      const Z = GameScene.CAMERA_DESIGN_ZOOM;             // px CSS por unidad de mundo
      // El frame LPC deja aire por encima del pelo: bajamos un 12 % desde el borde superior.
      const headY = s.getTopCenter().y + s.displayHeight * 0.12;
      d.setAnchor((s.x - wv.x) * Z, (headY - wv.y) * Z);
    }

    private updateSealedPortalWindow(p: typeof this.activePortals[0] | null): void {
      const pu = this.reg.portalUnlock;
      if (!pu) return;
      // Sin portal cercano, o ya desbloqueado en vivo (recién pagado) → cerrar y no reabrir.
      const flag = p?.config.unlockFlag;
      if (!p || !flag || this.reg.unlocks?.hasFlag(flag)) {
        if (pu.request$.value) pu.close();
        return;
      }
      if (!pu.request$.value) this.openSealedPortal(p);   // abrir una sola vez

      const cx = p.cx;
      const topY = p.cy - GameScene.TILE_SIZE * 1.75;     // flotando por encima del círculo (misma altura que tenía el arco)
      const wv = this.cameras.main.worldView;
      const Z = GameScene.CAMERA_DESIGN_ZOOM;             // px CSS por unidad de mundo
      pu.setAnchor((cx - wv.x) * Z, (topY - wv.y) * Z);
    }

    /** Objetos recogibles FIJOS de Asgard (dentro del núcleo; casillas del mapa completo 200×150): piedras (→ Piedra) y árboles rotos
     *  (→ Madera, la misma que se tala en 1-1). 10 de cada, en posiciones fijas (ajústalas
     *  a ojo). `flagPrefix` + índice = flag único por objeto para la persistencia. */
    // `foot` = tiles de colisión relativos a la posición (dx, dy). La PIEDRA (baja) bloquea
    // su base + el suelo de debajo. El TRONCO (alto, se dibuja hacia arriba) bloquea su base
    // + el tile de arriba (sobre el propio tronco), NO el de debajo → el collider casa con
    // el tronco en vez de quedar colgando por debajo.
    private static readonly ASGARD_PICKUPS: {
      texture: string; item: string; flagPrefix: string; scale: number;
      foot: [number, number][]; tiles: { x: number; y: number }[];
    }[] = [
      {
        texture: 'piedra', item: 'Piedra', flagPrefix: 'asgard.pickup.stone', scale: 3,
        foot: [[-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],   // 3 de ancho × 2 de alto (roca gorda)
        tiles: [
          { x: 80, y: 43 },   { x: 84, y: 51 },  { x: 91, y: 45 },  { x: 107, y: 43 },  { x: 116, y: 57 },
          { x: 85, y: 65 }, { x: 112, y: 70 }, { x: 93, y: 82 }, { x: 115, y: 89 }, { x: 103, y: 107 },
        ],
      },
      {
        texture: 'broken_tree5', item: 'Madera', flagPrefix: 'asgard.pickup.wood', scale: 3.5,
        foot: [[-1, 0], [0, 0], [1, 0], [-1, -1], [0, -1], [1, -1]],   // 3 de ancho × 2 de alto (tronco gordo)
        tiles: [
          { x: 81, y: 48 },  { x: 97, y: 43 },  { x: 103, y: 48 }, { x: 111, y: 62 }, { x: 88, y: 58 },
          { x: 105, y: 77 }, { x: 83, y: 85 },  { x: 119, y: 97 }, { x: 97, y: 95 }, { x: 90, y: 107 },
        ],
      },
    ];

    /** Coloca los objetos recogibles fijos de Asgard (10 piedras + 10 maderas). BLOQUEAN su
     *  tile (como las rocas de minería). Te acercas y al pulsar atacar/espacio se recogen
     *  (libera el paso). Igual que los árboles/rocas de Asgard: reaparecen en su sitio a los
     *  HOGAR_NODE_RESPAWN_MS hasta que Mordekai ofrece HOGAR_NODES_STOP_QUEST; desde entonces
     *  lo recogido queda marcado (flag de PERSONAJE) y no vuelve. */
    private initGroundPickups(): void {
      const stopped = this.hogarNodesStopped();
      GameScene.ASGARD_PICKUPS.forEach((cfg, c) => cfg.tiles.forEach((_t, i) => {
        if (stopped && this.reg.unlocks?.hasFlag(`${cfg.flagPrefix}.${i}`)) return;   // gastado para siempre
        this.spawnGroundPickup(c, i);
      }));
    }

    /** Planta el recogible `i` del grupo `c` de ASGARD_PICKUPS en su sitio. */
    private spawnGroundPickup(c: number, i: number): void {
      const TS = GameScene.TILE_SIZE;
      const cfg = GameScene.ASGARD_PICKUPS[c], t = cfg.tiles[i];
      const cx = t.x * TS + TS / 2;
      const baseY = (t.y + 1) * TS;                  // apoyado en el borde inferior del tile
      const sprite = this.add.image(cx, baseY, cfg.texture).setOrigin(0.5, 1).setScale(cfg.scale);
      sprite.setDepth(baseY);                        // orden por Y como el resto de objetos
      // Sólido: bloquea el footprint del objeto (offsets `foot` relativos a su tile). No
      // uso los bounds del sprite porque el PNG lleva mucho padding transparente
      // (bloquearía un muro enorme). El footprint se alinea con la base visible.
      const tileKeys = cfg.foot.map(([dx, dy]) => `${t.x + dx},${t.y + dy}`);
      for (const k of tileKeys) this.collisionTiles.add(k);
      this.groundPickups.push({ sprite, cx, cy: baseY, tileKeys, flag: `${cfg.flagPrefix}.${i}`, itemName: cfg.item, c, i });
    }

    /** Tras recogerlo: vuelve a su sitio a los HOGAR_NODE_RESPAWN_MS… o nunca, si ya tocaba
     *  la misión de Kugo (entonces queda gastado para este personaje). Si el jugador está
     *  encima de su huella, reintenta en 2 s para no encerrarlo. */
    private onGroundPickupCollected(p: typeof this.groundPickups[0]): void {
      if (p.onTaken) { p.onTaken(); return; }   // recolectables de mapa (setas…): su propio respawn
      if (this.hogarNodesStopped()) { this.reg.unlocks?.setFlag(p.flag, 'char'); return; }
      const retry = (delay: number) => this.time.delayedCall(delay, () => {
        if (this.hogarNodesStopped()) { this.reg.unlocks?.setFlag(p.flag, 'char'); return; }
        const TS = GameScene.TILE_SIZE, pos = this.player?.getPosition();
        if (pos && p.tileKeys.includes(`${Math.floor(pos.x / TS)},${Math.floor(pos.y / TS)}`)) { retry(2_000); return; }
        if (p.tileKeys.some(k => this.collisionTiles.has(k))) { retry(2_000); return; }   // ocupado (edificio…)
        this.spawnGroundPickup(p.c, p.i);
      });
      retry(GameScene.HOGAR_NODE_RESPAWN_MS);
    }

    /** Recolectables sueltos por mapa (setas…): `count` a la vez en casillas libres al azar.
     *  Se recogen como los de Asgard (acercarse + botón de atacar/espacio) y NO bloquean el
     *  paso. Al cogerlo, a los `respawnMs` sale otro en OTRO sitio. */
    private static readonly MAP_FORAGE: Record<string, { texture: string; item: string; count: number; scale: number; respawnMs: number }[]> = {
      '1-1': [{ texture: 'seta_marron', item: 'Seta marrón', count: 3, scale: 2.5, respawnMs: 60_000 }],
    };

    private initForage(): void {
      for (const cfg of GameScene.MAP_FORAGE[this.currentMapConfig.id] ?? []) {
        for (let n = 0; n < cfg.count; n++) this.spawnForage(cfg);
      }
    }

    /** Planta un recolectable en una casilla libre al azar: transitable, a 4+ casillas del
     *  jugador y a 5+ de los otros recogibles. Prefiere las zonas pintadas del mapa
     *  (árboles, luego enemigos); si el mapa no tiene, cualquier casilla. */
    private spawnForage(cfg: typeof GameScene.MAP_FORAGE[string][number]): void {
      const TS = GameScene.TILE_SIZE;
      const pos = this.player?.getPosition();
      const ptx = pos ? Math.floor(pos.x / TS) : -99, pty = pos ? Math.floor(pos.y / TS) : -99;
      const zoned = this.mapZones?.tiles?.arboles?.length ? 'arboles'
        : this.mapZones?.tiles?.enemigos?.length ? 'enemigos' : null;
      let tile: { x: number; y: number } | null = null;
      for (let i = 0; i < 40 && !tile; i++) {
        const t = zoned ? this.randomZoneTile(zoned)!
          : { x: Phaser.Math.Between(2, this.currentMap.width - 3), y: Phaser.Math.Between(2, this.currentMap.height - 3) };
        if ((t.x - ptx) ** 2 + (t.y - pty) ** 2 < 16) continue;
        if (this.gridPhysics.isTileBlocked(t.x * TS + TS / 2, t.y * TS + TS / 2)) continue;
        const cx = t.x * TS + TS / 2, cy = (t.y + 1) * TS;
        if (this.groundPickups.some(p => (p.cx - cx) ** 2 + (p.cy - cy) ** 2 < (TS * 5) ** 2)) continue;
        tile = t;
      }
      if (!tile) { this.time.delayedCall(5_000, () => this.spawnForage(cfg)); return; }   // sin hueco: reintenta

      const cx = tile.x * TS + TS / 2;
      const baseY = (tile.y + 1) * TS;
      const sprite = this.add.image(cx, baseY, cfg.texture).setOrigin(0.5, 1).setScale(0);
      sprite.setDepth(baseY);
      this.tweens.add({ targets: sprite, scale: cfg.scale, duration: 300, ease: 'Back.Out' });   // brota
      this.groundPickups.push({
        sprite, cx, cy: baseY, tileKeys: [], flag: '', itemName: cfg.item, c: -1, i: -1,
        onTaken: () => this.time.delayedCall(cfg.respawnMs, () => this.spawnForage(cfg)),
      });
    }

    /** Arbusto con fruto al alcance del jugador (o null). */
    private nearestFruitBush(): FruitBush | null {
      if (!this.fruitBushes?.list.length || !this.player) return null;
      const pos = this.player.getPosition();
      return this.fruitBushes.nearest(pos.x, pos.y);
    }

    /** Sacude el arbusto y suelta 1–3 frutos al suelo a su alrededor (se recogen como el botín). */
    private harvestFruitBush(b: FruitBush): void {
      const n = this.fruitBushes?.harvest(b) ?? 0;
      if (this.cachedNearBush === b) this.cachedNearBush = null;
      if (!n) return;
      const from = new Phaser.Math.Vector2(b.cx, b.cy - GameScene.TILE_SIZE * 0.8);
      for (let i = 0; i < n; i++) {
        const ang = Phaser.Math.FloatBetween(0, Math.PI * 2), dist = Phaser.Math.Between(50, 85);
        const spawn = new Phaser.Math.Vector2(b.cx + Math.cos(ang) * dist, b.cy + Math.abs(Math.sin(ang)) * dist * 0.6 + 10);
        const item = hydrateItem({ id: `fruit-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`, name: b.item, sum: 1 });
        this.time.delayedCall(i * 90, () => this.gridDrops.dropInventoryItem(spawn, item, { from }));
      }
      this.reg.audio?.play('pickup');
    }

    /** Objeto recogible más cercano al jugador dentro de rango (o null). */
    private nearestPickup(): typeof this.groundPickups[0] | null {
      if (this.groundPickups.length === 0) return null;
      const pos = this.player.getPosition();
      const RANGE = GameScene.TILE_SIZE * 2.6;   // holgado: la colisión te deja a ~1 tile
      const r2 = RANGE * RANGE;
      let nearest: typeof this.groundPickups[0] | null = null;
      let nearestD = Infinity;
      for (const p of this.groundPickups) {
        const dx = pos.x - p.cx, dy = pos.y - p.cy;
        const d = dx * dx + dy * dy;
        if (d <= r2 && d < nearestD) { nearestD = d; nearest = p; }
      }
      return nearest;
    }

    /** Recoge un objeto del suelo: programa su reaparición (o lo marca gastado), +1 de su item
     *  al inventario (rehidratado del catálogo), libera su tile, pop del sprite y lo destruye. */
    private collectPickup(p: typeof this.groundPickups[0]): void {
      const idx = this.groundPickups.indexOf(p);
      if (idx === -1) return;
      this.groundPickups.splice(idx, 1);
      for (const k of p.tileKeys) this.collisionTiles.delete(k);   // libera el paso
      if (this.cachedNearPickup === p) this.cachedNearPickup = null;
      // Reaparece o queda gastado (flag de PERSONAJE) según la misión de Kugo.
      this.onGroundPickupCollected(p);

      const item = hydrateItem({ id: `pick-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: p.itemName, sum: 1 });
      this.reg.inventory?.addOrDropToWorld(item);
      this.reg.audio?.play('pickup');

      const sp = p.sprite;   // pop: sube y se desvanece antes de destruirse
      this.tweens.add({
        targets: sp, y: sp.y - 12, alpha: 0, scale: sp.scaleX * 1.15, duration: 180, ease: 'Quad.easeOut',
        onComplete: () => sp.destroy(),
      });
    }

    /** Habla con un NPC: si es reclutable y aún no está reclutado, suelta su frase de
     *  reclutamiento y lo desbloquea como personaje (flag global → aparece en el
     *  roster); si no, dice su línea normal. */
    /** Traduce una clave i18n (con params) usando el TranslateService del registro. */
    private t(key: string, params?: object): string {
      return this.reg.translate?.instant(key, params) ?? key;
    }

    /** Nombre del jugador activo (o "viajero"/"traveler" traducido por defecto). */
    private playerName(): string {
      return this.reg.asgard?.selectedPlayer?.name ?? this.t('NPC.DEFAULT_PLAYER_NAME');
    }

    /** NPCs reclutables que de momento NO se reclutan al hablarles (su reclutamiento
     *  llegará más adelante en la historia). Siguen apareciendo y dando misiones. */
    private static readonly RECRUIT_LATER = new Set(['Kugo']);

    /** Reclutables que no aparecen hasta acabar el acto 1 (en 1-1 solo se ve a Kugo). */
    private static readonly ACT1_HIDDEN_RECRUITS = new Set(['Italien', 'Rake']);

    /** ¿Hablarle ahora lo recluta? (reclutable, sin reclutar y no aplazado). */
    private recruitsNow(npc: typeof this.cityNpcs[0]): boolean {
      return !!npc.recruit && !GameScene.RECRUIT_LATER.has(npc.name) && !this.reg.unlocks?.isCharacterUnlocked(npc.name);
    }

    private talkToNpc(npc: typeof this.cityNpcs[0]): void {
      // Mordekai: dador de la primera misión (diálogo según su estado).
      if (npc.name === 'Mordekai') { this.talkToMordekai(); return; }
      // Historia de Italien: la nave estrellada y él mismo (en 1-1 y en su mesa de Asgard).
      if (npc.name === ITALIEN_SHIP_NPC) { this.openItalienShip(); return; }
      if (npc.name === 'Italien' && this.talkToItalienStory()) return;
      // Misión de "ve a hablar con X": se cumple y se cobra aquí mismo. Si además es un
      // reclutable sin reclutar, se recluta igual que con su saludo normal.
      const talkQuest = this.reg.quests?.onTalk(npc.name);
      if (talkQuest) {
        this.reg.quests.claim(talkQuest);
        if (this.recruitsNow(npc)) this.reg.unlocks?.setFlag(npc.recruit!.charFlag, 'global');
        this.reg.dialogue?.show(npc.name, this.t(talkQuest.claimDialogue?.text ?? 'NPC.MORDEKAI_GENERIC_CLAIM', { player: this.playerName() }));
        return;
      }
      // NPC que reparte misiones (Kugo en el capítulo 2): dar / informar / cobrar.
      if (this.reg.quests?.questForGiver(npc.name)) {
        if (this.recruitsNow(npc)) this.reg.unlocks?.setFlag(npc.recruit!.charFlag, 'global');
        this.talkToGiver(npc.name);
        return;
      }
      if (this.recruitsNow(npc)) {
        this.reg.dialogue?.show(npc.name, this.t('NPC.RECRUIT_GREETING', { player: this.playerName() }));
        this.reg.unlocks?.setFlag(npc.recruit!.charFlag, 'global');
        return;
      }
      this.reg.dialogue?.show(npc.name, this.npcLine(npc.name));
    }

    /** Mordekai (Asgard): guía de onboarding. Recorre SU cadena de misiones en orden
     *  (1º abrir el portal recogiendo 5 Piedra + 5 Madera, 2º explorar → estrellas): da y
     *  fija la que toca, informa del progreso, la cobra al completarla y, cuando ya no le
     *  queda ninguna, apunta al combate (1-1, portal oeste).
     *  Portales del hogar: exploración = este (x30), 1-1 = borde este a media altura (x77,y25). */
    private talkToMordekai(): void { this.talkToGiver('Mordekai'); }

    /** Cualquier NPC que reparte misiones (`giver` en QUESTS): la da y fija, informa del
     *  progreso o la cobra. Mordekai (Asgard) y Kugo (1-1, capítulo 2). */
    private talkToGiver(giver: string): void {
      const quests = this.reg.quests;
      const player = this.playerName();
      if (!quests) { this.reg.dialogue?.show(giver, '...'); return; }

      // Líneas PROPIAS de las misiones del onboarding: intro (al darla) y progress (en
      // marcha). Las que no estén aquí caen a una línea genérica construida con su
      // `track`, así cualquier misión nueva suya funciona sin tocar esto. El cobro usa
      // el `claimDialogue` de la propia misión.
      const LINES: Record<string, { intro: string; progress: string }> = {
        recoge_materiales:  { intro: 'NPC.MORDEKAI_COLLECT_INTRO', progress: 'NPC.MORDEKAI_COLLECT_PROGRESS' },
        caza_slimes:        { intro: 'NPC.MORDEKAI_PORTAL_OPEN',   progress: 'NPC.MORDEKAI_HUNT_PROGRESS' },
        noexp_mesa_trabajo: { intro: 'NPC.MORDEKAI_BENCH_INTRO',   progress: 'NPC.MORDEKAI_BENCH_PROGRESS' },
        primeras_estrellas: { intro: 'NPC.MORDEKAI_INTRO',         progress: 'NPC.MORDEKAI_PROGRESS' },
        noexp_kugo:         { intro: 'NPC.MORDEKAI_KUGO_INTRO',    progress: 'NPC.MORDEKAI_KUGO_PROGRESS' },
        kugo_refugio:       { intro: 'NPC.KUGO_REFUGIO_INTRO',     progress: 'NPC.KUGO_REFUGIO_PROGRESS' },
        kugo_forja:         { intro: 'NPC.KUGO_FORJA_INTRO',       progress: 'NPC.KUGO_FORJA_PROGRESS' },
        kugo_barra:         { intro: 'NPC.KUGO_BARRA_INTRO',       progress: 'NPC.KUGO_BARRA_PROGRESS' },
        kugo_ratas:         { intro: 'NPC.KUGO_RATAS_INTRO',       progress: 'NPC.KUGO_RATAS_PROGRESS' },
      };

      // Su misión vigente — la MISMA que decide el marcador !/? de su cabeza: la primera
      // entregable y, si no hay, la primera disponible de la cadena activa. Antes esto
      // era una lista de ids a mano, así que las misiones posteriores de la cadena no se
      // podían ni dar ni cobrar hablándole.
      const def = quests.questForGiver(giver);
      if (!def) {
        // Sin misiones pendientes: Mordekai apunta al combate (1-1); el resto, su línea.
        this.reg.dialogue?.show(giver, giver === 'Mordekai' ? this.t('NPC.MORDEKAI_DONE', { player }) : this.npcLine(giver));
        return;
      }

      const line = LINES[def.id];
      const params = {
        player,
        prog: quests.progressOf(def),
        goal: quests.goalOf(def),
        task: this.t(def.track ?? def.name),
      };

      // Objetivo alcanzado → cobra aquí mismo (misma vía que "Completar" en la ventana).
      if (quests.isClaimable(def)) {
        quests.claim(def);
        this.reg.dialogue?.show(def.claimDialogue?.speaker ?? giver, this.t(def.claimDialogue?.text ?? 'NPC.MORDEKAI_GENERIC_CLAIM', params));
      } else if (params.prog > 0 || quests.isActive(def)) {
        this.reg.dialogue?.show(giver, this.t(line?.progress ?? 'NPC.MORDEKAI_GENERIC_PROGRESS', params));
      } else {
        quests.activate(def);                                                   // primera vez → dar y fijar
        this.reg.dialogue?.show(giver, this.t(line?.intro ?? 'NPC.MORDEKAI_GENERIC_INTRO', params));
        this.refillSpawnGroups();   // sus enemigos (`fromQuestGiven`) salen ya, no al siguiente tic
      }
    }

    /** Línea que dice un NPC al hablarle. Kugo saluda al jugador por su nombre. */
    private npcLine(name: string): string {
      const player = this.playerName();
      switch (name) {
        case 'Kugo':    return this.t('NPC.KUGO_LINE', { player });
        case 'Italien': return this.t('NPC.ITALIEN_LINE', { player });
        case 'Rake':    return this.t('NPC.RAKE_LINE', { player });
        default:        return '...';
      }
    }

    /** Crea un cofre de ciudad (fijo o construido) en (x,y) px: sprite, colisión y
     *  sincronización con la ventana compartida. Ambos abren el mismo almacén.
     *  Devuelve el entry y un unsub del sync de frame (para quitarlo en caliente). */
    private addTownChest(x: number, y: number, chestId: string): {
      entry: ActiveChest;
      isOpenUnsub: () => void;
    } {
      const col = 5;   // Cofre 6 (chests.png: columna 5 → idle, anim col+10/+20/+30)

      const sprite = this.add.sprite(x, y, 'chests', col);
      sprite.setScale(4);
      sprite.setDepth(2);

      // Colisión: el sprite ocupa 128×128 px centrado en (x, y)
      const blocked = this.computeFootprintTiles(x, y, (32 * 4) / 2);
      for (const k of blocked) this.collisionTiles.add(k);

      const entry = { sprite, col, blocked, opening: false, isTownChest: true, chestId };
      this.activeChests.push(entry);

      // Al terminar la animación: permite reabrir (la ventana ya controla el frame)
      sprite.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
        entry.opening = false;
      });

      // Sincroniza el frame con el estado de la ventana Angular: se ve ABIERTO solo
      // si la ventana abierta es la de ESTE cofre (col+30 = último frame; col = cerrado).
      const isOpenSub = this.reg.summon.townChestIsOpen$.subscribe(openId => {
        // Guarda anti-crash: townChestIsOpen$ es un servicio global que sobrevive a los
        // restart de escena; si esta suscripción no se limpió a tiempo puede dispararse
        // sobre un sprite ya destruido (textura sin frames → setFrame peta con 'cutWidth').
        if (!sprite.active || !sprite.scene) return;
        sprite.setFrame(openId === chestId ? col + 30 : col);
      });
      const isOpenUnsub = () => isOpenSub.unsubscribe();
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, isOpenUnsub);

      return { entry, isOpenUnsub };
    }

    // ─────────────────────────── Construcción de ciudad ───────────────────────────

    /** Lista de tiles `${x},${y}` cubiertas por una caja de lado 2·half px centrada en (x,y). */
    private computeFootprintTiles(centerX: number, centerY: number, half: number): string[] {
      return this.computeRectTiles(centerX - half, centerY - half, centerX + half, centerY + half);
    }

    /** Tiles sólidos de un edificio: su `hitbox` (px de la textura, escalado) o, sin
     *  ella, el frame entero. La hitbox se mide desde la esquina del frame REAL del
     *  sprite (puede no ser cuadrado, p.ej. la mesa de trabajo 34×25). */
    private buildingCollisionTiles(def: BuildableDef, sprite: Phaser.GameObjects.Sprite): string[] {
      const hb = def.hitbox;
      if (!hb) return this.computeFootprintTiles(sprite.x, sprite.y, (def.frameSize * def.scale) / 2);
      const left = sprite.x - sprite.displayWidth  / 2 + hb.x * def.scale;
      const top  = sprite.y - sprite.displayHeight / 2 + hb.y * def.scale;
      return this.computeRectTiles(left, top, left + hb.w * def.scale, top + hb.h * def.scale);
    }

    private computeRectTiles(left: number, top: number, right: number, bottom: number): string[] {
      const TS  = GameScene.TILE_SIZE;
      const tx0 = Math.floor(left / TS);
      const tx1 = Math.floor((right - 1) / TS);
      const ty0 = Math.floor(top / TS);
      const ty1 = Math.floor((bottom - 1) / TS);
      const tiles: string[] = [];
      for (let tx = tx0; tx <= tx1; tx++) {
        for (let ty = ty0; ty <= ty1; ty++) tiles.push(`${tx},${ty}`);
      }
      return tiles;
    }

    /** Tiles ocupados por el jugador y los NPCs de ciudad, para impedir construir
     *  encima de ellos. Ambos colisionan por su CENTRO; bloqueamos su tile de pies y
     *  el de encima (el cuerpo del sprite LPC es alto y se solaparía con la construcción). */
    private occupantTiles(): Set<string> {
      const TS = GameScene.TILE_SIZE;
      const tiles = new Set<string>();
      const add = (px: number, py: number) => {
        const tx = Math.floor(px / TS), ty = Math.floor(py / TS);
        tiles.add(`${tx},${ty}`);
        tiles.add(`${tx},${ty - 1}`);
      };
      const pos = this.player.getPosition();
      add(pos.x, pos.y);
      for (const npc of this.cityNpcs) add(npc.x, npc.y);
      // Construcciones que se pisan (tierra de labranza): no colisionan, pero no se
      // construye encima de ellas.
      for (const pb of this.placedBuildings) {
        const d = this.reg.cityBuild?.def(pb.building.type);
        if (d?.walkable) for (const k of this.computeFootprintTiles(pb.sprite.x, pb.sprite.y, (d.frameSize * d.scale) / 2)) tiles.add(k);
      }
      return tiles;
    }

    /** Centro en px de la construcción cuyo tile-ancla es (tileX, tileY). */
    private buildingCenterPx(tileX: number, tileY: number): { x: number; y: number } {
      const TS = GameScene.TILE_SIZE;
      return { x: tileX * TS + TS / 2, y: tileY * TS + TS / 2 };
    }

    /** ¿Se puede construir en esta casilla? Solo dentro del NÚCLEO de Asgard (la nave); el
     *  anillo de bioma que lo rodea no es edificable. */
    private inBuildArea(tx: number, ty: number): boolean {
      const c = ASGARD_CORE;
      return tx >= c.x && ty >= c.y && tx < c.x + c.w && ty < c.y + c.h;
    }

    /** Construcciones de Asgard que llevan matitas de hierba al pie (ver ground-blend.ts). */
    private static readonly BLENDED_BUILDS = ['stable', 'windmill', 'shop'];

    /** Coloca una construcción persistida (al entrar en la ciudad). */
    private spawnBuilding(b: PlacedBuilding): void {
      const def = this.reg.cityBuild?.def(b.type);
      if (!def) { console.warn(`spawnBuilding: tipo "${b.type}" desconocido`); return; }
      const { x, y } = this.buildingCenterPx(b.tileX, b.tileY);
      const building = { ...b };
      if (def.isTownChest) {
        const { entry, isOpenUnsub } = this.addTownChest(x, y, building.id ?? HOME_CHEST_ID);
        this.placedBuildings.push({ building, sprite: entry.sprite, blocked: entry.blocked, chestEntry: entry, isOpenUnsub });
      } else {
        const sprite = this.add.sprite(x, y, def.spriteKey, def.frame);
        sprite.setScale(def.scale);
        // Orden por Y como el jugador y los recursos: profundidad = base del dibujo
        // (fondo de la hitbox si la tiene). Así, al acercarse por arriba, el jugador
        // queda DETRÁS del edificio.
        sprite.setDepth(def.hitbox
          ? y - sprite.displayHeight / 2 + (def.hitbox.y + def.hitbox.h) * def.scale
          : y + sprite.displayHeight / 2);
        if (def.animFrames) this.ensureSheetBuildAnim(def);
        if (def.animKey && this.anims.exists(def.animKey)) {
          if (def.animIntermittent) this.playIntermittent(sprite, def.animKey, def.animIntermittent);
          else sprite.play(def.animKey);
        }
        // Sombra de elipse bajo la base del sprite (todos salvo shadow: false).
        let shadow: Phaser.GameObjects.Ellipse | undefined;
        if (def.shadow !== false) {
          const baseY = sprite.y + sprite.displayHeight / 2 + (def.shadowOffsetY ?? 0) * def.scale;
          shadow = this.add.ellipse(sprite.x + (def.shadowOffsetX ?? 0) * def.scale, baseY - sprite.displayHeight * 0.06,
            sprite.displayWidth * (def.shadowWidth ?? 0.5), sprite.displayHeight * (def.shadowHeight ?? 0.16), 0x000000, 0.28);
          shadow.setDepth(1.9);   // sobre el suelo, bajo todo lo que se ordena por Y
        }
        // Los edificios con ventana (fragua, fundición, tienda…) se pulsan para abrir
        // su menú: los marcamos interactivos para que los controles móviles
        // (joystick/ataque ocupan media pantalla) ignoren el toque que cae sobre ellos
        // y no disparen movimiento/ataque al abrir la ventana.
        if (def.opensWindow) {
          sprite.setInteractive();
          sprite.setData('blockControls', true);
        }
        // Pisable (tierra de labranza): sin colisión y al ras del suelo (bajo todo).
        if (def.walkable) sprite.setDepth(1.8);
        const blocked = def.walkable ? [] : this.buildingCollisionTiles(def, sprite);
        for (const k of blocked) this.collisionTiles.add(k);
        const decor = b.type === 'stable' ? attachStableDecor(this, sprite)
          : b.type === 'windmill' ? attachWindmillWind(this, sprite) : null;
        // Edificios «de verdad» (no mesas, vallas ni parcelas): unas matitas al pie, como los del mapa.
        // Solo en el tramo de su hitbox: el dibujo lleva aire a los lados (aspas del molino, alero).
        const blend = GameScene.BLENDED_BUILDS.includes(b.type)
          ? addGroundBlend(this, this.currentMap, sprite, 3, def.hitbox
              ? { from: def.hitbox.x * def.scale / sprite.displayWidth, to: (def.hitbox.x + def.hitbox.w) * def.scale / sprite.displayWidth }
              : undefined)
          : null;
        const pb = { building, sprite, blocked, shadow, decor, blend };
        this.placedBuildings.push(pb);
        if (def.autotileFence) this.refreshFences();
        if (b.type === 'farmland') this.refreshFarmBeds();
        // Si es una forja y ya se está produciendo, nace encendida.
        if (def.litAnimKey && this.reg.forge?.anyProducing$.value) this.setStationLit(pb, true);
      }
    }

    private initBuildClearedListener(): void {
      const cityBuild = this.reg.cityBuild;
      if (!cityBuild) return;
      this.clearedSub = cityBuild.cleared$.subscribe(() => this.removePlacedBuildings());
      // El fuego de las forjas se enciende mientras PRODUCEN (no al abrir/tocar el menú).
      // Al cambiar el estado de producción, enciende/apaga todas las forjas colocadas.
      // Cada forja construida tiene su propia forja (ForgeService.selectForBuilding):
      // su fuego se enciende solo mientras ESA produce.
      this.forgeProducingSub = this.reg.forge?.producingBuildings$.subscribe(ids => {
        this.setForgesLit(ids);
      }) ?? null;
    }

    /** Letrero de las forjas colocadas: aro que se llena con la barra en curso y, si en
     *  la salida hay barras hechas, su icono con «×N». Se oculta si no hay nada. */
    private updateForgeBadges(): void {
      const forge = this.reg.forge;
      if (!forge) return;
      for (const pb of this.placedBuildings) {
        if (pb.building.type !== 'forge' || !pb.sprite.active) continue;
        const st = forge.buildingStatus(pb.building.id);
        const b = pb.badge ?? (pb.badge = {
          ring: this.add.graphics().setDepth(6000),
          icon: this.add.image(0, 0, '__MISSING').setDepth(6001).setVisible(false),
          text: this.add.text(0, 0, '', { fontFamily: 'Arial', fontStyle: 'bold', fontSize: '18px', color: '#ffffff', stroke: '#000000', strokeThickness: 4 })
            .setOrigin(0, 0.5).setDepth(6001).setVisible(false),
          iconKey: '',
        });
        const top = pb.sprite.getBounds().top, cx = pb.sprite.x;
        const hasOut = st.outCount > 0 && !!st.outIcon;
        // Aro + (icono ×N) en una fila centrada sobre el tejado de la forja, a escala del
        // propio edificio (así se ve igual con cualquier zoom de cámara).
        const SW = pb.sprite.displayWidth;
        const R = Math.round(SW * 0.13), gap = Math.round(SW * 0.06), iconS = Math.round(SW * 0.42);
        const fsz = Math.round(SW * 0.2);
        if (b.text.style.fontSize !== `${fsz}px`) b.text.setFontSize(fsz).setStroke('#000000', Math.max(3, Math.round(fsz * 0.22)));
        const textW = hasOut ? (b.text.setText(`×${st.outCount}`), b.text.width) : 0;
        // Fila FIJA (aro + hueco + icono): el aro siempre a la izquierda y el icono siempre
        // en el mismo sitio, aparezca o no el otro.
        // Centrada sobre el CUERPO de piedra (el dibujo va de x 8 a 55 de 64: el fuelle de la
        // derecha lo descentra) contando un hueco fijo para «×NN», así no baila con el número.
        void textW;
        const textReserve = Math.round(fsz * 1.6);
        const rowW = R * 2 + gap + iconS + 2 + textReserve;
        const bodyCx = cx + (31.5 / 64 - 0.5) * SW - SW * 0.04;
        let x = bodyCx - rowW / 2;
        // Un pelín más abajo: el PNG trae 11 px vacíos arriba (de 64); se pega a la chimenea.
        const y = top + (11 / 64) * pb.sprite.displayHeight - R - 4;
        b.ring.clear();
        if (st.producing) {
          // Donut «kawaii»: anillo claro con progreso dorado y contorno NEGRO grueso por
          // fuera y por dentro (como un sticker), sin relleno en el centro.
          const th = Math.max(5, Math.round(R * 0.45));
          const ol = Math.max(2, Math.round(R * 0.16));   // grosor del contorno negro
          const cxr = x + R;
          b.ring.lineStyle(th, 0x2a2420, 0.55).strokeCircle(cxr, y, R);         // pista (oscura translúcida)
          if (st.frac > 0) {
            // Color según lo que lleva: rojo → amarillo → verde (degradado continuo).
            const k = st.frac, lerp = (u: number, v: number, t: number) => Math.round(u + (v - u) * t);
            const [r0, g0, b0] = k < 0.5 ? [0xe8, 0x3b, 0x3b] : [0xff, 0xc8, 0x2e];
            const [r1, g1, b1] = k < 0.5 ? [0xff, 0xc8, 0x2e] : [0x4c, 0xc9, 0x4a];
            const t2 = k < 0.5 ? k / 0.5 : (k - 0.5) / 0.5;
            const col = (lerp(r0, r1, t2) << 16) | (lerp(g0, g1, t2) << 8) | lerp(b0, b1, t2);
            b.ring.lineStyle(th, col, 1).beginPath()
              .arc(cxr, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * st.frac, false).strokePath();
          }
          b.ring.lineStyle(ol, 0x1a1210, 1).strokeCircle(cxr, y, R + th / 2);   // borde de fuera
          b.ring.lineStyle(ol, 0x1a1210, 1).strokeCircle(cxr, y, R - th / 2);   // borde de dentro
          b.ring.fillStyle(0xffffff, 0.85).fillCircle(cxr - R * 0.42, y - R * 0.62, Math.max(1.5, ol * 0.6)); // brillito
        }
        x += R * 2 + gap;
        if (hasOut) {
          const key = 'forgeOut:' + st.outIcon;
          if (!this.textures.exists(key)) {
            if (!this.load.isLoading()) { this.load.image(key, st.outIcon!); this.load.start(); }
          } else if (b.iconKey !== key) { b.icon.setTexture(key); b.iconKey = key; }
          const ok = b.iconKey === key;
          b.icon.setVisible(ok).setDisplaySize(iconS, iconS).setPosition(x + iconS / 2, y);
          b.text.setVisible(ok).setPosition(x + iconS + 2, y);
        } else {
          b.icon.setVisible(false);
          b.text.setVisible(false);
        }
      }
    }

    /** Enciende/apaga el fuego de TODAS las forjas colocadas (estaciones con litAnimKey). */
    private setForgesLit(producingIds: string[]): void {
      for (const pb of this.placedBuildings) {
        const def = this.reg.cityBuild?.def(pb.building.type);
        if (def?.litAnimKey) this.setStationLit(pb, producingIds.includes(pb.building.id));
      }
    }

    /** Quita en caliente todo lo construido por el jugador (no el cofre fijo). */
    private removePlacedBuildings(): void {
      for (const pb of [...this.placedBuildings]) this.detachPlacedBuilding(pb);
      // Si la ventana del cofre seguía abierta por un cofre construido, el loop
      // de update() la cerrará al no encontrar ningún cofre de ciudad cercano.
    }

    /** Quita de la escena UN edificio colocado (sprite + colisión + registro),
     *  sin tocar la persistencia. Usado por "borrar todo" y por "mover edificio". */
    private detachPlacedBuilding(pb: typeof this.placedBuildings[0]): void {
      pb.isOpenUnsub?.();
      // No dejar referencias a un sprite a punto de destruirse (evita encender/apagar
      // una estación ya borrada o movida).
      if (this.pendingLitBuilding === pb) this.pendingLitBuilding = null;
      if (this.litBuilding === pb)        this.litBuilding = null;
      pb.sprite.destroy();
      pb.shadow?.destroy();
      pb.decor?.destroy();
      pb.blend?.destroy();
      if (pb.badge) { pb.badge.ring.destroy(); pb.badge.icon.destroy(); pb.badge.text.destroy(); pb.badge = undefined; }
      for (const k of pb.blocked) this.collisionTiles.delete(k);
      if (pb.chestEntry) {
        const i = this.activeChests.indexOf(pb.chestEntry);
        if (i !== -1) this.activeChests.splice(i, 1);
      }
      const j = this.placedBuildings.indexOf(pb);
      if (j !== -1) this.placedBuildings.splice(j, 1);
      if (pb.building.type === 'fence') this.refreshFences();
      if (pb.building.type === 'farmland') this.refreshFarmBeds();
    }

    /** Vallas unidas: cada pieza elige su fotograma de fence.png (bloque 3×3: 0 esq. sup-izq,
     *  1 tramo arriba, 2 esq. sup-dcha, 3 lado izq., 5 lado dcho., 6 esq. inf-izq, 7 tramo
     *  abajo, 8 esq. inf-dcha) según las vallas vecinas. Los tramos rectos miran a qué lado
     *  dobla la valla en sus extremos para pegarse al borde correcto de la casilla. */
    private refreshFences(): void {
      const fences = this.placedBuildings.filter(pb => pb.building.type === 'fence');
      const at = new Set(fences.map(pb => `${pb.building.tileX},${pb.building.tileY}`));
      const has = (x: number, y: number) => at.has(`${x},${y}`);
      /** Recorre el tramo recto en (dx,dy) hasta su extremo y dice si allí dobla hacia (ox,oy). */
      const endTurns = (x: number, y: number, dx: number, dy: number, ox: number, oy: number): boolean => {
        while (has(x + dx, y + dy)) { x += dx; y += dy; }
        return has(x + ox, y + oy);
      };
      for (const pb of fences) {
        const { tileX: x, tileY: y } = pb.building;
        const N = has(x, y - 1), S = has(x, y + 1), E = has(x + 1, y), W = has(x - 1, y);
        let f = 1;
        if (E && S && !W && !N) f = 0;
        else if (W && S && !E && !N) f = 2;
        else if (E && N && !W && !S) f = 6;
        else if (W && N && !E && !S) f = 8;
        else if ((N || S) && !E && !W) {
          // Vertical: lado derecho si en algún extremo dobla hacia el oeste.
          f = (endTurns(x, y, 0, -1, -1, 0) || endTurns(x, y, 0, 1, -1, 0)) ? 5 : 3;
        } else {
          // Horizontal (o suelta/cruce): abajo si en algún extremo dobla hacia el norte.
          f = (endTurns(x, y, -1, 0, 0, -1) || endTurns(x, y, 1, 0, 0, -1)) ? 7 : 1;
        }
        if (pb.sprite.frame.name !== String(f)) pb.sprite.setFrame(f);
      }
    }

    /** Pasa al huerto las tierras de labranza construidas (centro y base en px). */
    private refreshFarmBeds(): void {
      if (!this.farmPlots) return;
      const beds = this.placedBuildings
        .filter(pb => pb.building.type === 'farmland' && pb.building.id && pb.sprite.active)
        .map(pb => ({ id: pb.building.id!, cx: pb.sprite.x, cy: pb.sprite.y, bottom: pb.sprite.y + pb.sprite.displayHeight / 2 }));
      this.farmPlots.setBeds(beds);
    }

    /** Modo "mover edificio": al pinchar, busca un edificio bajo el puntero y lo edita. */
    private handleMoveSelect(pointer: Phaser.Input.Pointer): void {
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const pb = this.placedBuildings.find(b => b.sprite.getBounds().contains(world.x, world.y));
      this.moveSelecting = false;
      this.reg.cityBuild.cancelMoveMode();
      if (!pb) return;   // pinchó fuera de un edificio → salir del modo mover
      this.beginMoveBuilding(pb);
    }

    /** Saca el edificio de la escena y arranca el ghost en su posición (modo reubicar). */
    private beginMoveBuilding(pb: typeof this.placedBuildings[0]): void {
      const def = this.reg.cityBuild.def(pb.building.type);
      if (!def) return;
      const original = { ...pb.building };
      this.detachPlacedBuilding(pb);
      this.startBuildPlacement(def, original);
    }

    /** Modo "borrar edificio": al pinchar, pide confirmación para el edificio tocado. */
    private handleDeleteSelect(pointer: Phaser.Input.Pointer): void {
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const pb = this.placedBuildings.find(b => b.sprite.getBounds().contains(world.x, world.y));
      this.deleteSelecting = false;
      this.reg.cityBuild.cancelDeleteMode();
      if (!pb) return;   // pinchó fuera de un edificio → salir del modo borrar
      this.reg.cityBuild.requestDelete({ ...pb.building });   // abre el modal de confirmación
    }

    /** Capataz de la mina automática, de pie en la casilla `mineForeman` del mapa (cavernas).
     *  Es un objeto fijo con ventana, como el cofre del mapa: acercarse y pulsar acción (o
     *  tocarlo) abre la ventana de la mina. Bloquea su casilla. */
    private spawnMineForeman(): void {
      const at = this.currentMapConfig.mineForeman;
      if (!at || !this.currentMap || !this.textures.exists('mine_foreman')) return;
      const TS = GameScene.TILE_SIZE;
      const x = at.x * TS + TS / 2, y = (at.y + 1) * TS;
      this.mineForeman = this.add.image(x, y, 'mine_foreman').setOrigin(0.5, 0.92).setScale(2).setDepth(y);
      this.collisionTiles.add(`${at.x},${at.y}`);
    }

    /** Roca de mena o gema que ocupa esa casilla (su huella es de 2×2), o null. */
    private oreNodeAt(x: number, y: number): HarvestNode | null {
      const k = `${x},${y}`;
      return this.nodes.find(n => (n.kind === 'rock' || n.kind === 'gem') && n.tileKeys.includes(k)) ?? null;
    }

    /** Quita la roca de esa casilla sin dar botín ni experiencia (un taladro ocupa su sitio). */
    private removeOreNodeAt(x: number, y: number): void {
      const node = this.oreNodeAt(x, y);
      if (!node) return;
      this.nodes.splice(this.nodes.indexOf(node), 1);
      if (node.axeHint) { this.tweens.killTweensOf(node.axeHint); node.axeHint.destroy(); node.axeHint = undefined; }
      this.destroyNodeHpBar(node);
      for (const k of node.tileKeys) this.collisionTiles.delete(k);
      this.spawnDebris(node.sprite.x, node.sprite.y - GameScene.TILE_SIZE * 0.8, 10, HARVEST_KINDS[node.kind].debris);
      this.tweens.killTweensOf(node.sprite);
      node.sprite.destroy();
      node.shadow?.destroy();
    }

    /** Cueva automática (mapas con `caveWorks`): tolva fija junto a la entrada y todo lo que
     *  el jugador haya montado (taladros, raíles, gólems). Ver cave-works.ts. */
    private spawnCaveWorks(): void {
      const cfg = this.currentMapConfig.caveWorks, svc = this.reg.caveWorks;
      if (!cfg || !svc || !this.currentMap) return;
      const map = this.currentMap, TS = GameScene.TILE_SIZE;
      svc.enter(this.currentMapConfig.id, {
        ore: miningTier(this.currentMapConfig.mineTier).dropName,
        gem: gemTier(this.currentMapConfig.gemTier)?.dropName ?? null,
        tier: this.currentMapConfig.mineTier ?? 1,
        hopper: cfg.hopper,
      });
      const veins = new Map<string, CaveVein>();
      for (const t of this.mapZones.tiles.minerales ?? []) veins.set(`${t.x},${t.y}`, 'ore');
      for (const t of this.mapZones.tiles.gemas ?? []) veins.set(`${t.x},${t.y}`, 'gem');
      const veinTiles = [...(this.mapZones.tiles.minerales ?? []), ...(this.mapZones.tiles.gemas ?? [])];
      this.caveWorks = new CaveWorks(this, svc, {
        TS, mapW: map.width, mapH: map.height,
        isBlocked: (x, y) => x < 0 || y < 0 || x >= map.width || y >= map.height || this.collisionTiles.has(`${x},${y}`),
        veinAt: (x, y) => veins.get(`${x},${y}`) ?? null,
        veinTiles: () => veinTiles,
        rockAt: (x, y) => { const n = this.oreNodeAt(x, y); return n ? (n.kind === 'gem' ? 'gem' : 'ore') : null; },
        takeRock: (x, y) => this.removeOreNodeAt(x, y),
        setBlocked: (x, y, on) => { if (on) this.collisionTiles.add(`${x},${y}`); else this.collisionTiles.delete(`${x},${y}`); },
        playerPos: () => this.player.getPosition(),
        openWindow: () => this.reg.cityBuild.requestOpenWindow('caveWorks'),
        t: (key, params) => this.reg.translate?.instant(key, params) ?? key,
        sfx: id => this.reg.audio?.play(id as any),
      });
    }

    /** Cofre central del mapa (cofre 2 = col 1) en el centro. Bloquea su huella. */
    private spawnMapChest(): void {
      if (!this.currentMap) return;
      if (this.currentMapConfig.id === 'hogar') return;   // en Asgard no hay mejoras de mapa
      if (this.currentMapConfig.id === REFUGIO_MAP_ID) return;   // en 1-1 las mejoras de mapa están en el refugio
      const TS = GameScene.TILE_SIZE;
      // Centro del mapa desplazado a la derecha (el spawn del jugador cae en el centro).
      const x = (this.currentMap.width  * TS) / 2 + TS * 6;
      const y = (this.currentMap.height * TS) / 2;
      const sprite = this.add.sprite(x, y, 'chests', 1);   // 1 = cofre 2, frame cerrado
      sprite.setScale(4);
      sprite.setDepth(2);
      const half = (32 * 4) / 2;
      const blocked = this.computeFootprintTiles(x, y, half);
      for (const k of blocked) this.collisionTiles.add(k);
      this.mapChest = { sprite, blocked };
    }

    /** ¿El jugador está junto al cofre central? (bordes del sprite, como los demás cofres). */
    private nearMapChest(): boolean {
      if (!this.mapChest) return false;
      const pos = this.player.getPosition();
      const range = GameScene.CHEST_INTERACT_RANGE;
      const b = this.mapChest.sprite.getBounds();
      const dx = Math.max(b.left - pos.x, 0, pos.x - b.right);
      const dy = Math.max(b.top  - pos.y, 0, pos.y - b.bottom);
      return dx * dx + dy * dy <= range * range;
    }

    // ── Refugio de 1-1 (capítulo 2) ─────────────────────────────────────────────
    /** Tile de la BASE de las ruinas/refugio (claro del lado izquierdo de 1-1, con su ramal de camino). */
    private static readonly REFUGIO_TILE = { x: 12, y: 46 };

    /** Pinta las ruinas (o el refugio si ya se reconstruyó) y bloquea su base. Solo en 1-1. */
    private spawnRefugio(): void {
      if (this.currentMapConfig.id !== '1-1' || !this.textures.exists('ruin1')) return;
      const TS = GameScene.TILE_SIZE, t = GameScene.REFUGIO_TILE;
      const baseX = t.x * TS + TS / 2, baseY = t.y * TS + TS;
      const ruin = this.add.image(baseX, baseY, 'ruin1').setOrigin(0.5, 0.92).setScale(2.2).setDepth(baseY);
      // Base sólida: 9 de ancho × 4 de alto alrededor del pie de la torre.
      for (let dx = -4; dx <= 4; dx++) for (let dy = -3; dy <= 0; dy++) this.collisionTiles.add(`${t.x + dx},${t.y + dy}`);
      this.refugio = { parts: [ruin], bounds: ruin.getBounds(), built: false, cx: baseX, topY: ruin.getBounds().top };
      if (this.reg.unlocks?.hasFlag(REFUGIO_FLAG)) this.buildRefugio(true);
    }

    /** Ruinas → refugio. PROVISIONAL (hasta tener el dibujo): la misma torre restaurada (tinte
     *  cálido) con tejado a dos aguas y una puerta iluminada. `instant` = al cargar el mapa. */
    private buildRefugio(instant = false): void {
      const rf = this.refugio;
      if (!rf || rf.built) return;
      rf.built = true;
      const ruin = rf.parts[0] as Phaser.GameObjects.Image;
      ruin.setTint(0xffe2b8);
      const b = ruin.getBounds();
      const roof = this.add.graphics().setDepth(ruin.depth + 1);
      const w = b.width * 0.62, top = b.top + b.height * 0.08, eave = b.top + b.height * 0.36;
      roof.fillStyle(0x8a4a2a, 1).fillTriangle(rf.cx - w / 2, eave, rf.cx + w / 2, eave, rf.cx, top);
      roof.lineStyle(4, 0x3a2016, 1).strokeTriangle(rf.cx - w / 2, eave, rf.cx + w / 2, eave, rf.cx, top);
      const door = this.add.rectangle(rf.cx, b.bottom - b.height * 0.17, b.width * 0.11, b.height * 0.17, 0xffc66a, 0.9).setDepth(ruin.depth + 1);
      rf.parts.push(roof, door);
      if (!instant) {
        for (const o of [ruin, roof, door]) this.tweens.add({ targets: o, alpha: { from: 0.2, to: 1 }, duration: 500 });
        this.reg.audio?.play('pickup');
      }
    }

    /** Refugio → ruinas otra vez (admin: Avance → Acto 2 → Inicio, con el mapa abierto). */
    private unbuildRefugio(): void {
      const rf = this.refugio;
      if (!rf || !rf.built) return;
      rf.built = false;
      for (const o of rf.parts.splice(1)) o.destroy();
      (rf.parts[0] as Phaser.GameObjects.Image).clearTint();
      if (this.reg.cityBuild?.windowOpen$.value) this.reg.cityBuild.requestCloseWindow();
    }

    /** ¿Junto a las ruinas SIN reconstruir? (bordes del sprite, como los cofres). */
    private nearRuins(): boolean {
      const rf = this.refugio;
      return !!rf && !rf.built && this.nearBounds(rf.bounds);
    }

    /** Objeto fijo que se ABRE con el botón de acción: cofre del mapa o refugio levantado. */
    private nearFixture(): 'mapChest' | 'refugio' | 'farm' | 'mine' | 'caveWorks' | null {
      if (this.mineForeman && this.nearBounds(this.mineForeman.getBounds())) return 'mine';
      if (this.caveWorks?.nearest(this.player.getPosition())) return 'caveWorks';
      if (this.nearMapChest()) return 'mapChest';
      if (this.refugio?.built && this.nearBounds(this.refugio.bounds)) return 'refugio';
      return null;
    }

    /** Abre la ventana del objeto fijo. En la cueva automática, la del taladro, puesto o tolva
     *  que tengas más cerca. */
    private openFixture(f: 'mapChest' | 'refugio' | 'farm' | 'mine' | 'caveWorks'): void {
      if (f === 'caveWorks') this.caveWorks?.openNearest(this.player.getPosition());
      else this.reg.cityBuild.requestOpenWindow(f);
    }

    private nearBounds(b: Phaser.Geom.Rectangle): boolean {
      const pos = this.player.getPosition(), range = GameScene.CHEST_INTERACT_RANGE;
      const dx = Math.max(b.left - pos.x, 0, pos.x - b.right);
      const dy = Math.max(b.top - pos.y, 0, pos.y - b.bottom);
      return dx * dx + dy * dy <= range * range;
    }

    /** Ventana flotante de las ruinas (la misma del portal sellado, con sus textos): pide
     *  el coste y, al pagarlo, marca REFUGIO_FLAG → el refugio aparece (buildRefugio). */
    private updateRuinsWindow(): void {
      const pu = this.reg.portalUnlock, rf = this.refugio;
      if (!pu || !rf) return;
      if (this.reg.unlocks?.hasFlag(REFUGIO_FLAG)) { if (pu.request$.value) pu.close(); return; }
      if (pu.request$.value?.flag !== REFUGIO_FLAG) {
        pu.open({ flag: REFUGIO_FLAG, scope: 'char', cost: REFUGIO_COST.map(c => ({ ...c })), title: 'REFUGIO.RUINS_TITLE', accept: 'REFUGIO.RUINS_ACCEPT' });
      }
      const wv = this.cameras.main.worldView, Z = GameScene.CAMERA_DESIGN_ZOOM;
      pu.setAnchor((rf.cx - wv.x) * Z, (rf.topY + 8 - wv.y) * Z);
    }

    /** Edificios con interior «más grande por dentro» (prueba: el establo/granero). */
    private static readonly INTERIOR_BUILDS: Record<string, InteriorKind> = { stable: 'stable', main_house: 'house' };
    /** Interiores ya montados (uno por tipo), para no reconstruirlos en cada visita. */
    private interiorCache: Partial<Record<InteriorKind, BuildingInterior>> = {};
    /** Edificio por el que se ha entrado al interior actual. */
    private interiorBuilding: typeof this.placedBuildings[0] | null = null;

    /** Fuera: si el PJ empuja hacia arriba pegado a la puerta de un edificio con interior,
     *  entra (sin pantalla de carga: el interior se despliega en la misma escena). */
    private checkInteriorDoors(feet: { x: number; y: number }): void {
      if (this.player.getDirection() !== Direction.UP || !this.gridControls.hasManualInput()) return;
      for (const pb of this.placedBuildings) {
        const kind = GameScene.INTERIOR_BUILDS[pb.building.type];
        if (!kind) continue;
        const def = this.reg.cityBuild?.def(pb.building.type);
        if (!def?.hitbox || !pb.sprite.active) continue;
        const door = BuildingInterior.doorOf(pb.sprite, def.hitbox, def.scale, def.doorX);
        if (Math.abs(feet.x - door.x) > 44 || feet.y < door.y - 12 || feet.y > door.y + GameScene.TILE_SIZE + 10) continue;
        this.interior = this.interiorCache[kind] ??= new BuildingInterior(this, this.currentMap.height, {
          player: this.player,
          followTarget: this.player.getSprite(),
          setCollisionOverride: fn => { this.gridPhysics.collisionOverride = fn; },
          restoreCameraBounds: () => this.applyCameraBounds(this.reg.gameSettings ? this.reg.gameSettings.cameraBounds : true),
        }, kind);
        this.interiorBuilding = pb;
        if (this.reg.cityBuild?.windowOpen$.value) this.reg.cityBuild.requestCloseWindow();
        this.gridPhysics.stop();
        this.interior.enter(pb.sprite, door);
        return;
      }
    }

    /** Edificio con ventana propia (p.ej. tienda) dentro del rango de interacción, o null. */
    private nearestWindowBuilding(): typeof this.placedBuildings[0] | null {
      const pos   = this.player.getPosition();
      // Dentro de un interior, la ventana del edificio se abre desde su mostrador.
      if (this.interior?.inside) {
        return this.interior.nearCounter(pos) ? (this.interiorBuilding ?? null) : null;
      }
      const range = GameScene.CHEST_INTERACT_RANGE;
      for (const pb of this.placedBuildings) {
        const def = this.reg.cityBuild?.def(pb.building.type);
        if (!def?.opensWindow) continue;
        // Distancia a los BORDES del edificio (no al centro): los sprites grandes (la
        // tienda) tienen el centro lejos aunque estés justo al lado. Así el espacio
        // abre la ventana estando pegado, igual que pinchando el edificio.
        const b = pb.sprite.getBounds();
        const dx = Math.max(b.left - pos.x, 0, pos.x - b.right);
        const dy = Math.max(b.top  - pos.y, 0, pos.y - b.bottom);
        if (dx * dx + dy * dy <= range * range) return pb;
      }
      return null;
    }

    /** Si el toque cae sobre algo con ventana propia (cofre del mapa, refugio, edificio
     *  con menú), devuelve la acción que la abre; si no, null. No abre nada por sí sola. */
    private windowTapTarget(pointer: Phaser.Input.Pointer): (() => void) | null {
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      // Cueva automática: tolva, taladros, gólems… y, en modo construir, cualquier casilla.
      const cave = this.caveWorks?.tapTarget(world.x, world.y);
      if (cave) return cave;
      // Capataz de la mina.
      if (this.mineForeman && this.mineForeman.getBounds().contains(world.x, world.y)) {
        return () => this.reg.cityBuild.requestOpenWindow('mine');
      }
      // Cofre central del mapa.
      if (this.mapChest && this.mapChest.sprite.getBounds().contains(world.x, world.y)) {
        return () => this.reg.cityBuild.requestOpenWindow('mapChest');
      }
      // Refugio ya levantado (1-1).
      if (this.refugio?.built && this.refugio.bounds.contains(world.x, world.y)) {
        return () => this.reg.cityBuild.requestOpenWindow('refugio');
      }
      const pb = this.placedBuildings.find(b => b.sprite.getBounds().contains(world.x, world.y));
      if (!pb) return null;
      const def = this.reg.cityBuild.def(pb.building.type);
      if (!def?.opensWindow) return null;
      return () => { if (pb.sprite.active) this.openBuildingWindow(pb); };
    }

    /** Pulsar un edificio con ventana. La FORJA con algo hecho primero entrega lo fundido
     *  (a la mochila) y NO abre su menú; sin nada hecho, abre el menú como siempre. */
    private openBuildingWindow(pb: typeof this.placedBuildings[0]): void {
      if (pb.building.type === 'forge') {
        const got = this.reg.forge?.collectOutput(pb.building.id) ?? 0;
        if (got > 0) { this.reg.audio?.play('pickup'); return; }
      }
      // Estaciones que abren el menú de forja (fragua, fundición…): cada edificio tiene
      // SU forja (material, salida, nivel y talentos propios), no una compartida.
      if (!['shop', 'mapChest', 'refugio', 'workbench', 'sawmill', 'farmland', 'fence', 'windmill', 'stable'].includes(pb.building.type)) {
        this.reg.forge?.selectForBuilding(pb.building.id);
      }
      this.pendingLitBuilding = pb;   // candidata a encender si la ventana se abre
      this.reg.cityBuild.requestOpenWindow(pb.building.type);
    }

    /** Quita de la escena el edificio borrado (confirmado en el modal). */
    private removeBuildingFromScene(b: PlacedBuilding): void {
      const pb = this.placedBuildings.find(
        x => x.building.type === b.type && x.building.tileX === b.tileX && x.building.tileY === b.tileY,
      );
      if (pb) this.detachPlacedBuilding(pb);
    }

    private async initPlacedBuildings(): Promise<void> {
      const list = await this.reg.cityBuild.load();
      for (const b of list) this.spawnBuilding(b);
      this.ensurePlayerOnFreeTile();
    }

    /** Si la casilla del jugador está ocupada (edificio, NPC, recurso, agua…), lo pasa a la
     *  casilla libre más cercana. Se llama al entrar en un mapa / iniciar sesión, cuando ya
     *  están colocados los edificios y personajes, así nunca aparece encima de nada. */
    private ensurePlayerOnFreeTile(): void {
      if (!this.player || !this.currentMap || !this.sys.isActive()) return;
      const TS = GameScene.TILE_SIZE;
      const W = this.currentMap.width, H = this.currentMap.height;
      // Ocupado además de la colisión: los personajes de la ciudad (Mordekai, reclutables;
      // su casilla de pies y la de encima) y el DIBUJO entero de cada edificio (no solo su
      // parte sólida), para no aparecer escondido detrás de un tejado.
      const taken = new Set<string>();
      for (const n of this.cityNpcs) {
        const tx = Math.floor(n.x / TS), ty = Math.floor(n.y / TS);
        taken.add(`${tx},${ty}`); taken.add(`${tx},${ty - 1}`);
      }
      // Portales: alrededor de cada uno, para no aparecer encima y ser teletransportado.
      for (const p of this.activePortals) {
        const { x: px, y: py } = p.config.tilePos;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) taken.add(`${px + dx},${py + dy}`);
      }
      // Enemigos vivos ya colocados: su casilla y las de alrededor.
      for (const e of this.enemies) {
        if (e.isDead) continue;
        const ep = e.getPixelPos();
        const ex = Math.floor(ep.x / TS), ey = Math.floor(ep.y / TS);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) taken.add(`${ex + dx},${ey + dy}`);
      }
      for (const pb of this.placedBuildings) {
        if (this.reg.cityBuild?.def(pb.building.type)?.walkable || !pb.sprite.active) continue;
        const b = pb.sprite.getBounds();
        for (const k of this.computeRectTiles(b.left, b.top, b.right, b.bottom)) taken.add(k);
      }
      // Misma regla que GridPhysics: casilla sin suelo o con tile `collides` = bloqueada.
      const solidMap = (x: number, y: number) => {
        let any = false;
        for (let i = 0; i < this.currentMap.layers.length; i++) {
          const t = this.currentMap.getTileAt(x, y, false, i);
          if (t) { any = true; if (t.properties?.collides) return true; }
        }
        return !any;
      };
      const blocked = (x: number, y: number) =>
        x < 0 || y < 0 || x >= W || y >= H || this.collisionTiles.has(`${x},${y}`) || taken.has(`${x},${y}`) || solidMap(x, y);
      // Casilla real de los pies (el movimiento es por píxeles; GridPhysics usa floor(y/TS)).
      const pos = this.player.getPosition();
      const start = { x: Math.floor(pos.x / TS), y: Math.floor(pos.y / TS) };
      if (!blocked(start.x, start.y)) return;
      // Anillos crecientes alrededor: la libre más cercana (empate → la de abajo, delante
      // de la puerta, que es por donde se "sale" de un edificio).
      for (let r = 1; r <= 20; r++) {
        let best: { x: number; y: number; d: number } | null = null;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = start.x + dx, y = start.y + dy;
          if (blocked(x, y)) continue;
          const d = dx * dx + dy * dy - (dy > 0 ? 0.5 : 0);
          if (!best || d < best.d) best = { x, y, d };
        }
        if (best) {
          // Pies dentro de la casilla elegida (floor(y/TS) === best.y).
          this.player.setTilePos(new Phaser.Math.Vector2(best.x, best.y - 1));
          this.player.setPositionXY(best.x * TS + TS / 2, best.y * TS + TS - 1);
          this.player.syncLayers();
          this.cameras.main.centerOn(best.x * TS + TS / 2, best.y * TS);
          return;
        }
      }
    }

    private initBuildPlacementListener(): void {
      const cityBuild = this.reg.cityBuild;
      if (!cityBuild) return;
      this.placementSub = cityBuild.placementMode$.subscribe(def => {
        if (def) this.startBuildPlacement(def);
        else     this.cancelBuildPlacement();
      });
      this.moveSub = cityBuild.moveMode$.subscribe(active => {
        // Solo se puede mover en la ciudad y sin un ghost ya activo.
        this.moveSelecting = active && this.currentMapConfig.id === 'hogar' && !this.buildPlacement;
      });
      this.deleteSub = cityBuild.deleteMode$.subscribe(active => {
        this.deleteSelecting = active && this.currentMapConfig.id === 'hogar' && !this.buildPlacement;
      });
      // Confirmado el borrado en el modal → quita el edificio de la escena.
      this.removedSub = cityBuild.removed$.subscribe(b => this.removeBuildingFromScene(b));
      // Admin (completar misión de construir): la escena le busca hueco y lo levanta.
      cityBuild.autoPlacer = this.currentMapConfig.id === 'hogar' ? (type => this.autoPlaceBuilding(type)) : null;
    }

    /** Levanta `type` en el primer hueco libre (mismas reglas que el fantasma de
     *  construir), buscando en anillos alrededor de Mordekai. false si no hay sitio. */
    private autoPlaceBuilding(type: string): boolean {
      const def = this.reg.cityBuild?.def(type);
      if (!def || !this.sys.isActive()) return false;
      const TS = GameScene.TILE_SIZE;
      const half = (def.frameSize * def.scale) / 2;
      const occupants = this.occupantTiles();
      const fits = (tx: number, ty: number) => {
        const { x, y } = this.buildingCenterPx(tx, ty);
        const inBounds =
          this.inBuildArea(Math.floor((x - half) / TS), Math.floor((y - half) / TS)) &&
          this.inBuildArea(Math.floor((x + half - 1) / TS), Math.floor((y + half - 1) / TS));
        return inBounds && this.computeFootprintTiles(x, y, half)
          .every(k => !this.collisionTiles.has(k) && !occupants.has(k));
      };
      const anchor = CITY_NPCS.find(n => n.name === 'Mordekai') ?? { tileX: 105, tileY: 67 };
      for (let r = 3; r <= 14; r++) {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;   // solo el anillo r
          const tileX = anchor.tileX + dx, tileY = anchor.tileY + dy;
          if (!fits(tileX, tileY)) continue;
          const b: PlacedBuilding = { type, tileX, tileY };
          this.reg.cityBuild.add(b);
          this.spawnBuilding(b);
          return true;
        }
      }
      return false;
    }

    /** Arranca el ghost de colocación. Si `moving` está, es la reubicación de un
     *  edificio existente (arranca en su tile y al confirmar actualiza en vez de añadir). */
    private startBuildPlacement(def: BuildableDef, moving?: PlacedBuilding): void {
      this.cancelBuildPlacement();
      if (this.currentMapConfig.id !== 'hogar') { this.reg.cityBuild.cancelPlacement(); return; }

      // Ghost inicial: en el tile del edificio que se mueve, o sobre el jugador
      let tileX: number, tileY: number;
      if (moving) {
        tileX = moving.tileX;
        tileY = moving.tileY;
      } else {
        const pos = this.player.getPosition();
        tileX = Math.floor(pos.x / GameScene.TILE_SIZE);
        tileY = Math.floor(pos.y / GameScene.TILE_SIZE);
      }
      const { x, y } = this.buildingCenterPx(tileX, tileY);

      const ghost = this.add.sprite(x, y, def.spriteKey, def.frame);
      ghost.setScale(def.scale);
      ghost.setDepth(9000);
      if (def.animKey && this.anims.exists(def.animKey)) ghost.play(def.animKey);

      const shadow  = this.add.ellipse(x, y, 10, 10, 0x5fd35f, 0.55).setDepth(8999);
      const pillGfx = this.add.graphics();
      const pill    = this.add.container(x, y, [pillGfx]).setDepth(9001);

      this.buildPlacement = { def, ghost, shadow, pill, pillGfx, tileX, tileY, valid: false, dragging: false, moving };
      this.refreshGhost();
    }

    private cancelBuildPlacement(): void {
      const bp = this.buildPlacement;
      if (!bp) return;
      this.buildPlacement = null;
      bp.ghost.destroy();
      bp.shadow.destroy();
      bp.pill.destroy();
      // Cancelar una reubicación sin confirmar → restaurar el edificio en su sitio.
      if (bp.moving) this.spawnBuilding(bp.moving);
    }

    /** Cierra el ghost actual reseteando además el estado del servicio. */
    private closePlacement(): void {
      if (this.reg.cityBuild.placementMode$.value) this.reg.cityBuild.cancelPlacement();
      this.cancelBuildPlacement();
    }

    // Pastilla ✕|✓ (coordenadas de mundo, centrada en el container): dos mitades de
    // madera con marco oscuro, sombra desplazada y flechita hacia el edificio.
    private static readonly PILL_HALF_W = 72;
    private static readonly PILL_H      = 58;

    /** Repinta la pastilla. Con `valid` false la mitad ✓ sale gris (no se puede construir). */
    private drawPlacementPill(g: Phaser.GameObjects.Graphics, valid: boolean): void {
      const W = GameScene.PILL_HALF_W, H = GameScene.PILL_H, O = 4;   // O = grosor del marco
      const x0 = -W, y0 = -H / 2;
      g.clear();
      // Sombra (abajo-derecha) + marco exterior + flechita
      g.fillStyle(0x000000, 0.35);
      g.fillRect(x0 + 6, y0 + 6, W * 2 + O * 2, H + O * 2);
      g.fillStyle(0x3a2c20, 1);
      g.fillRect(x0 - O, y0 - O, W * 2 + O * 2, H + O * 2);
      g.fillTriangle(-12, y0 + H + O - 1, 12, y0 + H + O - 1, 0, y0 + H + O + 14);
      // Mitad ✕ (roja) y mitad ✓ (verde, o gris si no se puede)
      const half = (hx: number, base: number, light: number) => {
        g.fillStyle(base, 1);
        g.fillRect(hx, y0, W, H);
        g.lineStyle(4, light, 1);
        g.strokeRect(hx + 2, y0 + 2, W - 4, H - 4);
      };
      half(x0, 0xa8402f, 0xcf6a55);
      half(0, valid ? 0x5f8f3a : 0x6a6a6a, valid ? 0x86b85a : 0x8a8a8a);
      g.fillStyle(0x3a2c20, 1);
      g.fillRect(-2, y0, 4, H);   // separador
      // Iconos dibujados (nítidos a cualquier escala)
      g.lineStyle(8, 0xffffff, 1);
      const cx = x0 + W / 2;
      g.lineBetween(cx - 12, -12, cx + 12, 12);
      g.lineBetween(cx - 12, 12, cx + 12, -12);
      g.lineStyle(8, valid ? 0xffffff : 0xbbbbbb, 1);
      g.beginPath();
      g.moveTo(W / 2 - 15, 1);
      g.lineTo(W / 2 - 4, 12);
      g.lineTo(W / 2 + 16, -12);
      g.strokePath();
    }

    /** Recalcula validez (colisión + límites) y actualiza sombra de color + pastilla. */
    private refreshGhost(): void {
      const bp = this.buildPlacement;
      if (!bp) return;
      const { x, y } = this.buildingCenterPx(bp.tileX, bp.tileY);
      bp.ghost.setPosition(x, y);

      const half  = (bp.def.frameSize * bp.def.scale) / 2;
      // Casillas que tienen que estar libres: la parte SÓLIDA (hitbox) si la tiene; si no,
      // el cuadrado del frame. Con el cuadrado entero, los edificios grandes (molino ×2.8,
      // ~13×13 casillas con las aspas) casi nunca cabían. Las aspas/tejados pueden quedar
      // por encima de otras cosas, como el jugador al pasar por detrás.
      const tiles = (bp.def.hitbox && !bp.def.walkable)
        ? this.buildingCollisionTiles(bp.def, bp.ghost)
        : this.computeFootprintTiles(x, y, half);
      const inBounds = tiles.every(k => {
        const [tx, ty] = k.split(',').map(Number);
        return this.inBuildArea(tx, ty);
      });
      // No dejar construir encima del jugador ni de otros personajes (NPCs de ciudad).
      const occupants = this.occupantTiles();
      const free = tiles.every(k => !this.collisionTiles.has(k) && !occupants.has(k));
      bp.valid = inBounds && free;

      // El edificio no se tiñe: se ve tal cual (algo más apagado si choca). El color va
      // en la sombra del suelo, bajo su base (mismos ajustes que su sombra real).
      const def = bp.def, g = bp.ghost;
      bp.ghost.setAlpha(bp.valid ? 0.85 : 0.6);
      const baseY = y + g.displayHeight / 2 + (def.shadowOffsetY ?? 0) * def.scale - g.displayHeight * 0.06;
      bp.shadow.setPosition(x + (def.shadowOffsetX ?? 0) * def.scale, baseY);
      bp.shadow.setSize(g.displayWidth * Math.max(0.75, def.shadowWidth ?? 0.5), Math.max(24, g.displayHeight * 0.2));
      bp.shadow.setFillStyle(bp.valid ? 0x5fd35f : 0xff5a4a, bp.valid ? 0.55 : 0.6);

      // Pastilla ✕|✓ encima del edificio (la flechita apunta a él)
      bp.pill.setPosition(x, y - g.displayHeight / 2 - GameScene.PILL_H / 2 - 22);
      this.drawPlacementPill(bp.pillGfx, bp.valid);
    }

    private handleBuildPointer(pointer: Phaser.Input.Pointer): void {
      const bp = this.buildPlacement;
      if (!bp) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);

      // ¿Tocó la pastilla? (hit-test manual en mundo, con algo de margen para el dedo)
      const PAD = 10, W = GameScene.PILL_HALF_W, H = GameScene.PILL_H;
      const dx = world.x - bp.pill.x, dy = world.y - bp.pill.y;
      const inPill   = Math.abs(dy) <= H / 2 + PAD && Math.abs(dx) <= W + PAD;
      const onCancel = inPill && dx < 0;
      const onCheck  = inPill && dx >= 0;
      if (onCheck && !bp.valid) return;   // ✓ gris: no hace nada (ni mueve el fantasma)

      if (onCancel) { this.closePlacement(); return; }
      if (onCheck && bp.valid) { this.confirmBuildPlacement(); return; }

      // Si no, mover el ghost al tile tocado e iniciar el arrastre (pointermove
      // lo seguirá mientras se mantenga pulsado).
      bp.dragging = true;
      this.moveGhostToPointer(pointer);
    }

    /** Mueve el ghost al tile bajo el puntero y reevalúa validez. */
    private moveGhostToPointer(pointer: Phaser.Input.Pointer): void {
      const bp = this.buildPlacement;
      if (!bp) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      bp.tileX = Math.floor(world.x / GameScene.TILE_SIZE);
      bp.tileY = Math.floor(world.y / GameScene.TILE_SIZE);
      this.refreshGhost();
    }

    private confirmBuildPlacement(): void {
      const bp = this.buildPlacement;
      if (!bp || !bp.valid) return;
      // Al mover, conserva el id del edificio original → su almacén (cofre) le sigue.
      const b: PlacedBuilding = { type: bp.def.type, tileX: bp.tileX, tileY: bp.tileY, id: bp.moving?.id };
      if (bp.moving) {
        this.reg.cityBuild.move(bp.moving, { tileX: bp.tileX, tileY: bp.tileY });  // reubica
      } else {
        this.reg.cityBuild.add(b);   // persiste (global, compartido) + notifica a Angular (asigna b.id)
      }
      this.spawnBuilding(b);         // construcción permanente con colisión en su sitio nuevo
      bp.moving = undefined;         // ya gestionado → que el cleanup no restaure el original
      this.closePlacement();         // limpia ghost/botones
    }

    private openChest(chest: typeof this.activeChests[0]): void {
      chest.opening = true;
      chest.sprite.play(`chest_open_${chest.col}`);
      if (chest.isTownChest) {
        this.reg.summon.townChestOpen$.next(chest.chestId ?? HOME_CHEST_ID);
      }
    }

    private summonEnemyAt(enemyType: string, tileX: number, tileY: number): void {
      const cfg = enemyConfigForMap(ENEMY_REGISTRY[enemyType], this.currentMapConfig?.id);
      if (!cfg) { console.warn(`summon: "${enemyType}" no está en ENEMY_REGISTRY`); return; }

      const baseType = cfg.spriteType ?? cfg.type;
      const idleKey  = `${baseType}_idle`;

      if (this.textures.exists(idleKey)) {
        this.animService.registerEnemyAnimations(cfg);
        this.doSummon(cfg, idleKey, tileX, tileY);
        return;
      }

      // Carga dinámica: registra los sprites que falten y espera a que carguen
      let needsLoad = false;
      for (const [action, actionCfg] of Object.entries(cfg.actions) as [string, ActionConfig][]) {
        const key = `${baseType}_${action}`;
        if (!this.textures.exists(key)) {
          const base = cfg.spriteBase ?? `assets/sprites/enemy/${baseType}`;
          this.load.spritesheet(key, `${base}/${actionCfg.filename}.png`, {
            frameWidth: actionCfg.frameWidth,
            frameHeight: actionCfg.frameHeight,
          });
          needsLoad = true;
        }
      }

      if (needsLoad) {
        this.load.once('complete', () => {
          this.animService.registerEnemyAnimations(cfg);
          this.doSummon(cfg, idleKey, tileX, tileY);
        });
        this.load.start();
      } else {
        this.animService.registerEnemyAnimations(cfg);
        this.doSummon(cfg, idleKey, tileX, tileY);
      }
    }

    private doSummon(cfg: EnemyTypeConfig, idleKey: string, tileX: number, tileY: number): void {
      const sprite = this.add.sprite(0, 0, idleKey);
      sprite.setDepth(2);

      const enemy = new Enemy(
        this, sprite,
        new Phaser.Math.Vector2(tileX, tileY),
        this.currentMap,
        cfg,
        'passive',
        12,
        () => {
          const idx = this.enemies.indexOf(enemy);
          if (idx !== -1) this.enemies.splice(idx, 1);
        },
        this.collisionTiles,
      );
      this.enemies.push(enemy);
    }

    private initSkillTargetChecker(): void {
      const skillSvc = this.reg.skillActivation;
      if (!skillSvc) return;
      this.time.addEvent({ delay: 500, loop: true, callback: () => this.recheckSkillTargets() });
      this.events.on('enemyDied', () => this.recheckSkillTargets());
    }

    private recheckSkillTargets(): void {
      const skillSvc = this.reg.skillActivation;
      if (!skillSvc) return;
      const playerPos = this.player.getPosition();
      for (const cfg of Object.values(SKILL_REGISTRY)) {
        if (cfg.effectType === 'buff' || cfg.effectType === 'dash' || cfg.effectType === 'beam' || cfg.target === 'self') { skillSvc.setTargetAvailable(cfg.abilityId, true); continue; }
        // Los ataques de espada alcanzan justo su `range` (sin el ×3 del resto).
        const rangePx = GameScene.TILE_SIZE * cfg.range * (cfg.effectType === 'blade' ? 1 : 3);
        const has = this.enemies.some(e => {
          if (e.isDead) return false;
          const p = e.getPixelPos();
          const dx = p.x - playerPos.x, dy = p.y - playerPos.y;
          return dx * dx + dy * dy <= rangePx * rangePx;
        });
        skillSvc.setTargetAvailable(cfg.abilityId, has);
      }
    }

    private registerSkillAnimations(): void {
      for (const cfg of Object.values(SKILL_REGISTRY)) {
        const animKey = cfg.spriteKey;
        if (this.anims.exists(animKey)) continue;
        // Si existe una textura con la propia spriteKey → es un spritesheet (frames numerados 0..N-1).
        // Si no → frames sueltos (una textura por frame: `${animKey}_${i}`).
        let frames;
        if (this.textures.exists(animKey)) {
          frames = this.anims.generateFrameNumbers(animKey, { start: 0, end: cfg.frameCount - 1 });
        } else {
          frames = [];
          for (let i = 1; i <= cfg.frameCount; i++) {
            if (this.textures.exists(`${animKey}_${i}`)) frames.push({ key: `${animKey}_${i}` });
          }
        }
        if (frames.length) {
          this.anims.create({ key: animKey, frames, frameRate: cfg.frameRate, repeat: -1 });
        }
      }
    }

    private initSkillListener(): void {
      const skillSvc = this.reg.skillActivation;
      if (!skillSvc) return;
      this.skillSub = skillSvc.activate$.subscribe(({ abilityId, damage }) => this.executeSkill(abilityId, damage));
    }

    private executeSkill(abilityId: string, damage: number): void {
      const cfg = SKILL_REGISTRY[abilityId];
      if (!cfg) return;
      // Progresión 2026-12-03: el daño llega como la POTENCIA del nodo (effect.base) y
      // se convierte en % del daño del arma de su escuela (skillDamagePercent): las
      // habilidades escalan con el personaje en vez de pegar un número fijo.
      damage = this.skillDamageFor(abilityId, damage);
      // Habilidad exclusiva de otro personaje: no hace nada (y no gasta).
      if (cfg.onlyFor && cfg.onlyFor !== this.reg.asgard?.selectedPlayer?.name) {
        this.reg.skillActivation?.refundCooldown(abilityId);
        return;
      }
      // «¡Al ataque!» sin aliados en el mapa: no hace nada (y no gasta).
      if (abilityId === ALLY_RALLY_ID && !this.allyFighters.length) {
        this.reg.skillActivation?.refundCooldown(abilityId);
        const pp = this.player.getPosition();
        spawnFloatingText(this, pp.x, pp.y - this.player.sprite.displayHeight * 0.9, this.t('ALLY.RALLY_NONE'), {
          fontSize: 20, color: '#e8e0d0', rise: 30, duration: 1100,
        });
        return;
      }
      if (cfg.manaCost) {
        const ps = this.reg.playerState;
        const state = ps?.snapshot();
        if (!state || state.mp < cfg.manaCost) {
          this.reg.skillActivation?.refundCooldown(abilityId);
          return;
        }
        ps.setMp(state.mp - cfg.manaCost);
      }
      if (cfg.effectType === 'dash') {
        const moveDir = this.pendingDashMoveDir ?? this.player.getDirection();
        const animDir = this.pendingDashAnimDir ?? this.player.getDirection();
        this.pendingDashMoveDir = null;
        this.pendingDashAnimDir = null;
        // Sin humo en el punto de salida: el efecto es solo la estela del Player.
        this.gridPhysics.dash(moveDir, animDir);
        return;
      }
      if (cfg.effectType === 'buff') {
        if (cfg.castEffect !== false) this.playImpactSelf(cfg);
        const duration = cfg.buffDuration ?? cfg.cooldown;
        const startTime = Date.now();
        // Vida máxima antes del buffo: si lo sube (hpPercent), se cura lo ganado.
        const hpMaxBefore = this.reg.playerBridge?.player?.status?.HPMax ?? 0;
        // El primero lleva el id de la habilidad (es el que se ve en la barra con su
        // icono y lo que dura); los extra van con sufijo y sin icono propio.
        [cfg.buff, ...(cfg.extraBuffs ?? [])].filter(Boolean).forEach((b, i) => {
          this.reg.buff?.apply({
            id: i === 0 ? cfg.abilityId : `${cfg.abilityId}#${i}`,
            stat: b!.stat,
            value: b!.value,
            icon: i === 0 ? (cfg.iconPath ?? '') : '',
            startTime,
            duration,
          });
        });
        if (cfg.transformLayer) {
          this.applyTransform(cfg, duration);
          this.cameras.main.flash(260, 255, 215, 90);
        }
        const hpMaxAfter = this.reg.playerBridge?.player?.status?.HPMax ?? 0;
        if (hpMaxBefore > 0 && hpMaxAfter > hpMaxBefore) this.reg.playerBridge.healPlayer(hpMaxAfter - hpMaxBefore, true);
        if (cfg.castFx === 'royal') this.playRoyalBlessing();
        if (cfg.castFx === 'rally') this.playRally();
        if (cfg.castFx === 'elec_outline' || cfg.castFx === 'elec_gold') {
          // Sobrecarga (azul) / Furia dorada: el contorno eléctrico dura lo que el buffo.
          const col = cfg.castFx === 'elec_gold' ? 'gold' : 'blue';
          this.elec.ring(col, this.player.getSprite().displayHeight * 1.2, 500);
          this.elec.outline(duration, col);
          this.elec.crackle(cfg.castFx === 'elec_gold' ? duration : 900, col, cfg.castFx === 'elec_gold' ? 0.6 : 1);
        }
        return;
      }
      if (cfg.effectType === 'nova') {
        this.castElectric(cfg, damage);
        return;
      }
      if (cfg.effectType === 'blade') {
        this.castBlade(cfg, damage);
        return;
      }
      if (cfg.effectType === 'beam') {
        this.fireBeam(cfg, damage);
        return;
      }
      if (cfg.target === 'self') {
        this.playImpactSelf(cfg);
        return;
      }
      const target = this.findNearestEnemy(cfg.range * 3);
      // Skills melee: el personaje reproduce su animación de ataque al lanzar.
      if (cfg.playerAnim) this.player.playerAttack();
      if (!target) {
        // Sin enemigo a tiro la skill se lanza IGUAL (gasta maná y cooldown) hacia donde
        // mira el jugador: el proyectil vuela todo su alcance y pega al primero que cruce;
        // el impacto cae delante y daña a quien pille en su radio.
        if (cfg.effectType === 'projectile') this.launchProjectileFree(cfg, damage);
        else this.playImpactFree(cfg, damage);
        return;
      }
      if (cfg.effectType === 'projectile') {
        this.launchProjectile(cfg, damage, target);
      } else {
        this.playImpact(cfg, damage, target);
      }
    }

    /** Ataques de espada custom (effectType 'blade'); los efectos están en sword-fx.ts:
     *  - 'sword_wave'      Tajo creciente: media luna que vuela y corta a todo lo que cruza.
     *  - 'sword_whirl'     Torbellino de acero: tres hojas giran y golpean 3 veces alrededor.
     *  - 'sword_rain'      Lluvia de espadas: espadas del cielo sobre los enemigos cercanos.
     *  - 'sword_flurry'    Mil cortes: ráfaga sobre un enemigo + tajo en cruz final.
     *  - 'sword_judgement' Corte del juicio: carga una espada de luz y la descarga en línea.
     *  Apuntan al enemigo más cercano a tiro; si no hay, hacia donde mira el jugador. */
    private castBlade(cfg: SkillConfig, damage: number): void {
      const T = GameScene.TILE_SIZE;
      const fx = this.sword;
      const s = this.player.getSprite();
      const h = s.displayHeight;
      const shake = this.reg.gameSettings?.screenShake ?? true;
      const hit = (e: Enemy, k = 1) => { if (!e.isDead) e.takeDamage(Math.max(1, Math.floor(damage * k)), false, true); };
      const aim = (): number => {
        const sp = this.player.getSprite();
        const e = this.findNearestEnemy(cfg.range);
        if (e) { const p = e.getPixelPos(); return Math.atan2(p.y - sp.y, p.x - sp.x); }
        const v = this.facingVector();
        return Math.atan2(v.y, v.x);
      };

      if (cfg.castFx === 'sword_wave') {
        this.player.playerAttack();
        const done = new Set<Enemy>();
        fx.wave(s.x, s.y - h * 0.3, aim(), T * cfg.range, 380, 'steel', (x, y) => {
          this.getEnemiesInRadius(x, y + h * 0.3, 1.1).forEach(e => {
            if (done.has(e)) return;
            done.add(e);
            hit(e);
          });
        });
        return;
      }

      if (cfg.castFx === 'sword_whirl') {
        const radius = cfg.aoeRadius ?? 2;
        this.player.playerAttack();
        fx.whirl(900, T * radius, 'steel');
        for (let i = 0; i < 3; i++) {
          this.time.delayedCall(80 + i * 280, () => {
            const sp = this.player?.getSprite();
            if (!sp) return;
            fx.ring(sp.x, sp.y, T * radius, 'steel', 300);
            this.getEnemiesInRadius(sp.x, sp.y, radius).forEach(e => hit(e));
          });
        }
        return;
      }

      if (cfg.castFx === 'sword_sweep' || cfg.castFx === 'sword_spin') {
        // Barrido frontal (abanico de `sweepDeg` hacia el objetivo) o tajo circular (360°):
        // el filo recorre el arco y golpea UNA vez a cada enemigo a `aoeRadius` en cuanto
        // lo alcanza.
        const spin = cfg.castFx === 'sword_spin';
        const radius = cfg.aoeRadius ?? cfg.range;
        const span = spin ? Math.PI * 2 : Phaser.Math.DegToRad(cfg.sweepDeg ?? 150);
        const ang = aim();
        const start = ang - span / 2;
        const done = new Set<Enemy>();
        this.player.playerAttack();
        fx.sweep(ang, span, T * radius, spin ? 300 : 200, 'steel', (k) => {
          const sp = this.player?.getSprite();
          if (!sp) return;
          for (const e of this.getEnemiesInRadius(sp.x, sp.y, radius)) {
            if (done.has(e)) continue;
            const p = e.getPixelPos();
            const off = Phaser.Math.Angle.Wrap(Math.atan2(p.y - sp.y, p.x - sp.x) - start);
            if ((off < 0 ? off + Math.PI * 2 : off) > span * k + 0.05) continue;
            done.add(e);
            hit(e);
            fx.sparks(p.x, p.y - h * 0.3, 'steel', 4);
          }
        });
        if (spin) this.time.delayedCall(300, () => {
          const sp = this.player?.getSprite();
          if (!sp) return;
          fx.ring(sp.x, sp.y, T * radius, 'steel', 320);
          if (shake && done.size) this.cameras.main.shake(110, 0.004);
        });
        return;
      }

      if (cfg.castFx === 'sword_rain') {
        const pool = this.getEnemiesInRadius(s.x, s.y, cfg.range);
        const n = cfg.chainTargets ?? 7;
        for (let i = 0; i < n; i++) {
          this.time.delayedCall(i * 110, () => {
            // Cada espada busca a su enemigo donde esté AHORA; si ya cayó (o no había
            // ninguno), cae en un punto al azar alrededor.
            const e = pool.length ? pool[i % pool.length] : null;
            let x: number, y: number;
            if (e && !e.isDead) {
              const p = e.getPixelPos();
              x = p.x + (i >= pool.length ? Phaser.Math.Between(-10, 10) : 0); y = p.y;
            } else {
              const a = Phaser.Math.FloatBetween(0, Math.PI * 2), d = T * Phaser.Math.FloatBetween(0.8, cfg.range * 0.8);
              x = s.x + Math.cos(a) * d; y = s.y + Math.sin(a) * d * 0.7;
            }
            fx.fallingSword(x, y, 'steel', () => this.getEnemiesInRadius(x, y, 0.9).forEach(en => hit(en)));
          });
        }
        return;
      }

      if (cfg.castFx === 'sword_flurry') {
        this.player.playerAttack();
        const target = this.findNearestEnemy(cfg.range);
        const v = this.facingVector();
        // Punto de los cortes: el enemigo (se le sigue mientras viva) o delante del jugador.
        let px = s.x + v.x * T * 1.2, py = s.y + v.y * T * 1.2 - h * 0.35;
        const where = () => {
          if (target && !target.isDead) { const p = target.getPixelPos(); px = p.x; py = p.y - h * 0.3; }
          return { x: px, y: py };
        };
        const n = cfg.chainTargets ?? 8;
        for (let i = 0; i < n; i++) {
          this.time.delayedCall(i * 70, () => {
            const p = where();
            fx.slashMark(p.x + Phaser.Math.Between(-12, 12), p.y + Phaser.Math.Between(-12, 12),
              Phaser.Math.FloatBetween(0, Math.PI), Phaser.Math.Between(80, 110), 'crimson', 6);
            if (target) hit(target);
          });
        }
        // Remate: tajo en cruz que pega ×2,5.
        this.time.delayedCall(n * 70 + 90, () => {
          const p = where();
          fx.slashMark(p.x, p.y, Math.PI / 4, 160, 'crimson', 9);
          fx.slashMark(p.x, p.y, -Math.PI / 4, 160, 'crimson', 9);
          fx.sparks(p.x, p.y, 'crimson', 8);
          if (shake) this.cameras.main.shake(120, 0.004);
          if (target) hit(target, 2.5);
        });
        return;
      }

      if (cfg.castFx === 'sword_judgement') {
        const ms = cfg.chargeMs ?? 600;
        fx.judgementCharge(ms, 'gold');
        this.time.delayedCall(ms, () => {
          const sp = this.player?.getSprite();
          if (!sp) return;
          this.player.playerAttack();
          const ang = aim();
          const len = T * cfg.range, half = T * 0.9;
          const x0 = sp.x, y0 = sp.y - h * 0.3;
          fx.judgementSlash(x0, y0, ang, len, T * 1.6, 'gold');
          if (shake) { this.cameras.main.flash(160, 255, 235, 170); this.cameras.main.shake(220, 0.008); }
          // Daña a todo enemigo a menos de `half` del segmento del corte.
          const dx = Math.cos(ang), dy = Math.sin(ang);
          this.enemies.forEach(e => {
            if (e.isDead) return;
            const p = e.getPixelPos();
            const along = Phaser.Math.Clamp((p.x - sp.x) * dx + (p.y - sp.y) * dy, 0, len);
            if (Math.hypot(p.x - (sp.x + dx * along), p.y - (sp.y + dy * along)) <= half) hit(e);
          });
        });
      }
    }

    /** Ataques eléctricos custom (effectType 'nova'), centrados en el jugador:
     *  - 'elec_chain'  Cadena de rayos: un rayo salta al enemigo más cercano y de ahí a otros.
     *  - 'elec_nova'   Nova eléctrica: estallido instantáneo de estrellas + onda.
     *  - 'elec_charge' Descarga cargada: junta energía (chargeMs) y suelta una onda grande. */
    private castElectric(cfg: SkillConfig, damage: number): void {
      const s = this.player.getSprite();
      const h = s.displayHeight;
      const fx = this.elec;
      const shake = this.reg.gameSettings?.screenShake ?? true;

      if (cfg.castFx === 'elec_chain') {
        fx.crackle(500, 'blue');
        let fromX = s.x, fromY = s.y - h * 0.45;
        const pool = this.getEnemiesInRadius(s.x, s.y, cfg.range);
        const hitList: Enemy[] = [];
        // Encadena siempre al más cercano del último alcanzado.
        while (pool.length && hitList.length < (cfg.chainTargets ?? 4)) {
          pool.sort((a, b) => {
            const pa = a.getPixelPos(), pb = b.getPixelPos();
            return Math.hypot(pa.x - fromX, pa.y - fromY) - Math.hypot(pb.x - fromX, pb.y - fromY);
          });
          const e = pool.shift()!;
          hitList.push(e);
          const p = e.getPixelPos();
          fromX = p.x; fromY = p.y;
        }
        if (!hitList.length) {
          // Sin enemigos a tiro: el rayo sale igual hacia delante y se pierde.
          fx.bolt(s.x, s.y - h * 0.45, s.x + Phaser.Math.Between(-160, 160), s.y - h * 0.45 + Phaser.Math.Between(-120, 120), 'blue');
          return;
        }
        let px = s.x, py = s.y - h * 0.45;
        hitList.forEach((e, i) => {
          const from = { x: px, y: py };
          const to = e.getPixelPos();
          px = to.x; py = to.y;
          this.time.delayedCall(i * 90, () => {
            fx.bolt(from.x, from.y, to.x, to.y, 'blue', 200, 5);
            if (!e.isDead) e.takeDamage(damage, false, true);
          });
        });
        return;
      }

      const radius = cfg.aoeRadius ?? 2.5;
      const blast = (big: boolean) => {
        const sp = this.player?.getSprite();
        if (!sp) return;
        fx.ring('blue', GameScene.TILE_SIZE * radius, big ? 650 : 450);
        fx.stars('blue', big ? 14 : 10, big ? 2.2 : 1.6);
        fx.crackle(big ? 900 : 450, 'blue');
        if (big && shake) { this.cameras.main.flash(180, 200, 235, 255); this.cameras.main.shake(180, 0.006); }
        this.getEnemiesInRadius(sp.x, sp.y, radius).forEach(e => e.takeDamage(damage, false, true));
      };
      if (cfg.castFx === 'elec_charge') {
        const ms = cfg.chargeMs ?? 700;
        fx.gather('blue', ms);
        this.time.delayedCall(ms, () => blast(true));
        return;
      }
      fx.outline(450, 'blue');
      blast(false);
    }

    /** Bendición de reyes: cae una columna de luz dorada sobre el personaje, aparece una
     *  corona encima de la cabeza que baja y se desvanece, un anillo dorado se abre a los pies
     *  y suben destellos. Todo procedural (Graphics, ADD) y pegado al jugador. */
    private playRoyalBlessing(): void {
      const ps = this.player.getSprite();
      const h = ps.displayHeight;
      const ADD = Phaser.BlendModes.ADD;
      this.cameras.main.flash(220, 255, 225, 120);

      // Columna de luz desde arriba.
      const beam = this.add.graphics().setDepth(7).setBlendMode(ADD);
      const bw = h * 0.55, bh = h * 3.2;
      beam.fillStyle(0xffd34d, 0.22); beam.fillRect(-bw / 2, -bh, bw, bh);
      beam.fillStyle(0xffe98a, 0.35); beam.fillRect(-bw * 0.28, -bh, bw * 0.56, bh);
      beam.fillStyle(0xffffff, 0.45); beam.fillRect(-bw * 0.09, -bh, bw * 0.18, bh);
      beam.setScale(0.2, 1).setAlpha(0);
      this.followPlayer(beam, 0, 0, 1400);
      this.tweens.add({ targets: beam, scaleX: 1, alpha: 1, duration: 220, ease: 'Cubic.easeOut' });
      this.tweens.add({ targets: beam, scaleX: 0.1, alpha: 0, delay: 650, duration: 650, ease: 'Cubic.easeIn', onComplete: () => beam.destroy() });

      // Anillo dorado a los pies.
      const ring = this.add.graphics().setDepth(5).setBlendMode(ADD);
      ring.lineStyle(3, 0xffd34d, 1); ring.strokeEllipse(0, 0, h * 0.9, h * 0.32);
      ring.lineStyle(1.5, 0xffffff, 0.9); ring.strokeEllipse(0, 0, h * 0.7, h * 0.24);
      ring.setScale(0.3);
      this.followPlayer(ring, 0, -2, 1000);
      this.tweens.add({ targets: ring, scale: 1.6, alpha: 0, duration: 900, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });

      // Corona sobre la cabeza.
      const crown = this.add.graphics().setDepth(8);
      const cw = 36, ch = 22;
      const pts = [-cw / 2, 0, -cw / 2, -ch, -cw / 4, -ch * 0.45, 0, -ch * 1.15, cw / 4, -ch * 0.45, cw / 2, -ch, cw / 2, 0];
      crown.fillStyle(0x8a5a10, 1);
      crown.fillPoints(pts.reduce((acc: Phaser.Math.Vector2[], v, i) => (i % 2 ? acc : [...acc, new Phaser.Math.Vector2(v + 1, pts[i + 1] + 1)]), []), true);
      crown.fillStyle(0xffcf3a, 1);
      crown.fillPoints(pts.reduce((acc: Phaser.Math.Vector2[], v, i) => (i % 2 ? acc : [...acc, new Phaser.Math.Vector2(v, pts[i + 1])]), []), true);
      crown.fillStyle(0xfff1a8, 1); crown.fillRect(-cw / 2, -5, cw, 5);
      crown.fillStyle(0xd8263a, 1); crown.fillCircle(0, -ch * 0.5, 3.4);
      crown.fillStyle(0x2f7fe0, 1); crown.fillCircle(-cw / 4, -ch * 0.22, 2.4); crown.fillCircle(cw / 4, -ch * 0.22, 2.4);
      crown.fillStyle(0xffffff, 1); crown.fillCircle(0, -ch * 1.15, 2.4); crown.fillCircle(-cw / 2, -ch, 2); crown.fillCircle(cw / 2, -ch, 2);
      crown.setAlpha(0);
      const crownOff = { y: -h * 1.35 };
      const sync = () => { if (!crown.active || !this.player) return; const s = this.player.getSprite(); crown.setPosition(s.x, s.y + crownOff.y); };
      sync();
      this.events.on('update', sync);
      this.tweens.add({ targets: crown, alpha: 1, duration: 250 });
      this.tweens.add({ targets: crownOff, y: -h * 1.0, duration: 700, ease: 'Back.easeOut' });
      this.tweens.add({ targets: crown, alpha: 0, delay: 1150, duration: 500, onComplete: () => { this.events.off('update', sync); crown.destroy(); } });

      // Destellos que suben.
      for (let i = 0; i < 16; i++) {
        this.time.delayedCall(i * 55, () => {
          if (!this.player) return;
          const s = this.player.getSprite();
          const spark = this.add.graphics().setDepth(8).setBlendMode(ADD);
          const r = Phaser.Math.FloatBetween(1.2, 2.4);
          spark.fillStyle(i % 3 ? 0xffe066 : 0xffffff, 1);
          spark.fillRect(-r * 2, -r / 3, r * 4, r * 0.66); spark.fillRect(-r / 3, -r * 2, r * 0.66, r * 4);
          spark.setPosition(s.x + Phaser.Math.Between(-h * 0.35, h * 0.35), s.y - Phaser.Math.Between(0, h * 0.6));
          this.tweens.add({ targets: spark, y: spark.y - h * Phaser.Math.FloatBetween(0.6, 1.1), alpha: 0, angle: 90, duration: Phaser.Math.Between(600, 900), ease: 'Sine.easeOut', onComplete: () => spark.destroy() });
        });
      }
    }

    /** Crea el sprite de un efecto de skill con la textura inicial correcta:
     *  spritesheet (textura única `spriteKey`, frame 0) o frames sueltos (`${spriteKey}_1`). */
    private addSkillSprite(cfg: SkillConfig, x: number, y: number): Phaser.GameObjects.Sprite {
      return this.textures.exists(cfg.spriteKey)
        ? this.add.sprite(x, y, cfg.spriteKey, 0)
        : this.add.sprite(x, y, `${cfg.spriteKey}_1`);
    }

    private playImpactSelf(cfg: SkillConfig): void {
      const pos = this.player.getPosition();
      const playerSprite = this.player.getSprite();
      const offY = -playerSprite.displayHeight * 0.5;
      const sprite = this.addSkillSprite(cfg, pos.x, pos.y + offY);
      sprite.setDepth(6);
      sprite.setScale(cfg.scale);
      if (this.anims.exists(cfg.spriteKey)) sprite.play(cfg.spriteKey);
      const duration = (cfg.frameCount / cfg.frameRate) * 1000;
      // Va pegado al personaje aunque ande (antes se quedaba donde se lanzó).
      this.followPlayer(sprite, 0, offY, duration);
      this.time.delayedCall(duration, () => sprite.destroy());
    }

    /** Hace que un efecto acompañe al jugador (con ese desfase respecto a sus pies) durante
     *  `ms` o hasta que se destruya: así lo que se lanza andando sale delante y no se queda atrás. */
    private followPlayer(obj: { x: number; y: number; active: boolean }, offX: number, offY: number, ms: number): void {
      const until = this.time.now + ms;
      const tick = () => {
        if (!obj.active || this.time.now > until || !this.player) { this.events.off('update', tick); return; }
        const s = this.player.getSprite();
        obj.x = s.x + offX;
        obj.y = s.y + offY;
      };
      this.events.on('update', tick);
    }

    /** Velocidad a sumar a lo que sale disparado si el personaje va andando (px/s). */
    private walkLead(): number {
      return this.player?.isWalking() ? GameScene.TILE_SIZE * 8 * (this.gridPhysics.speedMult ?? 1) : 0;
    }

    // ── Kamehameha (rayo) ────────────────────────────────────────────────────────

    /** Carga una bola de ki en las manos y suelta un rayo recto (azul con núcleo blanco,
     *  en modo aditivo) hacia el enemigo más cercano a tiro o hacia donde mira. Daña UNA vez
     *  a todos los enemigos que cruza, se corta en el primer muro y acaba en explosión. */
    private fireBeam(cfg: SkillConfig, damage: number): void {
      const T = GameScene.TILE_SIZE;
      const maxLen = T * cfg.range;
      const s = this.player.getSprite();
      // Dirección: al enemigo más cercano dentro del alcance; si no, hacia donde mira.
      const target = this.findNearestEnemy(cfg.range);
      let v = this.facingVector();
      if (target) {
        const p = target.getPixelPos();
        const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
        v = { x: dx / d, y: dy / d };
        // Gira al personaje hacia el objetivo (dirección dominante).
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? Direction.LEFT : Direction.RIGHT) : (dy < 0 ? Direction.UP : Direction.DOWN);
        this.player.stopAnimation(dir);
      }
      // Origen: a la altura del pecho, un poco por delante, RELATIVO al personaje (la bola y el
      // rayo le acompañan si anda). La colisión con muros y enemigos se mide en la línea de los
      // PIES (paralela), que es donde viven los tiles, desde donde esté al soltarlo.
      const chestUp = s.displayHeight * 0.42;
      const offX = v.x * 22, offY = -chestUp + v.y * 14;
      const ox = s.x + offX, oy = s.y + offY;
      const ang = Math.atan2(v.y, v.x);
      const depth = 4000;
      const reach = () => {
        let l = 0;
        while (l < maxLen && !this.gridPhysics.isTileBlocked(s.x + v.x * (l + 8), s.y - 6 + v.y * (l + 8))) l += 8;
        return Math.max(T, l);
      };
      let len = maxLen;

      // 2) Rayo: sale de golpe (180 ms), vibra (900 ms) y se apaga (220 ms). Grosor ~1/3 del cuerpo.
      const release = () => {
        len = reach();
        const beam = this.add.graphics({ x: s.x + offX, y: s.y + offY }).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD).setRotation(ang);
        this.followPlayer(beam, offX, offY, 180 + 900 + 220);
        const b = { l: 0, w: 1, a: 1 };
        const draw = () => {
          const w = b.w * (1 + 0.15 * Math.sin(this.time.now / 25));
          beam.clear();
          beam.fillStyle(0x1e6ee6, 0.35 * b.a).fillRect(0, -30 * w, b.l, 60 * w).fillCircle(b.l, 0, 44 * w).fillCircle(0, 0, 36 * w);
          beam.fillStyle(0x46beff, 0.85 * b.a).fillRect(0, -19 * w, b.l, 38 * w).fillCircle(b.l, 0, 30 * w).fillCircle(0, 0, 25 * w);
          beam.fillStyle(0xffffff, b.a).fillRect(0, -9 * w, b.l, 18 * w).fillCircle(b.l, 0, 17 * w).fillCircle(0, 0, 14 * w);
        };
        this.tweens.add({
          targets: b, l: len, duration: 180, ease: 'Cubic.easeOut', onUpdate: draw,
          onComplete: () => {
            // Daño a todos los enemigos cuya base está a < 0,9 casillas de la línea.
            const ax = s.x, ay = s.y;
            for (const e of this.enemies) {
              if (e.isDead) continue;
              const p = e.getPixelPos();
              const t = Phaser.Math.Clamp((p.x - ax) * v.x + (p.y - ay) * v.y, 0, len);
              if (Math.hypot(p.x - (ax + v.x * t), p.y - (ay + v.y * t)) < T * 0.9) e.takeDamage(damage, false, true);
            }
            // Explosión azul en la punta.
            const ex = this.addSkillSprite(cfg, s.x + offX + v.x * len, s.y + offY + v.y * len).setDepth(depth + 1).setScale(cfg.scale);
            if (this.anims.exists(cfg.spriteKey)) ex.play(cfg.spriteKey);
            this.time.delayedCall((cfg.frameCount / cfg.frameRate) * 1000, () => ex.destroy());
            this.tweens.add({
              targets: b, a: 1, duration: 900, onUpdate: draw,
              onComplete: () => this.tweens.add({ targets: b, a: 0, w: 0.3, duration: 220, onUpdate: draw, onComplete: () => beam.destroy() }),
            });
          },
        });
      };

      // 1) Carga: bola que crece y late en las manos.
      const charge = this.add.graphics({ x: ox, y: oy }).setDepth(depth).setBlendMode(Phaser.BlendModes.ADD);
      this.followPlayer(charge, offX, offY, 600);
      const ball = (g: Phaser.GameObjects.Graphics, r: number) => {
        g.clear();
        g.fillStyle(0x1e6ee6, 0.35).fillCircle(0, 0, r * 1.7);
        g.fillStyle(0x46beff, 0.8).fillCircle(0, 0, r * 1.15);
        g.fillStyle(0xaaf0ff, 1).fillCircle(0, 0, r * 0.75);
        g.fillStyle(0xffffff, 1).fillCircle(0, 0, r * 0.4);
      };
      const st = { r: 3 };
      this.tweens.add({
        targets: st, r: 26, duration: 550, ease: 'Sine.easeIn',
        onUpdate: () => ball(charge, st.r * (1 + 0.12 * Math.sin(this.time.now / 40))),
        onComplete: () => {
          charge.destroy();
          this.player.playerAttack(true);
          this.cameras.main.shake(260, 0.006);
          release();
        },
      });
    }

    private findNearestEnemy(rangeTiles: number): Enemy | null {
      const RANGE = GameScene.TILE_SIZE * rangeTiles;
      const playerPos = this.player.getPosition();
      let nearest: Enemy | null = null;
      let nearestDist = Infinity;
      for (const enemy of this.enemies) {
        if (enemy.isDead) continue;
        const ePos = enemy.getPixelPos();
        const dx = ePos.x - playerPos.x;
        const dy = ePos.y - playerPos.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= RANGE && dist < nearestDist
          && this.hasLineOfSight(playerPos.x, playerPos.y, ePos.x, ePos.y)) {
          nearest = enemy; nearestDist = dist;
        }
      }
      return nearest;
    }

    private getEnemiesInRadius(cx: number, cy: number, radiusTiles: number): Enemy[] {
      const rangePx = GameScene.TILE_SIZE * radiusTiles;
      return this.enemies.filter(e => {
        if (e.isDead) return false;
        const p = e.getPixelPos();
        const dx = p.x - cx, dy = p.y - cy;
        return dx * dx + dy * dy <= rangePx * rangePx;
      });
    }

    // El sprite aparece en el enemigo y se destruye al terminar el ciclo de animación
    private playImpact(cfg: SkillConfig, damage: number, target: Enemy): void {
      // sprite.y ya es el centro del enemigo (origin 0.5, 0.5)
      const pos = target.getPixelPos();
      const sprite = this.addSkillSprite(cfg, pos.x, pos.y);
      sprite.setDepth(6);
      sprite.setScale(cfg.scale);
      if (this.anims.exists(cfg.spriteKey)) sprite.play(cfg.spriteKey);
      if (cfg.aoeRadius) {
        this.getEnemiesInRadius(pos.x, pos.y, cfg.aoeRadius).forEach(e => e.takeDamage(damage, false, true));
      } else {
        target.takeDamage(damage, false, true);
      }
      const duration = (cfg.frameCount / cfg.frameRate) * 1000;
      this.time.delayedCall(duration, () => sprite.destroy());
    }

    /** Vector unitario de la dirección a la que mira el jugador (diagonales normalizadas). */
    private facingVector(): { x: number; y: number } {
      const d = this.player.getDirection();
      const x = d.includes('left') ? -1 : d.includes('right') ? 1 : 0;
      const y = d.includes('up') ? -1 : d.includes('down') ? 1 : 0;
      if (!x && !y) return { x: 0, y: 1 };
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    }

    /** Impacto sin objetivo: cae ~2 casillas delante del jugador (o en su sitio si es
     *  de rango 0) y daña a los enemigos de su radio (o a uno a ≤1 casilla). */
    private playImpactFree(cfg: SkillConfig, damage: number): void {
      const pos = this.player.getPosition();
      const v = this.facingVector();
      const ahead = GameScene.TILE_SIZE * Math.min(2, cfg.range * 3);
      const offX = v.x * ahead, offY = -this.player.getSprite().displayHeight * 0.3 + v.y * ahead;
      const x = pos.x + offX, y = pos.y + offY;
      const sprite = this.addSkillSprite(cfg, x, y);
      sprite.setDepth(6);
      sprite.setScale(cfg.scale);
      if (this.anims.exists(cfg.spriteKey)) sprite.play(cfg.spriteKey);
      const hit = this.getEnemiesInRadius(x, y, cfg.aoeRadius ?? 1);
      (cfg.aoeRadius ? hit : hit.slice(0, 1)).forEach(e => e.takeDamage(damage, false, true));
      const duration = (cfg.frameCount / cfg.frameRate) * 1000;
      // Lanzado en marcha: el efecto va delante del personaje mientras dura (si no, lo adelanta).
      if (this.player.isWalking()) this.followPlayer(sprite, offX, offY, duration);
      this.time.delayedCall(duration, () => sprite.destroy());
    }

    /** Proyectil sin objetivo: sale hacia donde mira el jugador, recorre todo su alcance
     *  y se detiene en el primer enemigo que toque (o en un muro). */
    private launchProjectileFree(cfg: SkillConfig, damage: number): void {
      const start = this.player.getPosition();
      const sx = start.x, sy = start.y;
      const v = this.facingVector();
      const rangePx = GameScene.TILE_SIZE * cfg.range * 3;
      const proj = this.addSkillSprite(cfg, sx, sy);
      proj.setDepth(5);
      proj.setScale(cfg.scale);
      if (this.anims.exists(cfg.spriteKey)) {
        proj.play(cfg.projectileOnce ? { key: cfg.spriteKey, repeat: 0 } : cfg.spriteKey);
      }
      proj.setRotation(Math.atan2(v.y, v.x));
      // Andando, el proyectil suma la velocidad del personaje (si no, lo alcanza y se queda atrás).
      let duration = (rangePx / ((cfg.speed ?? 400) + this.walkLead())) * 1000;
      if (cfg.projectileOnce) duration = Math.min(duration, (cfg.frameCount / cfg.frameRate) * 1000);
      const hitR = GameScene.TILE_SIZE * 0.75;
      let done = false;
      const explode = () => {
        if (done) return;
        done = true;
        tween.stop();
        proj.destroy();
        if (cfg.aoeRadius) {
          this.getEnemiesInRadius(proj.x, proj.y, cfg.aoeRadius).forEach(e => e.takeDamage(damage, false, true));
        } else {
          const e = this.getEnemiesInRadius(proj.x, proj.y, hitR / GameScene.TILE_SIZE)[0];
          e?.takeDamage(damage, false, true);
        }
      };
      const tween = this.tweens.add({
        targets: proj, x: sx + v.x * rangePx, y: sy + v.y * rangePx, duration, ease: 'Linear',
        onUpdate: () => {
          if (this.gridPhysics.isTileBlocked(proj.x, proj.y)) { explode(); return; }
          if (this.getEnemiesInRadius(proj.x, proj.y, hitR / GameScene.TILE_SIZE).length) explode();
        },
        onComplete: explode,
      });
    }

    // El sprite viaja desde el jugador hasta el enemigo y aplica daño al llegar
    /** `hit`: sin él es una habilidad; `{ basic: true, crit }` = ataque básico del bastón. */
    private launchProjectile(cfg: SkillConfig, damage: number, target: Enemy, hit?: { basic: boolean; crit: boolean },
                             from?: { x: number; y: number }): void {
      const crit = !!hit?.crit, skill = !hit?.basic;
      // `from`: lo lanza un aliado desde su sitio (si no, sale del jugador).
      const playerPos = from ?? this.player.getPosition();
      const targetPos = target.getPixelPos();
      const proj = this.addSkillSprite(cfg, playerPos.x, playerPos.y);
      proj.setDepth(5);
      proj.setScale(cfg.scale);
      if (this.anims.exists(cfg.spriteKey)) {
        // projectileOnce: una sola pasada (no loop), para sprites con impacto al final
        proj.play(cfg.projectileOnce ? { key: cfg.spriteKey, repeat: 0 } : cfg.spriteKey);
      }
      proj.setRotation(Phaser.Math.Angle.Between(playerPos.x, playerPos.y, targetPos.x, targetPos.y));
      const dist = Phaser.Math.Distance.Between(playerPos.x, playerPos.y, targetPos.x, targetPos.y);
      let duration = (dist / ((cfg.speed ?? 400) + this.walkLead())) * 1000;
      // El viaje no dura más que una pasada de la animación → no se repite mientras vuela
      if (cfg.projectileOnce) duration = Math.min(duration, (cfg.frameCount / cfg.frameRate) * 1000);
      this.tweens.add({
        targets: proj, x: targetPos.x, y: targetPos.y, duration, ease: 'Linear',
        onComplete: () => {
          proj.destroy();
          if (cfg.aoeRadius) {
            this.getEnemiesInRadius(targetPos.x, targetPos.y, cfg.aoeRadius).forEach(e => e.takeDamage(damage, crit, skill));
          } else if (!target.isDead) {
            target.takeDamage(damage, crit, skill);
          }
        },
      });
    }

}

/** Aura de una transformación: sus sprites, los rayitos y su temporizador de nacimiento. */
interface AuraFx {
  sprites: Phaser.GameObjects.Sprite[];
  sparks?: Phaser.GameObjects.Graphics;
  bolts: { pts: number[]; until: number }[];
  nextBolt: number;
}
