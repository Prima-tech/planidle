import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { StorageService } from './storage.service';
import { TownChestService } from './town-chest.service';

/**
 * Sistema de construcción de la ciudad (mapa `hogar`/Asgard).
 *
 * Las construcciones se persisten en una clave global única (`STORAGE_KEY`)
 * vía StorageService — igual que TownChestService — para que el mapa de la
 * ciudad sea COMPARTIDO entre todos los personajes: lo que un personaje
 * construye lo ven los demás.
 *
 * El servicio cubre tres responsabilidades:
 *  a) catálogo de construibles (`BUILDABLES`)
 *  b) persistencia global de lo ya colocado
 *  c) bridge Angular↔Phaser para el modo colocación (`placementMode$`)
 */

/** Definición de un item construible. */
export interface BuildableDef {
  type: string;       // id único, p.ej. 'town_chest'
  name: string;       // clave i18n para el panel
  spriteKey: string;  // textura Phaser ya cargada (p.ej. 'chests')
  frame: number;      // frame dentro del spritesheet
  frameSize: number;  // lado en px de un frame (32 para 'chests'); define el footprint
  scale: number;      // escala del sprite en el mundo
  tilesW: number;     // footprint en tiles (ancho)
  tilesH: number;     // footprint en tiles (alto)
  unique: boolean;    // true → solo uno por tipo SIEMPRE (no le afectan las ampliaciones de buildLimit)
  /** true → al colocarlo se comporta como cofre de ciudad (abre el almacén compartido). */
  isTownChest?: boolean;
  /** Filtro del panel Construir: oficio (estaciones), almacén o comercio. Default 'craft'.
   *  Su descripción en la ficha es la clave i18n BUILD.DESC.<TYPE en mayúsculas>. */
  category?: BuildCategory;
  /** true → al pulsar el edificio en el mapa abre su ventana (openWindow$). */
  opensWindow?: boolean;
  /** Elipse de sombra bajo el sprite en el mapa. Por defecto TODOS la llevan;
   *  `false` la quita. Ajustar su sitio con shadowOffsetX/Y y shadowWidth. */
  shadow?: boolean;
  /** Desplazamiento de la sombra en px de la textura original (se multiplican por
   *  `scale`): X positivo → derecha, Y positivo → abajo. Para dibujos que no están
   *  centrados en su frame o que dejan hueco transparente bajo la base. Default 0. */
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  /** Ancho de la sombra como fracción del ancho pintado del sprite. Default 0.5. */
  shadowWidth?: number;
  /** Alto de la sombra como fracción del alto pintado del sprite. Default 0.16. */
  shadowHeight?: number;
  /** Zona SÓLIDA (colisión) en px de la textura original, relativa a la esquina
   *  superior izquierda del frame. Sin definir → bloquea el frame entero. Sirve para
   *  poder acercarse por arriba (la mitad superior del dibujo queda "detrás"). */
  hitbox?: { x: number; y: number; w: number; h: number };
  /** Edificios con interior: X de su puerta en px del dibujo (por defecto, el centro). */
  doorX?: number;
  /** true → hay que APRENDER su receta antes de poder construirlo (pestaña
   *  "Desbloqueadas" del panel). La receta se aprende desde el inventario, pulsando
   *  el item que la enseña (`teachesBuild`) y su botón "Aprender". Es permanente y
   *  global: una vez aprendida se puede construir las veces que se quiera. */
  requiresRecipe?: boolean;
  /** true → se puede pisar (no añade colisión), p.ej. la tierra de labranza. Sigue
   *  ocupando sus casillas para construir: no se puede poner nada encima. */
  walkable?: boolean;
  /** true → pieza de valla: la escena elige su fotograma (esquina, tramo…) según las
   *  vallas vecinas (GameScene.refreshFences). */
  autotileFence?: boolean;
  /** Animación a reproducir en bucle (ghost + sprite colocado). Sus frames son
   *  [frame, frame+1, frame+2]. La crea/registra `gamescene` en `create()`. */
  animKey?: string;
  /** Con animKey: el anim usa los frames 0..animFrames-1 de la hoja `spriteKey` (en vez de
   *  los 3 de 'stations'). `animFrameRate` por defecto 4. */
  animFrames?: number;
  animFrameRate?: number;
  /** true → el anim de hoja va y vuelve (0..N-1..0), p. ej. contraventanas al viento. */
  animYoyo?: boolean;
  /** Anim a ratos (no en bucle continuo): suena entre playMs y se para entre pauseMs (ms,
   *  [mín, máx] al azar). `ease` → arranca y frena poco a poco (molino); sin ease se para
   *  en el frame 0 (contraventanas quietas en su sitio). */
  animIntermittent?: { playMs: [number, number]; pauseMs: [number, number]; ease?: boolean };

  // ── Estado "encendido" (fragua/fundición): la animación de fuego se muestra solo
  //    mientras su menú está abierto. En reposo se ve `spriteKey` (…_off). ──
  /** Clave del anim de fuego (lo crea gamescene desde litTexture+litFrames). */
  litAnimKey?: string;
  /** Textura sobre la que viven los frames del anim de fuego. */
  litTexture?: string;
  /** Índices de frame (en litTexture) del anim de fuego. */
  litFrames?: number[];
  /** FPS del anim de fuego (default 6). */
  litFrameRate?: number;

  // ── Render del preview en el panel (DOM). Por defecto: hoja 'chests'
  //    (assets/sprites/resources/<spriteKey>.png, 10 cols, 32×32, ×2). ──
  /** URL del PNG para el preview (si la hoja no está en resources/). */
  previewUrl?: string;
  /** Recorte explícito (px) del frame dentro de la hoja `previewUrl`. */
  previewSrc?: { x: number; y: number; w: number; h: number };
  /** Tamaño total (px) de la hoja `previewUrl` (para el background-size). */
  previewSheet?: { w: number; h: number };
  /** Escala del recorte en el preview. Default 2 (hoja chests). */
  previewScale?: number;
}

/** Hoja stations.png: 6 columnas (64px) × 5 filas de ALTO IRREGULAR. La fila de
 *  fraguas (0) es más alta y se solapa con la fila 1, así que no se puede partir
 *  con una altura uniforme: estos son los topes reales de cada fila (+ el final). */
export const STATION_SHEET = { url: 'assets/sprites/stations/stations.png', w: 384, h: 352 };
const STATION_ROW_TOP = [0, 92, 161, 226, 291, 352];

/** Rect (px) del frame `index` (0..29) en stations.png. Cada estación ocupa 3
 *  columnas consecutivas (su animación): base = fila·6 + lado·3. */
export function stationFrameRect(index: number): { x: number; y: number; w: number; h: number } {
  const col = index % 6, row = Math.floor(index / 6);
  return { x: col * 64, y: STATION_ROW_TOP[row], w: 64, h: STATION_ROW_TOP[row + 1] - STATION_ROW_TOP[row] };
}

function station(type: string, name: string, row: number, side: 0 | 1, scale = 2): BuildableDef {
  const frame = row * 6 + side * 3;
  const rect = stationFrameRect(frame);
  return {
    type, name,
    spriteKey: 'stations', frame,
    frameSize: 64, scale,
    tilesW: 3, tilesH: 3,
    unique: false,
    requiresRecipe: true,
    animKey: `station_${type}`,
    previewUrl: STATION_SHEET.url,
    previewSrc: rect,
    previewSheet: { w: STATION_SHEET.w, h: STATION_SHEET.h },
    // Normaliza la altura en la ficha a ~58px (la fila irregular se ve pareja).
    previewScale: +(58 / rect.h).toFixed(3),
  };
}

// NINGÚN construible está disponible de serie: todos llevan `requiresRecipe` y se
// desbloquean aprendiendo su item del inventario (RECIPES_CATALOG en griddrops).
export const BUILDABLES: BuildableDef[] = [
  {
    type: 'town_chest',
    name: 'BUILD.TOWN_CHEST',
    spriteKey: 'chests',
    frame: 0,
    frameSize: 32,
    scale: 4,
    tilesW: 3,
    tilesH: 3,
    unique: false,   // varios cofres, cada uno con su almacén independiente
    requiresRecipe: true,
    isTownChest: true,
    category: 'storage',
  },
  {
    type: 'shop',
    name: 'BUILD.SHOP',
    spriteKey: 'chests',
    frame: 2,            // cofre 2 (placeholder; se cambiará a futuro)
    frameSize: 32,
    scale: 4,
    tilesW: 3,
    tilesH: 3,
    unique: true,
    requiresRecipe: true,
    opensWindow: true,
    category: 'trade',
  },

  // ── Estaciones de oficio (decorativas + animadas) ──
  // Forja (64×64). En reposo apagada (forge_off); mientras produce se enciende el
  // fuego con humo (litAnimKey 'forge_lit', 5 frames de forge_lit).
  {
    type: 'forge', name: 'BUILD.FORGE',
    spriteKey: 'forge_off', frame: 0,
    frameSize: 64, scale: 2.5,
    tilesW: 3, tilesH: 3, unique: false,
    requiresRecipe: true,
    opensWindow: true,
    // El cuerpo de piedra está a la izquierda (el fuelle cuelga a la dcha.) y deja
    // 11px libres abajo: sombra corrida a la izquierda y asomando bajo la base.
    shadowOffsetX: -6, shadowOffsetY: -8, shadowWidth: 0.6,
    // Dibujo en x 8..55, y 11..52: sólida solo la mitad inferior → se puede llegar
    // por arriba hasta media altura.
    hitbox: { x: 8, y: 32, w: 48, h: 21 },
    litAnimKey: 'forge_lit', litTexture: 'forge_lit',
    litFrames: [0,1,2,3,4], litFrameRate: 8,
    previewUrl: 'assets/sprites/stations/forge_off.png',
    previewSrc: { x: 0, y: 0, w: 64, h: 64 },
    previewSheet: { w: 64, h: 64 },
    previewScale: 1,
  },
  // Fundición: usa su textura apagada propia (smelter_off, fuego retirado) y sin
  // animKey, así que no parpadea fuego. Se pulsa para abrir su menú (opensWindow).
  {
    ...station('smelter', 'BUILD.SMELTER', 0, 1),
    spriteKey: 'smelter_off', frame: 0, animKey: undefined,
    scale: 1.5,   // 1/4 más pequeño que la escala base (2) al pintarlo en el mapa
    opensWindow: true,
    litAnimKey: 'smelter_lit', litTexture: 'stations', litFrames: [3,4,5], litFrameRate: 4,
    previewUrl: 'assets/sprites/stations/smelter_off.png',
    previewSrc: { x: 0, y: 0, w: 64, h: 92 },
    previewSheet: { w: 64, h: 92 },
    previewScale: +(58 / 92).toFixed(3),
  },
  station('alchemy_table',    'BUILD.ALCHEMY_TABLE',    1, 0),
  station('alembic',          'BUILD.ALEMBIC',          1, 1),
  // Su receta ('Mesa de trabajo') la da la primera misión de Mordekai.
  // Sprite propio (34×25, estático) en vez del de la hoja stations. Escala 3 para que
  // ocupe lo mismo que el anterior (~100px de ancho en el mapa).
  {
    ...station('workbench', 'BUILD.WORKBENCH', 2, 0),
    spriteKey: 'workbench', frame: 0, animKey: undefined,
    frameSize: 34, scale: 3,
    shadowOffsetY: 2, shadowWidth: 0.85,   // mesa ancha y baja: sombra alargada bajo las patas
    // Hitbox reducida 1/3 por arriba (sólidos los 2/3 inferiores) → se llega más
    // cerca por arriba. Ocupa 3×2 tiles en vez de 3×3.
    hitbox: { x: 0, y: 8, w: 34, h: 17 },
    opensWindow: true,   // abre su ventana (izquierda)
    previewUrl: 'assets/sprites/stations/workbench.png',
    previewSrc: { x: 0, y: 0, w: 34, h: 25 },
    previewSheet: { w: 34, h: 25 },
    previewScale: 2,
  },
  // Mesa de leñador: sierra la madera de cada tier en tablas. Misma mesa que el banco de
  // trabajo con un tronco y un serrucho encima (sawmill.png, 34×25, scripts/wood-icons).
  {
    ...station('sawmill', 'BUILD.SAWMILL', 2, 0),
    spriteKey: 'sawmill', frame: 0, animKey: undefined,
    frameSize: 34, scale: 3,
    shadowOffsetY: 2, shadowWidth: 0.85,
    hitbox: { x: 0, y: 8, w: 34, h: 17 },
    opensWindow: true,
    previewUrl: 'assets/sprites/stations/sawmill.png',
    previewSrc: { x: 0, y: 0, w: 34, h: 25 },
    previewSheet: { w: 34, h: 25 },
    previewScale: 2,
  },
  station('loom',             'BUILD.LOOM',             2, 1),
  station('enchanting_table', 'BUILD.ENCHANTING_TABLE', 3, 0),
  station('drying_rack',      'BUILD.DRYING_RACK',      3, 1),
  station('butcher_table',    'BUILD.BUTCHER_TABLE',    4, 0),

  // ── Granja ──
  // Valla: pieza de 1 casilla (16 px ×3). Hoja fence.png = bloque 3×3 del pack de granja
  // (esquinas, tramos horizontales arriba/abajo y verticales izquierda/derecha); la escena
  // escoge el fotograma según las vallas vecinas para que el cercado quede unido.
  {
    type: 'fence', name: 'BUILD.FENCE',
    spriteKey: 'farm_fence', frame: 1,
    frameSize: 16, scale: 3,
    tilesW: 1, tilesH: 1, unique: false,
    requiresRecipe: true,
    category: 'farm',
    shadow: false,
    autotileFence: true,
    previewUrl: 'assets/sprites/farm/fence.png',
    previewSrc: { x: 16, y: 0, w: 16, h: 16 },
    previewSheet: { w: 48, h: 48 },
    previewScale: 3,
  },
  // Tierra de labranza: parcela del huerto (3×3 casillas, se pisa). Pulsarla abre el huerto.
  // Cuántas se pueden construir depende del nivel de Agricultura (FarmService).
  {
    type: 'farmland', name: 'BUILD.FARMLAND',
    spriteKey: 'farmland', frame: 0,
    frameSize: 48, scale: 3,
    tilesW: 3, tilesH: 3, unique: false,
    requiresRecipe: true,
    category: 'farm',
    shadow: false,
    walkable: true,
    opensWindow: true,
    previewUrl: 'assets/sprites/farm/farmland.png',
    previewSrc: { x: 0, y: 0, w: 48, h: 48 },
    previewSheet: { w: 48, h: 48 },
    previewScale: 1.2,
  },
  // Molino (pintado ×2.2): al pulsarlo abre la tienda de SEMILLAS. Sólida solo la base de la torre.
  // Hoja windmill_anim.png: 12 frames de 300×358 (el dibujo de 230×288 con 35 px de margen por
  // lado para que quepan las aspas al girar); las aspas dan 1/4 de vuelta por ciclo.
  // Hitbox/sombra en coordenadas del frame con margen (+35).
  {
    type: 'windmill', name: 'BUILD.WINDMILL',
    spriteKey: 'farm_windmill_anim', frame: 0,
    animKey: 'farm_windmill_spin', animFrames: 12, animFrameRate: 18,
    animIntermittent: { playMs: [8000, 14000], pauseMs: [8000, 16000], ease: true },   // gira a ratos, cuando sopla
    frameSize: 300, scale: 2.2,   // ~20% más pequeño que antes (2.8); puerta (45 px) ×2.2 ≈ 99 px
    tilesW: 5, tilesH: 5, unique: false,   // hasta 5 (limitProviders)
    requiresRecipe: true,
    category: 'farm',
    opensWindow: true,
    shadowOffsetY: -37, shadowWidth: 0.46, shadowHeight: 0.129,
    // Solo la base de piedra (x 50-178, desde el balcón y 215 del dibujo; +35 de margen), con
    // margen a los lados para que no se cuele por la izquierda/derecha; por arriba se pasa por
    // detrás de la torre.
    hitbox: { x: 81, y: 250, w: 138, h: 69 },
    previewUrl: 'assets/sprites/farm/windmill.png',
    previewSrc: { x: 0, y: 0, w: 230, h: 288 },
    previewSheet: { w: 230, h: 288 },
    previewScale: +(58 / 288).toFixed(3),
  },
  // Establo (182×166, pintado ×2.2): al pulsarlo abre la ventana de ANIMALES (comprar/vender y recoger
  // huevos y leche). Sólida la mitad de abajo (se llega por arriba hasta el tejado).
  {
    type: 'stable', name: 'BUILD.STABLE',
    // Hoja stable_anim.png: 4 frames de 182×166 con las contraventanas del pajar cada vez más
    // cerradas (anchos 9→6 px de arte); va y vuelve como si las meciera el viento.
    spriteKey: 'farm_stable_anim', frame: 0,
    animKey: 'farm_stable_wind', animFrames: 4, animFrameRate: 4, animYoyo: true,
    animIntermittent: { playMs: [2500, 4500], pauseMs: [6000, 12000] },   // ráfagas de viento
    frameSize: 182, scale: 2.2,   // ~20% más pequeño que antes (2.8), igual que el molino
    tilesW: 4, tilesH: 4, unique: false,   // hasta 5 (limitProviders)
    requiresRecipe: true,
    category: 'farm',
    opensWindow: true,
    shadowOffsetY: -4, shadowWidth: 0.85,
    hitbox: { x: 8, y: 80, w: 166, h: 84 },
    previewUrl: 'assets/sprites/farm/stable.png',
    previewSrc: { x: 0, y: 0, w: 182, h: 166 },
    previewSheet: { w: 182, h: 166 },
    previewScale: +(58 / 166).toFixed(3),
  },
  // Casa principal (pack «home», 160×160 pintada ×3): se ENTRA por su puerta (sin pantalla de
  // carga) a un interior mucho mayor (scenes/gamescene/building-interior.ts, kind 'house').
  {
    type: 'main_house', name: 'BUILD.MAIN_HOUSE',
    spriteKey: 'main_house', frame: 0,
    frameSize: 160, scale: 3,
    tilesW: 8, tilesH: 4, unique: true,
    requiresRecipe: true,
    category: 'home',
    shadowOffsetY: -14, shadowWidth: 0.82,
    // Muro de piedra (x 18-142, y 112-145 del dibujo): por arriba se pasa por detrás del tejado.
    hitbox: { x: 18, y: 112, w: 124, h: 33 },
    doorX: 112,
    previewUrl: 'assets/sprites/buildings/main_house.png',
    previewSrc: { x: 0, y: 0, w: 160, h: 160 },
    previewSheet: { w: 160, h: 160 },
    previewScale: +(58 / 160).toFixed(3),
  },
];

export type BuildCategory = 'craft' | 'storage' | 'trade' | 'farm' | 'home';

/** Una construcción ya colocada en el mapa de la ciudad. */
export interface PlacedBuilding {
  type: string;
  tileX: number;
  tileY: number;
  /** ID estable propio de esta construcción. Identifica su almacén (p.ej. el
   *  cofre de ciudad) para que el contenido le siga aunque se mueva de sitio. */
  id?: string;
}

const STORAGE_KEY = 'city_buildings';
/** Máximo de construcciones de cada tipo, de base (ver CityBuildService.buildLimit). */
const BASE_BUILD_LIMIT = 1;
// Recetas de construcción aprendidas. Global (como las construcciones): lo que
// aprende un personaje lo saben todos.
const RECIPES_KEY = 'build_recipes';
/** Tile donde el admin deja un edificio si la escena no está en la ciudad para buscarle
 *  hueco (al lado de Mordekai, 28,30, y del punto de aparición, 30,30). */
const ADMIN_FALLBACK_TILE = { tileX: 107, tileY: 64 };
// Cuenta (userId de Supabase) a la que pertenecen las construcciones/recetas locales.
// Sin esto, entrar con OTRA cuenta en el mismo dispositivo heredaba la ciudad anterior.
const OWNER_KEY = 'city_owner';
// Versión de la DISTRIBUCIÓN de Asgard a la que están referidas las casillas guardadas.
// v2 (28-11-2026): el mapa pasa de 50×80 a 100×75 con lo antiguo centrado → todo +25 en X.
// v3 (28-11-2026): mapa de 200×150 con el núcleo en (50,37) y anillo de bioma → +50 en X, +37 en Y.
// Las construcciones guardadas con una versión anterior se desplazan una sola vez.
const LAYOUT_KEY = 'city_layout';
export const ASGARD_LAYOUT = 3;

/** Pasa construcciones de una distribución antigua a la actual (no toca las ya actuales). */
function migrateLayout(buildings: PlacedBuilding[], from: number): PlacedBuilding[] {
  let out = buildings;
  if (from < 2) out = out.map(b => ({ ...b, tileX: b.tileX + 25, tileY: Math.min(b.tileY, 70) }));
  if (from < 3) out = out.map(b => ({ ...b, tileX: b.tileX + 50, tileY: b.tileY + 37 }));
  return out;
}

/** Estado de ciudad que viaja en global_data.account.cityBuild. */
export interface CityBuildSnapshot { buildings: PlacedBuilding[]; recipes: string[]; /** ASGARD_LAYOUT de `buildings` (sin valor = 1). */ layout?: number; }

@Injectable({ providedIn: 'root' })
export class CityBuildService {

  readonly buildables = BUILDABLES;

  /** Def en colocación (ghost activo en Phaser) o null. */
  readonly placementMode$ = new BehaviorSubject<BuildableDef | null>(null);
  /** Emite cuando Phaser confirma una colocación (para refrescar el menú). */
  readonly placed$ = new Subject<PlacedBuilding>();
  /** Emite al borrar todas las construcciones (Phaser quita sprites y colisión). */
  readonly cleared$ = new Subject<void>();
  /** true tras pulsar "Mover edificio": la escena espera a que pinches un edificio. */
  readonly moveMode$ = new BehaviorSubject<boolean>(false);
  /** true tras pulsar "Borrar edificio": la escena espera a que pinches un edificio. */
  readonly deleteMode$ = new BehaviorSubject<boolean>(false);
  /** Edificio pendiente de confirmación de borrado (alimenta el modal). */
  readonly pendingDelete$ = new BehaviorSubject<PlacedBuilding | null>(null);
  /** Emite el edificio borrado (la escena quita su sprite y colisión). */
  readonly removed$ = new Subject<PlacedBuilding>();
  /** Emite el `type` de un edificio pulsado en el mapa para abrir su ventana. */
  readonly openWindow$ = new Subject<string>();
  /** true mientras una ventana de edificio (p.ej. la tienda) está abierta. */
  readonly windowOpen$ = new BehaviorSubject<boolean>(false);
  /** La escena pide cerrar la ventana abierta (el jugador se alejó del edificio). */
  readonly closeWindow$ = new Subject<void>();
  /** Emite el `type` del construible cuya receta se acaba de aprender (para el aviso
   *  del registro del HUD, abajo a la izquierda). */
  readonly learned$ = new Subject<string>();

  private storage = inject(StorageService);
  private townChest = inject(TownChestService);
  private cache: PlacedBuilding[] | null = null;
  private recipes: string[] | null = null;

  /** ID estable único para una construcción. */
  private generateBuildingId(): string {
    return `bld-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  /** Carga (y cachea) la lista de construcciones compartida (y las recetas). */
  async load(): Promise<PlacedBuilding[]> {
    await this.loadRecipes();
    if (!this.cache) {
      const saved: PlacedBuilding[] | null = await this.storage.get(STORAGE_KEY);
      this.cache = Array.isArray(saved) ? saved : [];
      // Distribución antigua de Asgard → se recolocan una vez (ver ASGARD_LAYOUT).
      const layout: number = (await this.storage.get(LAYOUT_KEY)) ?? 1;
      let changed = false;
      if (layout < ASGARD_LAYOUT) {
        this.cache = migrateLayout(this.cache, layout);
        await this.storage.set(LAYOUT_KEY, ASGARD_LAYOUT);
        changed = this.cache.length > 0;
      }
      // Backfill de IDs para construcciones guardadas antes de tener ID propio.
      for (const b of this.cache) {
        if (!b.id) { b.id = this.generateBuildingId(); changed = true; }
      }
      if (changed) await this.storage.set(STORAGE_KEY, this.cache);
    }
    return this.cache.map(b => ({ ...b }));
  }

  /** Persiste una nueva construcción y notifica a Angular. Asigna un ID estable
   *  de forma SÍNCRONA sobre `b` (antes del primer await) para que quien llama
   *  pueda usar `b.id` justo después sin esperar la promesa. */
  async add(b: PlacedBuilding): Promise<void> {
    if (!b.id) b.id = this.generateBuildingId();
    if (!this.cache) await this.load();
    this.cache!.push({ ...b });
    await this.storage.set(STORAGE_KEY, this.cache);
    this.placed$.next(b);
  }

  /** Colocador automático que registra la escena mientras está en la ciudad: busca un
   *  hueco libre, persiste y pinta el edificio. Devuelve false si no pudo. */
  autoPlacer: ((type: string) => boolean) | null = null;

  /** Admin (completar misiones de construir): aprende la receta y deja el edificio
   *  PUESTO en la ciudad si aún no lo está. Con la escena en la ciudad lo coloca ella en
   *  un hueco libre junto a Mordekai; si no, se guarda en un tile por defecto y aparece
   *  al entrar. */
  async adminPlace(type: string): Promise<void> {
    await this.load();
    if (!this.isLearned(type)) await this.learn(type);
    if (this.isBuilt(type)) return;
    if (this.autoPlacer?.(type)) return;
    await this.add({ type, ...ADMIN_FALLBACK_TILE });
  }

  /** Máximo de construcciones de un tipo. Hoy 1 para todos (BASE_BUILD_LIMIT); los
   *  `unique` se quedan en 1 siempre. Punto ÚNICO para ampliarlo a futuro (misiones,
   *  mejoras de cuenta…): sumar aquí el extra de ese tipo. */
  buildLimit(type: string): number {
    const def = this.def(type);
    if (def?.unique) return 1;
    const custom = this.limitProviders[type];
    if (custom) return custom();
    return BASE_BUILD_LIMIT;
  }

  /** Límites propios por tipo que registran otros servicios (p.ej. FarmService: la tierra
   *  de labranza según el nivel de Agricultura). Valla: muchas piezas; molino y establo: 5. */
  readonly limitProviders: Record<string, () => number> = { fence: () => 120, windmill: () => 5, stable: () => 5 };

  /** ¿Ya tiene el máximo de este tipo? (el panel deja verlo pero no construir más) */
  isAtLimit(type: string): boolean {
    return this.countBuilt(type) >= this.buildLimit(type);
  }

  /** Cuántas construcciones de este tipo hay colocadas (ficha del panel Construir). */
  countBuilt(type: string): number {
    return this.cache?.filter(b => b.type === type).length ?? 0;
  }

  /** ¿Ya hay una construcción de este tipo? (para ocultar uniques del menú). */
  isBuilt(type: string): boolean {
    return !!this.cache?.some(b => b.type === type);
  }

  /** Guía: receta aprendida pero aún sin construir (p.ej. el banco de trabajo de
   *  Mordekai) → brilla el botón Construir del footer y, dentro, su ficha. */
  /** Lo registra QuestService: construible que pide la misión 'build' en curso. */
  guideTypeResolver: (() => string | null) | null = null;
  /** Construible que brilla en la guía de Construir: el de la misión en curso o, por
   *  defecto, el banco de trabajo (onboarding del acto 1). */
  guideType(): string {
    return this.guideTypeResolver?.() ?? 'workbench';
  }

  isGuideBuild(type: string): boolean {
    return this.isLearned(type) && !this.isBuilt(type);
  }

  // ── Recetas aprendidas ──────────────────────────────────────────────────────
  // Permanentes y globales a la cuenta: una vez aprendida, el construible aparece
  // en la pestaña "Desbloqueadas" del panel y se puede levantar las veces que haga
  // falta (borrarlo no la pierde).

  /** Carga (y cachea) las recetas aprendidas. Idempotente. */
  async loadRecipes(): Promise<string[]> {
    if (!this.recipes) {
      const saved: string[] | null = await this.storage.get(RECIPES_KEY);
      this.recipes = Array.isArray(saved) ? saved : [];
    }
    return this.recipes;
  }

  /** ¿Está aprendida la receta de este construible? */
  isLearned(type: string): boolean {
    return !!this.recipes?.includes(type);
  }

  /** ¿Sabe ya alguna receta? Con ninguna no hay nada que construir, así que el botón
   *  de construir del footer sale BLOQUEADO (con candado) hasta la primera. */
  hasAnyRecipe(): boolean {
    return !!this.recipes?.length;
  }

  /** ¿Se puede construir ya? (no necesita receta, o ya está aprendida). */
  isAvailable(def: BuildableDef): boolean {
    return !def.requiresRecipe || this.isLearned(def.type);
  }

  /** Aprende una receta. Devuelve false si ya la sabía (no gasta nada). */
  async learn(type: string): Promise<boolean> {
    await this.loadRecipes();
    if (this.recipes!.includes(type)) return false;
    this.recipes!.push(type);
    await this.storage.set(RECIPES_KEY, this.recipes);
    this.learned$.next(type);
    return true;
  }

  /** ¿Hay alguna construcción colocada? (para habilitar "Mover edificio"). */
  hasBuildings(): boolean {
    return !!this.cache?.length;
  }

  /** Reubica una construcción ya colocada (mismo tipo, de su tile a otro). */
  async move(from: PlacedBuilding, to: { tileX: number; tileY: number }): Promise<void> {
    if (!this.cache) await this.load();
    const idx = this.cache!.findIndex(
      b => b.type === from.type && b.tileX === from.tileX && b.tileY === from.tileY,
    );
    if (idx !== -1) this.cache![idx] = { ...this.cache![idx], tileX: to.tileX, tileY: to.tileY };
    else this.cache!.push({ type: from.type, tileX: to.tileX, tileY: to.tileY });
    await this.storage.set(STORAGE_KEY, this.cache);
  }

  // ── Ámbito de CUENTA (Supabase) ─────────────────────────────────────────────
  // La ciudad es compartida entre personajes, pero es de la CUENTA, no del dispositivo.

  /** Instantánea para subir a global_data.account.cityBuild. */
  async getAccountSnapshot(): Promise<CityBuildSnapshot> {
    const buildings = await this.load();
    return { buildings, recipes: [...(this.recipes ?? [])], layout: ASGARD_LAYOUT };
  }

  /** Restaura la ciudad al entrar con una cuenta. Manda la nube y REEMPLAZA lo local.
   *  Si la nube aún no la tiene (cuentas anteriores a este campo), se conserva lo local
   *  SOLO si es de esta misma cuenta (o, sin dueño registrado, si la cuenta ya tenía
   *  datos guardados: migración). Una cuenta nueva arranca con Asgard vacío. */
  async restoreForAccount(userId: string, data: CityBuildSnapshot | null, accountHasData: boolean): Promise<void> {
    const owner: string | null = await this.storage.get(OWNER_KEY);
    let buildings: PlacedBuilding[];
    let recipes: string[];
    if (data) {
      // La nube puede venir aún en la distribución antigua de Asgard.
      buildings = migrateLayout(Array.isArray(data.buildings) ? data.buildings : [], data.layout ?? 1);
      recipes   = Array.isArray(data.recipes) ? data.recipes : [];
    } else if (owner === userId || (!owner && accountHasData)) {
      buildings = migrateLayout((await this.storage.get(STORAGE_KEY)) ?? [], (await this.storage.get(LAYOUT_KEY)) ?? 1);
      recipes   = (await this.storage.get(RECIPES_KEY)) ?? [];
    } else {
      buildings = [];
      recipes   = [];
    }
    this.cache = null;
    this.recipes = null;
    await Promise.all([
      this.storage.set(STORAGE_KEY, buildings),
      this.storage.set(RECIPES_KEY, recipes),
      this.storage.set(OWNER_KEY, userId),
      this.storage.set(LAYOUT_KEY, ASGARD_LAYOUT),   // lo guardado ya está en la distribución actual
    ]);
    await this.load();
    this.cleared$.next();   // si la escena ya corría, quita los sprites de la cuenta anterior
  }

  /** Borra TODAS las construcciones (storage compartido) y notifica a la escena. */
  async clear(): Promise<void> {
    this.cache = [];
    await this.storage.remove(STORAGE_KEY);
    this.cancelPlacement();
    this.cleared$.next();
  }

  def(type: string): BuildableDef | undefined {
    return BUILDABLES.find(d => d.type === type);
  }

  startPlacement(def: BuildableDef): void {
    this.placementMode$.next(def);
  }

  cancelPlacement(): void {
    if (this.placementMode$.value) this.placementMode$.next(null);
  }

  /** La escena pide abrir la ventana de un edificio pulsado en el mapa. */
  requestOpenWindow(type: string): void {
    this.openWindow$.next(type);
  }

  /** La escena pide cerrar la ventana abierta (jugador fuera de rango). */
  requestCloseWindow(): void {
    if (this.windowOpen$.value) this.closeWindow$.next();
  }

  startMoveMode(): void {
    this.moveMode$.next(true);
  }

  cancelMoveMode(): void {
    if (this.moveMode$.value) this.moveMode$.next(false);
  }

  startDeleteMode(): void {
    this.deleteMode$.next(true);
  }

  cancelDeleteMode(): void {
    if (this.deleteMode$.value) this.deleteMode$.next(false);
  }

  /** La escena pide confirmar el borrado de un edificio (abre el modal). */
  requestDelete(b: PlacedBuilding): void {
    this.pendingDelete$.next(b);
  }

  cancelDelete(): void {
    this.pendingDelete$.next(null);
  }

  /** Borra definitivamente el edificio pendiente: storage + interior (cofre) +
   *  notifica a la escena para quitar el sprite. */
  async confirmDelete(): Promise<void> {
    const b = this.pendingDelete$.value;
    if (!b) return;
    if (!this.cache) await this.load();
    const idx = this.cache!.findIndex(
      x => x.type === b.type && x.tileX === b.tileX && x.tileY === b.tileY,
    );
    if (idx !== -1) this.cache!.splice(idx, 1);
    await this.storage.set(STORAGE_KEY, this.cache);

    // Vaciar el interior si el edificio almacena items (su propio cofre por ID)
    const def = this.def(b.type);
    if (def?.isTownChest && b.id) await this.townChest.clear(b.id);

    this.pendingDelete$.next(null);
    this.removed$.next(b);
  }
}
