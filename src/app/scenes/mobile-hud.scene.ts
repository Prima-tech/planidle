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
const MM_DOT_PORTAL    = 3   * DPR;
const MM_COLOR_PORTAL  = 0x48c4f8;
const MM_DOT_NODE      = 3.5 * DPR;   // árboles (las rocas usan icono)
const MM_COLOR_TREE    = 0x3c8c3c;
const MM_ICON_ENEMY_KEY = 'mm_enemy';
const MM_ICON_ELITE_KEY = 'mm_enemy_elite';
const MM_ICON_PLAYER_KEY = 'mm_player';
const MM_ICON_HALF_PLAYER = 7 * DPR;      // medio tamaño del icono del jugador
const MM_ICON_BUILD_KEY  = 'mm_build';
const MM_ICON_HALF_BUILD = 6 * DPR;       // medio tamaño del icono de construcciones
const MM_ICON_CHEST_KEY  = 'mm_chest';
const MM_ICON_HALF_CHEST = 6 * DPR;       // medio tamaño del icono del cofre de ciudad
const MM_ICON_ROCK_KEY   = 'mm_icons';    // spritesheet 16px de Icons.png
const MM_ROCK_FRAME      = 33;            // frame del icono #2 (col 3, fila 1)
const MM_ICON_HALF_ROCK  = 5 * DPR;       // medio tamaño del icono de roca
const MM_TERRAIN_TEX    = 'mm_terrain';   // CanvasTexture del suelo coloreado (se regenera por mapa)
// Zoom fijo del minimapa: acercado y centrado en el jugador (el suelo se desplaza
// bajo la máscara circular). Sin niveles ni botones: siempre este factor.
const MM_ZOOM = 2;
const MM_ICON_HALF      = 8   * DPR;   // half-size regular
const MM_ICON_HALF_EL   = 10  * DPR;   // half-size elite / oblivion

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
  private mmPortals: { dot: Phaser.GameObjects.Arc; x: number; y: number }[] = [];
  private mmChest: { icon: Phaser.GameObjects.Image; x: number; y: number } | null = null;
  private mmZoom = MM_ZOOM;  // zoom fijo (siempre acercado, centrado en el jugador)
  private mmBaseScale = 0;   // escala que encaja el mapa completo (zoom 1)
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
    this.mmBaseScale = (this.mmHalf * 2) / Math.max(data.mapWidthPx, data.mapHeightPx);
    this.mmLayer     = this.add.container(0, 0);

    // Suelo coloreado (verde hierba, azul agua…). Si hay terreno, el fondo oscuro
    // se vuelve transparente para que se vea; si no, mantiene el relleno de siempre.
    const hasTerrain = data.terrain ? this.renderTerrain(data.terrain) : false;

    const bg = this.mmSquare
      ? this.add.rectangle(this.mmCX, this.mmCY, this.mmHalf * 2, this.mmHalf * 2, 0x1a1a2e, hasTerrain ? 0 : 0.55)
      : this.add.circle(this.mmCX, this.mmCY, this.mmHalf, 0x1a1a2e, hasTerrain ? 0 : 0.55);
    bg.setStrokeStyle(1.5 * DPR, 0x3498db, 0.5);
    this.mmLayer.add(bg);

    // Portales (estáticos): se crean una vez y se recolocan en layoutStatic().
    for (const portal of data.portals) {
      const dot = this.mmAdd(this.add.circle(0, 0, MM_DOT_PORTAL, MM_COLOR_PORTAL, 0.9));
      this.mmPortals.push({ dot, x: portal.x, y: portal.y });
    }

    // Cofre de ciudad (solo en hogar): estático.
    if (data.townChest) {
      const icon = this.mmAdd(this.add.image(0, 0, MM_ICON_CHEST_KEY));
      icon.setDisplaySize(MM_ICON_HALF_CHEST * 2, MM_ICON_HALF_CHEST * 2);
      this.mmChest = { icon, x: data.townChest.x, y: data.townChest.y };
    }

    this.mmPlayerDot = this.mmAdd(this.add.image(this.mmCX, this.mmCY, MM_ICON_PLAYER_KEY));
    this.mmPlayerDot.setDisplaySize(MM_ICON_HALF_PLAYER * 2, MM_ICON_HALF_PLAYER * 2);

    // Proyección inicial (zoom 1 → centrada en el mapa) y colocación de estáticos.
    this.recomputeProjection();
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

  /** Recalcula escala y desplazamiento según el zoom. Zoom 1 → mapa centrado en el
   *  círculo; zoom >1 → centrado en el jugador (si se pasa su posición). */
  private recomputeProjection(playerPos?: Phaser.Math.Vector2): void {
    if (!this.mmData) return;
    this.mmScale = this.mmBaseScale * this.mmZoom;
    if (this.mmZoom <= 1 || !playerPos) {
      this.mmOffX = this.mmCX - (this.mmData.mapWidthPx  * this.mmScale) / 2;
      this.mmOffY = this.mmCY - (this.mmData.mapHeightPx * this.mmScale) / 2;
    } else {
      this.mmOffX = this.mmCX - playerPos.x * this.mmScale;
      this.mmOffY = this.mmCY - playerPos.y * this.mmScale;
    }
  }

  /** Recoloca los elementos estáticos (suelo, portales, cofre) con la proyección
   *  actual. Se llama cada frame: barato y mantiene el paralaje al hacer zoom. */
  private layoutStatic(): void {
    if (this.mmData && this.mmTerrain) {
      const dispW = this.mmData.mapWidthPx  * this.mmScale;
      const dispH = this.mmData.mapHeightPx * this.mmScale;
      this.mmTerrain.setDisplaySize(dispW, dispH);
      this.mmTerrain.setPosition(this.mmOffX + dispW / 2, this.mmOffY + dispH / 2);
    }
    const s = this.mmIconScale;
    const portalR = MM_DOT_PORTAL * s;
    for (const p of this.mmPortals) {
      if (p.dot.radius !== portalR) p.dot.setRadius(portalR);   // guard: setRadius regenera geometría
      this.mmPlace(p.dot, p.x, p.y);
    }
    if (this.mmChest) {
      const half = MM_ICON_HALF_CHEST * s, sz = half * 2;
      if (this.mmChest.icon.displayWidth !== sz) this.mmChest.icon.setDisplaySize(sz, sz);
      this.mmPlaceImg(this.mmChest.icon, half, this.mmChest.x, this.mmChest.y);
    }
  }

  /** Factor de tamaño de iconos/puntos según el zoom (crecen al acercar, pero
   *  amortiguado: a la mitad del zoom, para que no se vean demasiado grandes). */
  private get mmIconScale(): number { return 1 + (this.mmZoom - 1) * 0.3; }

  /** Pinta el suelo coloreado dentro del círculo. Genera una CanvasTexture de
   *  cols×rows px (1 px por tile) y la escala al tamaño del mapa proyectado,
   *  recortada al círculo del minimapa. Devuelve false si no se pudo crear. */
  private renderTerrain(t: MinimapTerrain): boolean {
    if (!t.cols || !t.rows || t.data.length < t.cols * t.rows) return false;

    if (this.textures.exists(MM_TERRAIN_TEX)) this.textures.remove(MM_TERRAIN_TEX);
    const tex = this.textures.createCanvas(MM_TERRAIN_TEX, t.cols, t.rows);
    if (!tex) return false;

    const ctx = tex.context;
    const img = ctx.createImageData(t.cols, t.rows);
    const px = img.data;
    for (let i = 0; i < t.cols * t.rows; i++) {
      const v = t.data[i];
      const o = i * 4;
      if (v === 0) { px[o + 3] = 0; continue; }   // tile vacío → transparente
      px[o]     = (v >> 16) & 0xff;
      px[o + 1] = (v >> 8)  & 0xff;
      px[o + 2] =  v        & 0xff;
      px[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();

    // Posición/tamaño los fija layoutStatic() según el zoom; aquí solo se crea.
    const im = this.mmAdd(this.add.image(this.mmCX, this.mmCY, MM_TERRAIN_TEX));

    // Máscara circular: el suelo no se sale del aro del minimapa.
    const mask = this.make.graphics({});
    mask.fillStyle(0xffffff);
    const r = this.mmHalf - 1 * DPR;
    if (this.mmSquare && this.mmCorner > 0) mask.fillRoundedRect(this.mmCX - r, this.mmCY - r, r * 2, r * 2, this.mmCorner);
    else if (this.mmSquare) mask.fillRect(this.mmCX - r, this.mmCY - r, r * 2, r * 2);
    else mask.fillCircle(this.mmCX, this.mmCY, r);
    im.setMask(mask.createGeometryMask());

    this.mmTerrain = im;
    this.mmTerrainMask = mask;
    return true;
  }

  // Proyecta px de mundo al minimapa y retiene el punto dentro del círculo
  // (lo que queda fuera se pega al borde, estilo radar)
  private mmPlace(dot: Phaser.GameObjects.Arc, worldX: number, worldY: number): void {
    const [dx, dy] = this.mmClamp(
      this.mmOffX + worldX * this.mmScale - this.mmCX,
      this.mmOffY + worldY * this.mmScale - this.mmCY,
      this.mmHalf - dot.radius - 2 * DPR,
    );
    dot.setPosition(this.mmCX + dx, this.mmCY + dy);
  }

  /** Retiene un desplazamiento (desde el centro) dentro del minimapa: radio en el
   *  círculo, cada eje por separado en el cuadrado. Lo de fuera queda pegado al borde. */
  private mmClamp(dx: number, dy: number, max: number): [number, number] {
    if (this.mmSquare) {
      return [Math.max(-max, Math.min(max, dx)), Math.max(-max, Math.min(max, dy))];
    }
    const d = Math.sqrt(dx * dx + dy * dy);
    return d > max ? [(dx / d) * max, (dy / d) * max] : [dx, dy];
  }

  private updateMinimap(): void {
    if (!this.mmData || !this.mmPlayerDot) return;
    if (this.mmFold <= 0 && !this.mmFoldTween) return;   // plegado: nada que pintar

    const s = this.mmIconScale;   // los iconos/puntos crecen con el zoom

    const playerPos = this.mmData.getPlayerPos();
    // Con zoom, la proyección sigue al jugador → reproyecta y recoloca estáticos.
    this.recomputeProjection(playerPos);
    this.layoutStatic();
    const playerHalf = MM_ICON_HALF_PLAYER * s, playerSz = playerHalf * 2;
    if (this.mmPlayerDot.displayWidth !== playerSz) this.mmPlayerDot.setDisplaySize(playerSz, playerSz);
    this.mmPlaceImg(this.mmPlayerDot, playerHalf, playerPos.x, playerPos.y);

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
      img.setVisible(true);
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
      icon.setVisible(true);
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
        icon.setVisible(true);
      } else {
        const dot = this.getNodeDot(dUsed++);
        if (dot.radius !== nodeR) dot.setRadius(nodeR);   // guard: setRadius regenera geometría
        dot.setFillStyle(MM_COLOR_TREE, 1);
        this.mmPlace(dot, n.x, n.y);
        dot.setVisible(true);
      }
    }
    for (let i = dUsed; i < this.mmNodeDots.length; i++) this.mmNodeDots[i].setVisible(false);
    for (let i = rUsed; i < this.mmRockIcons.length; i++) this.mmRockIcons[i].setVisible(false);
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

  private mmPlaceImg(img: Phaser.GameObjects.Image, half: number, worldX: number, worldY: number): void {
    const [dx, dy] = this.mmClamp(
      this.mmOffX + worldX * this.mmScale - this.mmCX,
      this.mmOffY + worldY * this.mmScale - this.mmCY,
      this.mmHalf - half - 2 * DPR,
    );
    img.setPosition(this.mmCX + dx, this.mmCY + dy);
  }
}
