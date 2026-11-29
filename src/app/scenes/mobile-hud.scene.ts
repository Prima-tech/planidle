import Phaser from 'phaser';
import { Direction } from '../pnj/interfaces/Direction';
import { REGISTRY_KEYS } from './game-registry';
import { NATIVE_DPR, MINIMAP_STYLE_ATTR, MINIMAP_STYLE_EVENT, MINIMAP_COLLAPSE_EVENT, MINIMAP_COLLAPSED_ATTR } from './gamescene/constants';
import { Subscription } from 'rxjs';

export interface MobileInput {
  direction: Direction;
  lastCardinalDir: Direction;
  isAttackHeld: boolean;
}

export const MOBILE_INPUT_KEY = 'mobileInput';

// Datos que GameScene publica para el minimapa. Tipado estructural para no
// importar Enemy aquí (evita el ciclo enemy → gamescene → mobile-hud).
export interface MinimapEnemy {
  isDead: boolean;
  type: string;
  getPixelPos(): Phaser.Math.Vector2;
}

/** Terreno downsampleado: un color (0xRRGGBB) por tile; data[i]===0 → tile vacío.
 *  GameScene lo calcula muestreando el color medio de cada tile del tileset. */
export interface MinimapTerrain {
  cols: number;
  rows: number;
  data: Uint32Array;   // length = cols*rows; 0 = vacío, si no 0xFF000000|rgb
  blocked?: Uint8Array; // length = cols*rows; 1 = casilla que bloquea el paso (árboles, muros…)
}

export interface MinimapData {
  enemies: MinimapEnemy[];          // referencia viva al array de GameScene
  getPlayerPos: () => Phaser.Math.Vector2;
  mapWidthPx: number;
  mapHeightPx: number;
  terrain?: MinimapTerrain;         // mapa de colores del suelo (opcional)
  portals: { x: number; y: number }[];  // posiciones en px de mundo
  townChest?: { x: number; y: number }; // cofre de ciudad fijo (solo en hogar)
  // Construcciones colocadas (cofre/tienda); referencia viva, cambian al construir/mover/borrar
  getBuildings?: () => { x: number; y: number; kind: string }[];
  // Recursos recolectables (rocas/árboles); referencia viva, desaparecen al destruirse.
  // `frame` = frame del icono de roca en Icons.png (por tier de minería del mapa).
  getNodes?: () => { x: number; y: number; kind: string; frame?: number }[];
}

export const MINIMAP_DATA_KEY = 'minimapData';

// Medidas en px CSS de pantalla × NATIVE_DPR: el canvas corre a resolución
// nativa y se reduce con zoom CSS, así que en pantalla miden lo de siempre.
// El botón de ataque ya no vive aquí: es HTML (AttackButtonComponent).
const DPR      = NATIVE_DPR;
const DEAD     = 12 * DPR;
const MAX_DRAG = 60 * DPR;
const BASE_R   = 65 * DPR;
const THUMB_R  = 26 * DPR;

// ── Minimap ──────────────────────────────────────────────────────────────────
const MM_RADIUS     = 49 * DPR;   // radio del minimapa circular (px CSS × DPR)
const MM_MARGIN     = 27 * DPR;   // separación del borde derecho (aro HTML a 22px + 5px de bisel)
const MM_TOP        = 15 * DPR;   // separación del borde superior (aro HTML a 10px + 5px de bisel)
// Estilos de PANEL del minimapa (data-minimap, Admin → Estilos → Minimapa): mapa de 96px
// cuadrado (o de esquinas redondas) dentro de un panel HTML anclado a 8px arriba/dcha.
// Las cifras (px CSS) DEBEN cuadrar con el hueco de cada panel en layout.component.scss.
// margin = distancia del borde dcho. de pantalla al mapa · top = del borde superior.
const MM_GEOMETRY: Record<string, { half: number; margin: number; top: number; radius?: number; round?: boolean }> = {
  runas:    { half: 49, margin: 33, top: 41, round: true },  // runas: círculo dentro del aro de piedra (132px a 24/16)
  brujula:  { half: 49, margin: 30, top: 26, round: true },  // brújula: círculo dentro del aro de latón (122px a 14/18)
  marco:    { half: 48, margin: 14, top: 31 },              // C: cabecera 20 + marco 3
  cabecera: { half: 48, margin: 14, top: 43 },              // I: fila de teclas encima
  esquinas: { half: 48, margin: 14, top: 14 },              // J: losa de piedra
  medallon: { half: 48, margin: 14, top: 22, radius: 20 },  // L: esquinas redondas
};
const MM_DOT_PORTAL    = 2.5 * DPR;
const MM_COLOR_PORTAL  = 0x2f7fb0;   // azul tinta (pergamino)
const MM_PORTAL_CSS    = '#2f7fb0';
const MM_DOT_NODE      = 2   * DPR;   // árboles (las rocas usan icono)
const MM_COLOR_TREE    = 0x3c8c3c;
const MM_ICON_ENEMY_KEY = 'mm_enemy';
const MM_ICON_ELITE_KEY = 'mm_enemy_elite';
const MM_ICON_PLAYER_KEY = 'mm_player';
const MM_ICON_HALF_PLAYER = 7 * DPR;      // medio tamaño del icono del jugador
const MM_ICON_BUILD_KEY  = 'mm_build';
const MM_ICON_HALF_BUILD = 4 * DPR;       // medio tamaño del icono de construcciones
const MM_ICON_CHEST_KEY  = 'mm_chest';
const MM_ICON_HALF_CHEST = 4.5 * DPR;       // medio tamaño del icono del cofre de ciudad
const MM_ICON_ROCK_KEY   = 'mm_icons';    // spritesheet 16px de Icons.png
const MM_ROCK_FRAME      = 33;            // frame del icono #2 (col 3, fila 1)
const MM_ICON_HALF_ROCK  = 3.5 * DPR;       // medio tamaño del icono de roca
const MM_TERRAIN_TEX    = 'mm_terrain';   // CanvasTexture del suelo coloreado (se regenera por mapa)
// Zoom fijo del minimapa, igual en todos los mapas: px CSS por casilla, centrado en el
// jugador (la hoja se desplaza bajo la máscara). Sin niveles ni botones.
const MM_TILE_CSS = 2;
const MM_ARROW_PLAYER_TEX = 'mm_arrow_player';   // flecha roja del jugador (canvas)
const MM_ARROW_PORTAL_TEX = 'mm_arrow_portal';   // flecha azul de portal fuera de vista (canvas)
const MM_ICON_HALF      = 4.5 * DPR;   // half-size regular
const MM_ICON_HALF_EL   = 5.5 * DPR;   // half-size elite / oblivion

const DIRS_8: Direction[] = [
  Direction.RIGHT, Direction.DOWN_RIGHT, Direction.DOWN, Direction.DOWN_LEFT,
  Direction.LEFT,  Direction.UP_LEFT,    Direction.UP,   Direction.UP_RIGHT,
];
const DIRS_4: Direction[] = [Direction.RIGHT, Direction.DOWN, Direction.LEFT, Direction.UP];

export class MobileHUDScene extends Phaser.Scene {

  // Minimap — la escena se reutiliza entre mapas, así que todo se resetea en create()
  private mmData: MinimapData | null = null;
  private mmCX = 0;       // centro del círculo en pantalla
  private mmCY = 0;
  private mmSquare = false;        // mapa cuadrado (estilos de panel) en vez de círculo
  private mmCorner = 0;            // radio de las esquinas del cuadrado (0 = vivas)
  private mmHalf = MM_RADIUS;      // radio (círculo) o medio lado (cuadrado)
  private mmOffX = 0;     // origen del mapa proyectado (centrado en el círculo)
  private mmOffY = 0;
  private mmScale = 0;
  private mmPlayerDot:  Phaser.GameObjects.Image | null = null;
  private mmEnemyIcons: Phaser.GameObjects.Image[] = [];
  private mmBuildingDots: Phaser.GameObjects.Image[] = [];
  private mmNodeDots: Phaser.GameObjects.Arc[] = [];
  private mmRockIcons: Phaser.GameObjects.Image[] = [];   // iconos de roca (Icons.png frame 33)
  private mmTerrain: Phaser.GameObjects.Image | null = null;       // imagen del suelo coloreado
  private mmTerrainMask: Phaser.GameObjects.Graphics | null = null; // máscara circular del terreno
  // Elementos estáticos (mundo): se recolocan cada frame cuando hay zoom (siguen al jugador).
  private mmPortals: { dot: Phaser.GameObjects.Arc; arrow: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  private mmChest: { icon: Phaser.GameObjects.Image; x: number; y: number } | null = null;
  private mmTerrainPad = 0;  // margen (px de pantalla) de la hoja del mapa para su sombra
  private mmLastPlayer: { x: number; y: number } | null = null;   // para orientar la flecha
  private mmPlayerAngle = 0;
  private mmAccum = 0;   // acumulador para throttlear el redibujado del minimapa
  // Plegado con el tirador del aro (HTML): todo el minimapa vive en este contenedor, que se
  // encoge y funde hacia el centro. mmFold = 1 desplegado · 0 plegado (no se actualiza).
  private mmLayer: Phaser.GameObjects.Container | null = null;
  private mmFold = 1;
  private mmFoldTween: Phaser.Tweens.Tween | null = null;

  // ── Overlay de rendimiento (toggle en ajustes: showFps) ─────────────────────
  private fpsText: Phaser.GameObjects.Text | null = null;
  private fpsSub: Subscription | null = null;
  private fpsAccum  = 0;   // ms acumulados desde el último refresco del texto
  private fpsFrames = 0;   // frames contados en esa ventana
  private fpsWorst  = 0;   // peor frame (delta máx) en la ventana actual
  private spikeHold  = 0;  // peor frame retenido (ms) — mantiene el tirón visible
  private spikeHoldT = 0;  // tiempo restante (ms) reteniendo ese peor frame
  private drawsMax   = 0;  // pico de draw calls en la ventana actual
  private hasDrawCounter = false;
  private logicMax   = 0;  // pico de tiempo de lógica (GameScene.update) en la ventana
  private renderMax  = 0;  // pico de tiempo de CPU de render (emisión del batch) en la ventana

  // ── Viñeta roja de vida baja (tensión ARPG) ─────────────────────────────────
  private lowHpVignette: Phaser.GameObjects.Image | null = null;

  constructor() { super({ key: 'MobileHUDScene' }); }

  preload(): void {
    this.load.image(MM_ICON_ENEMY_KEY, 'assets/icon/minimap/enemy.png');
    this.load.image(MM_ICON_ELITE_KEY, 'assets/icon/minimap/enemy_elite.png');
    this.load.image(MM_ICON_PLAYER_KEY, 'assets/icon/minimap/player.png');
    this.load.image(MM_ICON_BUILD_KEY, 'assets/icon/minimap/build.png');
    this.load.image(MM_ICON_CHEST_KEY, 'assets/icon/minimap/treasure.png');
    // Icons.png como spritesheet 16px: el rock del minimapa es el frame #33 (icono #2).
    this.load.spritesheet(MM_ICON_ROCK_KEY, 'assets/icon/icons/Icons.png', { frameWidth: 16, frameHeight: 16 });
  }

  create(): void {
    const W = this.scale.width;
    const H = this.scale.height;

    // Shared input object — GameScene initialises it in the registry before launching this scene
    const input = this.registry.get(MOBILE_INPUT_KEY) as MobileInput;

    this.createMinimap(W);
    // Cambio de estilo del minimapa (Admin → Estilos): se relanza para redibujarlo.
    const onMinimapStyle = () => { if (this.scene.isActive()) this.scene.restart(); };
    window.addEventListener(MINIMAP_STYLE_EVENT, onMinimapStyle);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener(MINIMAP_STYLE_EVENT, onMinimapStyle));
    const onMinimapCollapse = () => this.onMmCollapse();
    window.addEventListener(MINIMAP_COLLAPSE_EVENT, onMinimapCollapse);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener(MINIMAP_COLLAPSE_EVENT, onMinimapCollapse));
    // Navegador: al cambiar el tamaño del lienzo (pantalla completa, girar) el minimapa y
    // el joystick se colocan con el ancho/alto de create() → se relanza para recolocarlos.
    const onResize = () => { if (this.scene.isActive()) this.scene.restart(); };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize));
    this.createFpsOverlay();
    this.createLowHpVignette();

    // ── Joystick ──────────────────────────────────────────────────────────────
    const jx = 110 * DPR, jy = H - 130 * DPR;

    const base = this.add.circle(jx, jy, BASE_R, 0x000000, 0.25) as Phaser.GameObjects.Arc;
    const baseRing = this.add.circle(jx, jy, BASE_R, 0x000000, 0) as Phaser.GameObjects.Arc;
    baseRing.setStrokeStyle(2.5 * DPR, 0xffffff, 0.40);
    const thumb = this.add.circle(jx, jy, THUMB_R, 0xffffff, 0.65) as Phaser.GameObjects.Arc;

    // ── Joystick visibility ───────────────────────────────────────────────────
    // El toggle de ajustes solo oculta los gráficos: la entrada táctil en la
    // mitad izquierda sigue funcionando igual con el joystick invisible.
    const joystickElements = [base, baseRing, thumb];
    const gameSettings = this.game.registry.get(REGISTRY_KEYS.GAME_SETTINGS);
    let joystickSub: Subscription | null = null;

    if (gameSettings) {
      const setJoyVisible = (v: boolean) => joystickElements.forEach(e => e.setVisible(v));
      setJoyVisible(gameSettings.showJoystick);
      joystickSub = gameSettings.showJoystick$.subscribe((v: boolean) => setJoyVisible(v));
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => joystickSub?.unsubscribe());

    // ── Pointer tracking ──────────────────────────────────────────────────────
    let joyId: number | null = null;
    let joySrcX = 0, joySrcY = 0;

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.x < W * 0.5 && joyId === null) {
        joyId   = p.id;
        joySrcX = p.x;
        joySrcY = p.y;
        base.setPosition(p.x, p.y);
        baseRing.setPosition(p.x, p.y);
        thumb.setPosition(p.x, p.y);
      }
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.id !== joyId) return;
      const dx   = p.x - joySrcX;
      const dy   = p.y - joySrcY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 0) {
        const clamp = Math.min(dist, MAX_DRAG);
        thumb.setPosition(
          joySrcX + (dx / dist) * clamp,
          joySrcY + (dy / dist) * clamp,
        );
      }

      if (dist < DEAD) { input.direction = Direction.NONE; return; }
      const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
      input.direction       = DIRS_8[Math.round(deg / 45) % 8];
      input.lastCardinalDir = DIRS_4[Math.round(deg / 90) % 4];
    });

    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.id === joyId) {
        joyId           = null;
        input.direction = Direction.NONE;
        thumb.setPosition(base.x, base.y);
      }
    });
  }

  override update(_time: number, delta: number): void {
    this.updateFps(delta);
    this.updateLowHpVignette(_time);

    // El minimapa corría a 120 fps (recorriendo enemigos/edificios/nodos y
    // reposicionando objetos cada frame). Un radar no necesita tanto: ~20 Hz basta
    // y libera CPU del hilo principal (clave cuando el móvil throttlea sin cable).
    this.mmAccum += delta;
    if (this.mmAccum < 50) return;
    this.mmAccum = 0;
    this.updateMinimap();
  }

  // ── Viñeta roja de vida baja ────────────────────────────────────────────────

  /** Textura de viñeta (radial: centro transparente → bordes rojos) generada una vez,
   *  añadida fija a pantalla (esta escena no tiene zoom → px = px de canvas). */
  private createLowHpVignette(): void {
    const W = Math.max(1, Math.ceil(this.scale.width));
    const H = Math.max(1, Math.ceil(this.scale.height));
    const key = 'lowhp_vignette';
    if (!this.textures.exists(key)) {
      const cv = this.textures.createCanvas(key, W, H);
      if (cv) {
        const ctx = cv.context;
        const cx = W / 2, cy = H / 2;
        const grad = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.34, cx, cy, Math.max(W, H) * 0.72);
        grad.addColorStop(0, 'rgba(190,0,0,0)');
        grad.addColorStop(1, 'rgba(150,0,0,0.85)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        cv.refresh();
      }
    }
    this.lowHpVignette = this.add.image(0, 0, key).setOrigin(0, 0);
    this.lowHpVignette.setScrollFactor(0).setDepth(8000).setAlpha(0);
  }

  /** Sube el alfa de la viñeta (y la hace pulsar) cuando el HP baja del 30%. */
  private updateLowHpVignette(time: number): void {
    if (!this.lowHpVignette) return;
    const pb = this.game.registry.get(REGISTRY_KEYS.PLAYER_BRIDGE);
    const st = pb?.player?.status;
    if (!st || pb.isDead || !st.HPMax) { this.lowHpVignette.setAlpha(0); return; }
    const ratio  = st.HP / st.HPMax;
    const THRESH = 0.3;
    if (ratio > 0 && ratio <= THRESH) {
      const sev   = 1 - ratio / THRESH;                  // 0 (en el umbral) → 1 (casi muerto)
      const pulse = 0.55 + 0.45 * Math.sin(time / 210);  // latido suave
      this.lowHpVignette.setAlpha((0.22 + 0.5 * sev) * pulse);
    } else {
      this.lowHpVignette.setAlpha(0);
    }
  }

  // ── Overlay de rendimiento ────────────────────────────────────────────────────

  private createFpsOverlay(): void {
    // Reset (la escena se relanza en cada cambio de mapa)
    this.fpsAccum = this.fpsFrames = this.fpsWorst = 0;
    this.spikeHold = this.spikeHoldT = this.drawsMax = this.logicMax = this.renderMax = 0;
    this.setupDrawCounter();

    // Abajo a la izquierda, justo encima del footer (~51px CSS). Origen inferior
    // (0,1) → la y marca la BASE del texto, así crece hacia arriba sin tapar el footer.
    const FOOTER_H = 51 * DPR;
    this.fpsText = this.add.text(8 * DPR, this.scale.height - FOOTER_H - 8 * DPR, '', {
      fontFamily: 'monospace',
      fontSize: `${10 * DPR}px`,
      color: '#9effa0',
      backgroundColor: 'rgba(0,0,0,0.55)',
      padding: { x: 4 * DPR, y: 3 * DPR },
      lineSpacing: 2 * DPR,
    });
    this.fpsText.setOrigin(0, 1);
    this.fpsText.setScrollFactor(0);
    this.fpsText.setDepth(10000);

    const gameSettings = this.game.registry.get(REGISTRY_KEYS.GAME_SETTINGS);
    if (gameSettings) {
      this.fpsText.setVisible(gameSettings.showFps);
      this.fpsSub = gameSettings.showFps$.subscribe((v: boolean) => this.fpsText?.setVisible(v));
    } else {
      this.fpsText.setVisible(false);
    }
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.fpsSub?.unsubscribe());
  }

  // Cuenta draw calls reales envolviendo el contexto WebGL. Phaser no expone esta
  // métrica, pero es la que mejor explica el lag por GPU en móvil (fillrate/batching).
  // Se engancha una sola vez (gl persiste toda la vida del juego, aunque la escena
  // se relance por cambio de mapa), por eso el guard __dcWrapped.
  private setupDrawCounter(): void {
    const r  = this.game.renderer as any;
    const gl = r.gl;
    if (!gl) { this.hasDrawCounter = false; return; }
    this.hasDrawCounter = true;
    if (gl.__dcWrapped) return;
    gl.__dcWrapped = true;
    r.__drawCalls = 0;
    r.__drawCallsLast = 0;

    const elements = gl.drawElements.bind(gl);
    gl.drawElements = function (...a: any[]) { r.__drawCalls++; return elements(...a); };
    const arrays = gl.drawArrays.bind(gl);
    gl.drawArrays = function (...a: any[]) { r.__drawCalls++; return arrays(...a); };

    // PRE_RENDER: marca de inicio del render (CPU que tarda Phaser en emitir el batch)
    this.game.events.on(Phaser.Core.Events.PRE_RENDER, () => {
      r.__renderT0 = performance.now();
    });
    // POST_RENDER: draws del frame + tiempo de CPU de render (NO incluye la GPU async)
    this.game.events.on(Phaser.Core.Events.POST_RENDER, () => {
      r.__drawCallsLast = r.__drawCalls;
      r.__drawCalls = 0;
      r.__renderMs = performance.now() - (r.__renderT0 || performance.now());
    });
  }

  private updateFps(delta: number): void {
    if (!this.fpsText || !this.fpsText.visible) return;

    this.fpsAccum += delta;
    this.fpsFrames++;
    if (delta > this.fpsWorst) this.fpsWorst = delta;

    const draws = this.hasDrawCounter ? ((this.game.renderer as any).__drawCallsLast || 0) : 0;
    if (draws > this.drawsMax) this.drawsMax = draws;

    const logic = (this.game as any).__logicMs || 0;
    if (logic > this.logicMax) this.logicMax = logic;

    const render = (this.game.renderer as any).__renderMs || 0;
    if (render > this.renderMax) this.renderMax = render;

    if (this.fpsAccum < 500) return;   // refrescar el texto ~2 veces/seg

    const avgFps  = Math.round((this.fpsFrames * 1000) / this.fpsAccum);
    const worstMs = this.fpsWorst;
    const minFps  = Math.round(1000 / worstMs);

    // Retiene el peor frame ~3s para que un tirón puntual no desaparezca al instante
    this.spikeHoldT -= this.fpsAccum;
    if (worstMs >= this.spikeHold || this.spikeHoldT <= 0) {
      this.spikeHold  = worstMs;
      this.spikeHoldT = 3000;
    }

    const enemies = this.mmData ? this.mmData.enemies.filter(e => !e.isDead).length : 0;

    let heap = '';
    const mem = (performance as any).memory;
    if (mem) heap = `  heap ${Math.round(mem.usedJSHeapSize / 1048576)}MB`;

    const drawsLine = this.hasDrawCounter
      ? `draws ${draws}  (pico ${this.drawsMax})\n`
      : 'render Canvas (sin WebGL!)\n';

    this.fpsText.setText(
      `FPS ${avgFps}   min ${minFps}\n` +
      `worst ${worstMs.toFixed(0)}ms  (3s ${this.spikeHold.toFixed(0)}ms)\n` +
      `logic ${logic.toFixed(1)}ms  (pico ${this.logicMax.toFixed(1)})\n` +
      `render ${render.toFixed(1)}ms  (pico ${this.renderMax.toFixed(1)})\n` +
      drawsLine +
      `enemigos ${enemies}${heap}`,
    );
    // Verde si todo fluido; rojo si hubo un frame > 22ms (< ~45fps) en los últimos 3s,
    // o si cayó a Canvas (sin GL es lag asegurado en móvil)
    this.fpsText.setColor(this.spikeHold > 22 || !this.hasDrawCounter ? '#ff5555' : '#9effa0');

    this.fpsAccum  = 0;
    this.fpsFrames = 0;
    this.fpsWorst  = 0;
    this.drawsMax  = 0;
    this.logicMax  = 0;
    this.renderMax = 0;
  }

  // ── Minimap ─────────────────────────────────────────────────────────────────
  // Estilo «Pergamino» (lienzo «Minimapa — interior y límites», opción B): el mapa es una
  // hoja de pergamino con caminos y agua perfilados en tinta y arbolitos donde hay
  // obstáculos; fuera del mapa, pergamino viejo rayado, y el límite es un doble filete de
  // tinta con sombra. Zoom fijo (MM_TILE_CSS px por casilla) en todos los mapas.

  private createMinimap(screenW: number): void {
    // Reset: la escena se relanza en cada cambio de mapa y los GameObjects
    // anteriores ya fueron destruidos en el shutdown.
    this.mmData         = null;
    this.mmPlayerDot    = null;
    this.mmEnemyIcons   = [];
    this.mmBuildingDots = [];
    this.mmNodeDots     = [];
    this.mmRockIcons    = [];
    this.mmPortals      = [];
    this.mmChest        = null;
    this.mmLastPlayer   = null;
    this.mmPlayerAngle  = 0;
    // La máscara no vive en la display list → no se destruye sola en el relanzamiento.
    this.mmTerrainMask?.destroy();
    this.mmTerrain      = null;
    this.mmTerrainMask  = null;
    this.mmLayer        = null;
    this.mmFoldTween    = null;
    this.mmFold         = document.documentElement.hasAttribute(MINIMAP_COLLAPSED_ATTR) ? 0 : 1;

    const data = this.registry.get(MINIMAP_DATA_KEY) as MinimapData | undefined;
    if (!data || !data.mapWidthPx || !data.mapHeightPx) return;
    this.mmData = data;

    const geo = MM_GEOMETRY[document.documentElement.getAttribute(MINIMAP_STYLE_ATTR) ?? ''];
    this.mmSquare    = !!geo && !geo.round;
    this.mmCorner    = (geo?.radius ?? 0) * DPR;
    this.mmHalf      = geo ? geo.half * DPR : MM_RADIUS;
    this.mmCX        = screenW - (geo ? geo.margin * DPR : MM_MARGIN) - this.mmHalf;
    this.mmCY        = (geo ? geo.top * DPR : MM_TOP) + this.mmHalf;
    // Zoom fijo: MM_TILE_CSS px CSS por casilla, sea cual sea el tamaño del mapa.
    const tilePx     = data.terrain?.cols ? data.mapWidthPx / data.terrain.cols : 48;
    this.mmScale     = (MM_TILE_CSS * DPR) / tilePx;
    this.mmLayer     = this.add.container(0, 0);

    this.ensureMmArrowTextures();

    // Fuera del mapa: pergamino viejo rayado (ya recortado a la forma del minimapa).
    this.mmAdd(this.add.image(this.mmCX, this.mmCY, this.makeParchmentBg()));

    // La hoja del mapa (suelo + tinta + sombra + filete), recortada por la máscara.
    this.renderTerrain(data);

    // Viñeta sepia hacia el aro (encima del mapa, debajo de los iconos).
    this.mmAdd(this.add.image(this.mmCX, this.mmCY, this.makeVignette()));

    // Portales (estáticos): punto si se ve, flecha en el borde si está fuera de vista.
    for (const portal of data.portals) {
      const dot = this.mmAdd(this.add.circle(0, 0, MM_DOT_PORTAL, MM_COLOR_PORTAL, 1));
      dot.setStrokeStyle(1 * DPR, 0xffffff, 0.95);
      const arrow = this.mmAdd(this.add.image(0, 0, MM_ARROW_PORTAL_TEX));
      this.mmPortals.push({ dot, arrow, x: portal.x, y: portal.y });
    }

    // Cofre de ciudad (solo en hogar): estático.
    if (data.townChest) {
      const icon = this.mmAdd(this.add.image(0, 0, MM_ICON_CHEST_KEY));
      icon.setDisplaySize(MM_ICON_HALF_CHEST * 2, MM_ICON_HALF_CHEST * 2);
      this.mmChest = { icon, x: data.townChest.x, y: data.townChest.y };
    }

    // Jugador: flecha roja de brújula que apunta hacia donde camina.
    this.mmPlayerDot = this.mmAdd(this.add.image(this.mmCX, this.mmCY, MM_ARROW_PLAYER_TEX));

    this.recomputeProjection(data.getPlayerPos());
    this.layoutStatic();
    this.applyMmFold();
    if (this.mmFold === 1) this.updateMinimap();
  }

  /** Mete un objeto del minimapa en su contenedor (para plegarlo todo junto). */
  private mmAdd<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.mmLayer?.add(obj);
    return obj;
  }

  /** Tirador del aro: anima el plegado (encoge + funde hacia el centro, como el aro HTML). */
  private onMmCollapse(): void {
    if (!this.mmLayer) return;
    const target = document.documentElement.hasAttribute(MINIMAP_COLLAPSED_ATTR) ? 0 : 1;
    this.mmFoldTween?.stop();
    if (target === 1) this.updateMinimap();   // que no aparezca con posiciones viejas
    this.mmFoldTween = this.tweens.add({
      targets: this,
      mmFold: target,
      duration: target ? 450 : 380,
      ease: target ? 'Back.easeOut' : 'Back.easeIn',
      onUpdate: () => this.applyMmFold(),
      onComplete: () => { this.mmFoldTween = null; this.applyMmFold(); },
    });
  }

  /** Escala el contenedor (y la máscara del suelo, que va en coordenadas de pantalla)
   *  alrededor del centro del minimapa según mmFold. */
  private applyMmFold(): void {
    if (!this.mmLayer) return;
    const f = this.mmFold;
    const s = Math.max(0.01, 0.2 + 0.8 * f);
    const x = this.mmCX * (1 - s), y = this.mmCY * (1 - s);
    this.mmLayer.setScale(s).setPosition(x, y).setAlpha(Phaser.Math.Clamp(f, 0, 1)).setVisible(f > 0.001);
    this.mmTerrainMask?.setScale(s).setPosition(x, y);
  }

  /** Centra la proyección en el jugador (la escala es fija, ver createMinimap). */
  private recomputeProjection(playerPos: Phaser.Math.Vector2): void {
    this.mmOffX = this.mmCX - playerPos.x * this.mmScale;
    this.mmOffY = this.mmCY - playerPos.y * this.mmScale;
  }

  /** Recoloca los elementos estáticos (hoja del mapa, portales, cofre) con la proyección actual. */
  private layoutStatic(): void {
    if (this.mmTerrain) this.mmTerrain.setPosition(this.mmOffX - this.mmTerrainPad, this.mmOffY - this.mmTerrainPad);
    for (const p of this.mmPortals) {
      const [dx, dy] = this.mmProject(p.x, p.y);
      const inside = this.mmInside(dx, dy, MM_DOT_PORTAL + 2 * DPR);
      p.dot.setVisible(inside);
      p.arrow.setVisible(!inside);
      if (inside) p.dot.setPosition(this.mmCX + dx, this.mmCY + dy);
      else this.mmPlaceArrow(p.arrow, dx, dy);
    }
    if (this.mmChest) this.mmPlaceImg(this.mmChest.icon, MM_ICON_HALF_CHEST, this.mmChest.x, this.mmChest.y);
  }

  /** Iconos/puntos a su tamaño base (pequeños, para no tapar la hoja del mapa). */
  private get mmIconScale(): number { return 1; }

  /** Flechas del minimapa como texturas (una vez por partida): roja del jugador y azul de portal. */
  private ensureMmArrowTextures(): void {
    const make = (key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
      if (this.textures.exists(key)) return;
      const tex = this.textures.createCanvas(key, Math.ceil(w), Math.ceil(h));
      if (!tex) return;
      draw(tex.context);
      tex.refresh();
    };
    // Jugador: punta hacia arriba (se rota con la dirección de la marcha).
    const pw = 8 * DPR, ph = 10 * DPR, lw = 1.1 * DPR;
    make(MM_ARROW_PLAYER_TEX, pw, ph, c => {
      c.beginPath();
      c.moveTo(pw / 2, lw); c.lineTo(pw - lw, ph - lw); c.lineTo(pw / 2, ph * 0.7); c.lineTo(lw, ph - lw); c.closePath();
      c.lineJoin = 'round'; c.lineWidth = lw * 1.8; c.strokeStyle = '#fff3d6'; c.stroke();
      c.fillStyle = '#b3261e'; c.fill();
    });
    // Portal fuera de vista: punta hacia la derecha (se rota hacia el portal).
    const aw = 7 * DPR, ah = 7 * DPR;
    make(MM_ARROW_PORTAL_TEX, aw, ah, c => {
      c.beginPath();
      c.moveTo(aw - lw, ah / 2); c.lineTo(lw, lw); c.lineTo(aw * 0.35, ah / 2); c.lineTo(lw, ah - lw); c.closePath();
      c.lineJoin = 'round'; c.lineWidth = lw * 1.5; c.strokeStyle = 'rgba(40,24,10,.9)'; c.stroke();
      c.fillStyle = MM_PORTAL_CSS; c.fill();
    });
  }

  /** Recorta el contexto a la forma del minimapa (círculo, cuadrado o esquinas redondas). */
  private clipMmShape(c: CanvasRenderingContext2D, size: number): void {
    const r = size / 2;
    c.beginPath();
    if (!this.mmSquare) c.arc(r, r, r, 0, Math.PI * 2);
    else if (this.mmCorner > 0 && typeof (c as any).roundRect === 'function') (c as any).roundRect(0, 0, size, size, this.mmCorner);
    else c.rect(0, 0, size, size);
    c.clip();
  }

  /** Sobrante (px) que el pergamino se mete bajo el aro HTML: en el círculo, el hueco del aro
   *  no cuadra al píxel con el radio del mapa y asomaba una línea fina del juego. */
  private get mmOverscan(): number { return this.mmSquare ? 0 : 3 * DPR; }

  /** Fondo de fuera del mapa: pergamino oscuro con rayado diagonal de tinta. */
  private makeParchmentBg(): string {
    const key = 'mm_parch_bg';
    if (this.textures.exists(key)) this.textures.remove(key);
    const size = Math.ceil((this.mmHalf + this.mmOverscan) * 2);
    const tex = this.textures.createCanvas(key, size, size)!;
    const c = tex.context;
    c.save();
    this.clipMmShape(c, size);
    c.fillStyle = PARCH.outside; c.fillRect(0, 0, size, size);
    c.strokeStyle = PARCH.hatch; c.lineWidth = 0.8 * DPR;
    const step = 3.5 * DPR;
    for (let d = -size; d < size; d += step) { c.beginPath(); c.moveTo(d, 0); c.lineTo(d + size, size); c.stroke(); }
    c.restore();
    tex.refresh();
    return key;
  }

  /** Viñeta sepia: oscurece suavemente el pergamino hacia el aro. */
  private makeVignette(): string {
    const key = 'mm_parch_vignette';
    if (this.textures.exists(key)) this.textures.remove(key);
    const size = Math.ceil((this.mmHalf + this.mmOverscan) * 2), r = size / 2;
    const tex = this.textures.createCanvas(key, size, size)!;
    const c = tex.context;
    c.save();
    this.clipMmShape(c, size);
    const g = c.createRadialGradient(r, r, r * 0.55, r, r, r * (this.mmSquare ? 1.35 : 1));
    g.addColorStop(0, 'rgba(120,80,30,0)');
    g.addColorStop(1, 'rgba(110,70,25,0.35)');
    c.fillStyle = g; c.fillRect(0, 0, size, size);
    c.restore();
    tex.refresh();
    return key;
  }

  /** Pinta la hoja del mapa en estilo pergamino: una CanvasTexture a 1 px de pantalla por
   *  px de textura (k px por casilla), con margen para la sombra y el doble filete de tinta.
   *  Se recorta con la máscara del minimapa. */
  private renderTerrain(data: MinimapData): void {
    const t = data.terrain;
    if (!t || !t.cols || !t.rows || t.data.length < t.cols * t.rows) return;
    const W = t.cols, H = t.rows;
    const k = Math.max(2, Math.min(Math.round(MM_TILE_CSS * DPR), Math.floor(4000 / Math.max(W, H))));
    const pad = Math.ceil(8 * DPR);
    if (this.textures.exists(MM_TERRAIN_TEX)) this.textures.remove(MM_TERRAIN_TEX);
    const tex = this.textures.createCanvas(MM_TERRAIN_TEX, W * k + pad * 2, H * k + pad * 2);
    if (!tex) return;
    const c = tex.context;
    const cls = classifyMinimapTiles(t);
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H) ? -1 : cls[y * W + x];

    // Sombra de la hoja sobre el rayado + papel de fondo.
    c.save();
    c.shadowColor = 'rgba(60,35,10,.55)'; c.shadowBlur = 4 * DPR;
    c.fillStyle = PARCH.paper; c.fillRect(pad, pad, W * k, H * k);
    c.restore();
    c.translate(pad, pad);

    // Suelo: papel con manchas suaves, camino, agua y arena.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = cls[y * W + x];
      if (v === MMT.EMPTY) continue;
      let col: string;
      if (v === MMT.PATH) col = PARCH.path;
      else if (v === MMT.WATER) col = PARCH.water;
      else if (v === MMT.SAND) col = PARCH.sand;
      else col = mmHash(x >> 2, y >> 2) > 0.5 ? PARCH.paper : PARCH.paper2;
      c.fillStyle = col; c.fillRect(x * k, y * k, k, k);
    }

    // Tinta: contornos de agua (fuertes) y caminos (suaves) + arbolitos en los obstáculos.
    const lw = Math.max(1, 0.6 * DPR);
    c.lineWidth = lw; c.strokeStyle = PARCH.ink;
    const sides: [number, number, number, number, number, number][] =
      [[1, 0, 1, 0, 1, 1], [-1, 0, 0, 0, 0, 1], [0, 1, 0, 1, 1, 1], [0, -1, 0, 0, 1, 0]];
    for (const [kind, alpha] of [[MMT.WATER, 0.9], [MMT.PATH, 0.45]] as const) {
      c.globalAlpha = alpha;
      c.beginPath();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (cls[y * W + x] !== kind) continue;
        for (const [dx, dy, x0, y0, x1, y1] of sides) {
          const n = at(x + dx, y + dy);
          if (n === kind || n <= 0 || (kind === MMT.PATH && n === MMT.WATER)) continue;
          c.moveTo((x + x0) * k, (y + y0) * k); c.lineTo((x + x1) * k, (y + y1) * k);
        }
      }
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = PARCH.tree; c.strokeStyle = PARCH.treeInk; c.lineWidth = Math.max(1, 0.5 * DPR);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (cls[y * W + x] !== MMT.BLOCK || (x + y * 3) % 2 !== 0) continue;
      const cx = x * k + k / 2, cy = y * k + k / 2;
      c.beginPath();
      c.moveTo(cx, cy - k * 0.9); c.lineTo(cx + k * 0.6, cy + k * 0.35); c.lineTo(cx - k * 0.6, cy + k * 0.35); c.closePath();
      c.fill(); c.stroke();
    }

    // Límite del mapa: doble filete de tinta.
    c.strokeStyle = PARCH.ink;
    c.lineWidth = 1.2 * DPR; c.strokeRect(0, 0, W * k, H * k);
    c.lineWidth = 0.5 * DPR; c.strokeRect(2 * DPR, 2 * DPR, W * k - 4 * DPR, H * k - 4 * DPR);
    tex.refresh();

    // La textura se dibuja a escala de pantalla: k px de textura = 1 casilla proyectada.
    const im = this.mmAdd(this.add.image(0, 0, MM_TERRAIN_TEX).setOrigin(0, 0));
    im.setScale((this.mmScale * data.mapWidthPx / W) / k);
    this.mmTerrainPad = pad * im.scaleX;

    // Máscara: la hoja no se sale del aro del minimapa.
    const mask = this.make.graphics({});
    mask.fillStyle(0xffffff);
    const r = this.mmSquare ? this.mmHalf - 1 * DPR : this.mmHalf + this.mmOverscan;
    if (this.mmSquare && this.mmCorner > 0) mask.fillRoundedRect(this.mmCX - r, this.mmCY - r, r * 2, r * 2, this.mmCorner);
    else if (this.mmSquare) mask.fillRect(this.mmCX - r, this.mmCY - r, r * 2, r * 2);
    else mask.fillCircle(this.mmCX, this.mmCY, r);
    im.setMask(mask.createGeometryMask());

    this.mmTerrain = im;
    this.mmTerrainMask = mask;
  }

  /** Px de mundo → desplazamiento desde el centro del minimapa. */
  private mmProject(worldX: number, worldY: number): [number, number] {
    return [this.mmOffX + worldX * this.mmScale - this.mmCX, this.mmOffY + worldY * this.mmScale - this.mmCY];
  }

  /** ¿Cabe un icono de medio tamaño `half` dentro del minimapa en ese desplazamiento? */
  private mmInside(dx: number, dy: number, half: number): boolean {
    const max = this.mmHalf - half - 1 * DPR;
    if (this.mmSquare) return Math.abs(dx) <= max && Math.abs(dy) <= max;
    return dx * dx + dy * dy <= max * max;
  }

  /** Flecha pegada al borde, apuntando hacia algo que está fuera de vista. */
  private mmPlaceArrow(arrow: Phaser.GameObjects.Image, dx: number, dy: number): void {
    const a = Math.atan2(dy, dx);
    const m = this.mmHalf - 7 * DPR;
    let ax = Math.cos(a) * m, ay = Math.sin(a) * m;
    if (this.mmSquare) {
      const f = m / Math.max(Math.abs(dx), Math.abs(dy));
      ax = dx * f; ay = dy * f;
    }
    arrow.setPosition(this.mmCX + ax, this.mmCY + ay).setRotation(a);
  }

  private updateMinimap(): void {
    if (!this.mmData || !this.mmPlayerDot) return;
    if (this.mmFold <= 0 && !this.mmFoldTween) return;   // plegado: nada que pintar

    const s = this.mmIconScale;

    const playerPos = this.mmData.getPlayerPos();
    this.recomputeProjection(playerPos);
    this.layoutStatic();

    // Flecha del jugador: siempre en el centro, girada hacia donde se ha movido.
    const last = this.mmLastPlayer;
    if (last) {
      const dx = playerPos.x - last.x, dy = playerPos.y - last.y;
      const d2 = dx * dx + dy * dy;
      // Solo pasos normales: un salto (teletransporte, portal) no la gira.
      if (d2 > 4 && d2 < 150 * 150) this.mmPlayerAngle = Math.atan2(dy, dx) + Math.PI / 2;
    }
    this.mmLastPlayer = { x: playerPos.x, y: playerPos.y };
    this.mmPlayerDot.setPosition(this.mmCX, this.mmCY).setRotation(this.mmPlayerAngle);

    let used = 0;
    for (const enemy of this.mmData.enemies) {
      if (enemy.isDead) continue;
      const isElite = enemy.type.endsWith('_elite') || enemy.type.endsWith('_oblivion');
      const texKey  = isElite ? MM_ICON_ELITE_KEY : MM_ICON_ENEMY_KEY;
      const half    = (isElite ? MM_ICON_HALF_EL  : MM_ICON_HALF) * s;

      const img = this.getEnemyIcon(used++);
      if (img.texture.key !== texKey) img.setTexture(texKey);
      const sz = half * 2;
      if (img.displayWidth !== sz) img.setDisplaySize(sz, sz);

      const pos = enemy.getPixelPos();
      this.mmPlaceImg(img, half, pos.x, pos.y);
    }
    for (let i = used; i < this.mmEnemyIcons.length; i++) {
      this.mmEnemyIcons[i].setVisible(false);
    }

    // Construcciones colocadas (cofre/tienda): dinámicas (aparecen/cambian al construir)
    const buildings = this.mmData.getBuildings?.() ?? [];
    const buildHalf = MM_ICON_HALF_BUILD * s, buildSz = buildHalf * 2;
    let bUsed = 0;
    for (const b of buildings) {
      const icon = this.getBuildingDot(bUsed++);
      if (icon.displayWidth !== buildSz) icon.setDisplaySize(buildSz, buildSz);
      this.mmPlaceImg(icon, buildHalf, b.x, b.y);
    }
    for (let i = bUsed; i < this.mmBuildingDots.length; i++) {
      this.mmBuildingDots[i].setVisible(false);
    }

    // Recursos recolectables: rocas → icono (Icons.png frame 33); árboles → punto verde.
    const nodes = this.mmData.getNodes?.() ?? [];
    const nodeR = MM_DOT_NODE * s;
    const rockHalf = MM_ICON_HALF_ROCK * s, rockSz = rockHalf * 2;
    let dUsed = 0, rUsed = 0;
    for (const n of nodes) {
      if (n.frame != null) {   // roca o gema → icono (su frame por tier); árbol → punto
        const icon = this.getRockIcon(rUsed++);
        if (Number(icon.frame.name) !== n.frame) icon.setFrame(n.frame);
        if (icon.displayWidth !== rockSz) icon.setDisplaySize(rockSz, rockSz);
        this.mmPlaceImg(icon, rockHalf, n.x, n.y);
      } else {
        const dot = this.getNodeDot(dUsed++);
        if (dot.radius !== nodeR) dot.setRadius(nodeR);   // guard: setRadius regenera geometría
        dot.setFillStyle(MM_COLOR_TREE, 1);
        this.mmPlace(dot, n.x, n.y);
      }
    }
    for (let i = dUsed; i < this.mmNodeDots.length; i++) this.mmNodeDots[i].setVisible(false);
    for (let i = rUsed; i < this.mmRockIcons.length; i++) this.mmRockIcons[i].setVisible(false);

    // La flecha del jugador, siempre por encima de todo.
    if (this.mmLayer) this.mmLayer.bringToTop(this.mmPlayerDot);
  }

  private getNodeDot(index: number): Phaser.GameObjects.Arc {
    if (index >= this.mmNodeDots.length) {
      const dot = this.mmAdd(this.add.circle(0, 0, MM_DOT_NODE, MM_COLOR_TREE, 1));
      this.mmNodeDots.push(dot);
    }
    return this.mmNodeDots[index];
  }

  private getRockIcon(index: number): Phaser.GameObjects.Image {
    if (index >= this.mmRockIcons.length) {
      const icon = this.mmAdd(this.add.image(0, 0, MM_ICON_ROCK_KEY, MM_ROCK_FRAME));
      icon.setDisplaySize(MM_ICON_HALF_ROCK * 2, MM_ICON_HALF_ROCK * 2);
      this.mmRockIcons.push(icon);
    }
    return this.mmRockIcons[index];
  }

  private getBuildingDot(index: number): Phaser.GameObjects.Image {
    if (index >= this.mmBuildingDots.length) {
      const icon = this.mmAdd(this.add.image(0, 0, MM_ICON_BUILD_KEY));
      icon.setDisplaySize(MM_ICON_HALF_BUILD * 2, MM_ICON_HALF_BUILD * 2);
      this.mmBuildingDots.push(icon);
    }
    return this.mmBuildingDots[index];
  }

  private getEnemyIcon(index: number): Phaser.GameObjects.Image {
    if (index >= this.mmEnemyIcons.length) {
      const img = this.mmAdd(this.add.image(0, 0, MM_ICON_ENEMY_KEY));
      img.setDisplaySize(MM_ICON_HALF * 2, MM_ICON_HALF * 2);
      this.mmEnemyIcons.push(img);
    }
    return this.mmEnemyIcons[index];
  }

  /** Coloca un punto en el minimapa; si cae fuera de vista se oculta (no se pega al borde). */
  private mmPlace(dot: Phaser.GameObjects.Arc, worldX: number, worldY: number): void {
    const [dx, dy] = this.mmProject(worldX, worldY);
    const inside = this.mmInside(dx, dy, dot.radius);
    dot.setVisible(inside);
    if (inside) dot.setPosition(this.mmCX + dx, this.mmCY + dy);
  }

  /** Coloca un icono en el minimapa; si cae fuera de vista se oculta (no se pega al borde). */
  private mmPlaceImg(img: Phaser.GameObjects.Image, half: number, worldX: number, worldY: number): void {
    const [dx, dy] = this.mmProject(worldX, worldY);
    const inside = this.mmInside(dx, dy, half * 0.6);
    img.setVisible(inside);
    if (inside) img.setPosition(this.mmCX + dx, this.mmCY + dy);
  }
}

// ── Pergamino: clasificación de casillas y paleta ─────────────────────────────

const enum MMT { EMPTY = 0, GRASS = 1, PATH = 2, WATER = 3, BLOCK = 4, SAND = 5 }

const PARCH = {
  outside: '#c4a46c',                 // pergamino viejo de fuera del mapa
  hatch:   'rgba(110,78,40,0.35)',    // rayado de fuera
  paper:   '#efdcb0',
  paper2:  '#e8d1a0',
  path:    '#c9995d',
  water:   '#86aebb',
  sand:    '#e2c58a',
  ink:     '#4a2f1a',
  tree:    '#6f8a4e',
  treeInk: '#3d2815',
};

function mmHash(x: number, y: number): number {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/** Tipo de cada casilla según su color medio (agua azulada, camino marrón, arena clara) y
 *  si bloquea el paso (obstáculo → arbolito de tinta, salvo el agua). */
function classifyMinimapTiles(t: MinimapTerrain): Uint8Array {
  const n = t.cols * t.rows;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = t.data[i];
    if (v === 0) { out[i] = MMT.EMPTY; continue; }
    const r = (v >>> 16) & 0xff, g = (v >>> 8) & 0xff, b = v & 0xff;
    let k: MMT = MMT.GRASS;
    if (b > r + 15 && b > g - 25) k = MMT.WATER;
    else if (r > g + 8 && r > b + 20) k = MMT.PATH;
    else if (r > 150 && g > 130 && r >= g - 5) k = MMT.SAND;
    if (t.blocked?.[i] && k !== MMT.WATER) k = MMT.BLOCK;
    out[i] = k;
  }
  return out;
}
