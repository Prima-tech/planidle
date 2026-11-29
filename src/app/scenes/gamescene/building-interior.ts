// Interiores «más grandes por dentro» (prueba con el Establo / granero).
//
// No hay pantalla de carga: el interior vive en la MISMA escena, construido lejos, por
// debajo del mapa (así su profundidad, que es su Y como todo lo demás, queda por encima
// de cualquier cosa del exterior). Al cruzar la puerta:
//   1. un «iris» oscurece todo el exterior salvo el edificio y la cámara se acerca;
//   2. en esa oscuridad, jugador y cámara saltan al interior, que aparece encogido al
//      tamaño exacto del edificio y en el mismo punto de pantalla (el edificio se funde
//      encima), y entonces se DESPLIEGA hasta su tamaño real, mucho mayor que el de fuera;
//   3. el iris se abre y ya solo se ve el interior.
// Salir por la puerta hace lo mismo al revés.

import Phaser from 'phaser';
import { FarmAnimal, createFarmAnimal } from 'src/app/pnj/farm/farm-animals';
import { Direction } from 'src/app/pnj/interfaces/Direction';

const TS = 48;
/** Tamaño del interior en casillas (por fuera el establo ocupa 4×4). */
const W = 40, H = 24;
/** Columnas de la puerta (pared de abajo). */
const DOOR_C0 = W / 2 - 1, DOOR_C1 = W / 2;
/** Casa principal: interior del pack «home» (256×192 px de arte, 16×12 celdas de 16 px)
 *  pintado ×6: cada celda son 96 px de mundo. `#` = bloqueado, `.` = suelo pisable. */
const HOUSE_SCALE = 6, HOUSE_CELL = 16 * HOUSE_SCALE;
const HOUSE_GRID = [
  '################',
  '################',
  '################',
  '#######..#######',
  '####......######',
  '####.......#####',
  '####...#...#####',
  '####.#####.#####',
  '####.#####.##...',
  '####...#........',
  '####............',
  '################',
];
/** Puerta de la casa en px de arte (hueco de la pared de abajo, x 205-226). */
const HOUSE_DOOR = { x: 216, y: 176, half: 10 };

export const HOUSE_INTERIOR_KEY = 'main_house_interior';
export const HOUSE_KEY = 'main_house';

/** Carga el arte de los interiores (en el preload de la escena). */
export function preloadInteriors(scene: Phaser.Scene): void {
  if (!scene.textures.exists(HOUSE_KEY)) scene.load.image(HOUSE_KEY, 'assets/sprites/buildings/main_house.png');
  if (!scene.textures.exists(HOUSE_INTERIOR_KEY)) scene.load.image(HOUSE_INTERIOR_KEY, 'assets/sprites/buildings/main_house_interior.png');
}

export type InteriorKind = 'stable' | 'house';

const D_IRIS = 1e7;
const Z_BUMP = 1.1;

/** Lo que el interior necesita de la escena. */
export interface InteriorHost {
  player: {
    getPosition(): { x: number; y: number };
    setPositionXY(x: number, y: number): void;
    startAnimation(d: Direction): void;
    stopAnimation(d: Direction): void;
  };
  /** Sustituye (o restaura con null) la colisión de casillas del jugador. */
  setCollisionOverride(fn: ((px: number, py: number) => boolean) | null): void;
  /** Vuelve a poner los límites de cámara del mapa. */
  restoreCameraBounds(): void;
  /** Lo que sigue la cámara (el sprite del jugador). */
  followTarget: Phaser.GameObjects.Components.Transform & Phaser.GameObjects.GameObject;
}

type Prop = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform;

export class BuildingInterior {
  /** Esquina superior izquierda del interior, en casillas y en px de mundo. */
  private readonly ox: number;
  private readonly oy: number;
  private readonly ix: number;
  private readonly iy: number;
  /** Tamaño del interior (px de mundo), punto de la puerta (local) y línea de salida. */
  private readonly pw: number;
  private readonly ph: number;
  private readonly doorLX: number;
  private readonly doorLY: number;
  private readonly exitLY: number;

  private root!: Phaser.GameObjects.Container;
  private voidRect!: Phaser.GameObjects.Rectangle;
  private irisImg!: Phaser.GameObjects.Image;
  private irisRects: Phaser.GameObjects.Rectangle[] = [];
  private ghost: Phaser.GameObjects.Image | null = null;
  private glows: Phaser.GameObjects.Image[] = [];
  private motes: { img: Phaser.GameObjects.Image; vx: number; vy: number; ph: number }[] = [];
  private animals: FarmAnimal[] = [];
  /** Casillas LOCALES bloqueadas (`c,r`) y su copia en absolutas para los animales. */
  private blockedLocal = new Set<string>();
  private blockedAbs = new Set<string>();
  private built = false;
  private t = 0;

  private state: 'out' | 'entering' | 'in' | 'leaving' = 'out';
  /** Punto de la puerta por fuera (px de mundo) y el edificio por el que se entró. */
  private outDoor = { x: 0, y: 0 };
  private building: Phaser.GameObjects.Sprite | null = null;
  private baseZoom = 1;
  private s0 = 0.3;
  private rBarn = 200;
  private rOpen = 2000;

  constructor(private scene: Phaser.Scene, mapTilesH: number, private host: InteriorHost, readonly kind: InteriorKind = 'stable') {
    // Cada interior en su sitio (uno al lado del otro, bajo el mapa).
    this.ox = kind === 'house' ? 60 : 4;
    if (kind === 'house') {
      this.pw = 16 * HOUSE_CELL; this.ph = 12 * HOUSE_CELL;
      this.doorLX = HOUSE_DOOR.x * HOUSE_SCALE; this.doorLY = HOUSE_DOOR.y * HOUSE_SCALE;
      this.exitLY = this.doorLY + 22;
    } else {
      this.pw = W * TS; this.ph = H * TS;
      this.doorLX = W * TS / 2; this.doorLY = (H - 1) * TS;
      this.exitLY = (H - 1) * TS + TS * 0.45;
    }
    this.oy = mapTilesH + 80;
    this.ix = this.ox * TS;
    this.iy = this.oy * TS;
  }

  get inside(): boolean { return this.state !== 'out'; }
  get busy(): boolean { return this.state === 'entering' || this.state === 'leaving'; }
  get solids(): readonly FarmAnimal[] { return this.state === 'in' ? this.animals : []; }

  /** Punto de la puerta de un edificio con interior (centro abajo de su hitbox). */
  static doorOf(sprite: Phaser.GameObjects.Sprite, hitbox: { y: number; h: number }, scale: number, doorX?: number): { x: number; y: number } {
    const top = sprite.y - sprite.displayHeight / 2;
    const x = doorX == null ? sprite.x : sprite.x - sprite.displayWidth / 2 + doorX * scale;
    return { x, y: top + (hitbox.y + hitbox.h) * scale };
  }

  // ── Colisión ────────────────────────────────────────────────────────────────

  private isBlocked = (px: number, py: number): boolean => {
    if (this.kind === 'house') {
      const lx = px - this.ix, ly = py - this.iy;
      // Hueco de la puerta: se puede bajar por él para salir.
      if (Math.abs(lx - this.doorLX) < HOUSE_DOOR.half * HOUSE_SCALE && ly >= this.doorLY - HOUSE_CELL && ly < this.doorLY + HOUSE_CELL) return false;
      const c = Math.floor(lx / HOUSE_CELL), r = Math.floor(ly / HOUSE_CELL);
      return HOUSE_GRID[r]?.[c] !== '.';
    }
    const c = Math.floor(px / TS) - this.ox;
    const r = Math.floor(py / TS) - this.oy;
    if (c >= DOOR_C0 && c <= DOOR_C1 && r >= H - 1 && r <= H) return false;   // hueco de la puerta
    if (c < 0 || r < 0 || c >= W || r >= H) return true;
    return this.blockedLocal.has(`${c},${r}`);
  };

  /** ¿Está el jugador cerca del mostrador (abre la ventana del establo)? */
  nearCounter(p: { x: number; y: number }): boolean {
    if (this.state !== 'in' || this.kind !== 'stable') return false;
    const cx = this.ix + 30.5 * TS, cy = this.iy + 5 * TS;
    return Math.abs(p.x - cx) < 2.6 * TS && p.y > cy - TS && p.y < cy + 1.4 * TS;
  }

  // ── Ciclo ───────────────────────────────────────────────────────────────────

  update(delta: number, feet: { x: number; y: number }): void {
    if (this.state === 'out') return;
    this.t += delta;
    // Velas: parpadeo suave.
    this.glows.forEach((g, i) => g.setAlpha(0.55 + Math.sin(this.t / 170 + i * 1.7) * 0.06 + Math.sin(this.t / 53 + i) * 0.03));
    // Motas de polvo flotando en los rayos de luz.
    for (const m of this.motes) {
      m.img.x += m.vx * delta / 1000;
      m.img.y += m.vy * delta / 1000 + Math.sin(this.t / 600 + m.ph) * 0.05;
      m.img.setAlpha(0.35 + Math.sin(this.t / 400 + m.ph) * 0.3);
      if (m.img.y > 17 * TS || m.img.x > W * TS) { m.img.x = Phaser.Math.Between(2, 34) * TS; m.img.y = 3 * TS; }
    }
    if (this.state !== 'in') return;
    for (const a of this.animals) a.update(delta, feet);
    // Salir: cruzar el hueco de la puerta hacia abajo.
    if (feet.y > this.iy + this.exitLY) this.leave();
  }

  // ── Entrar ──────────────────────────────────────────────────────────────────

  enter(building: Phaser.GameObjects.Sprite, door: { x: number; y: number }): void {
    if (this.state !== 'out') return;
    this.build();
    this.state = 'entering';
    this.building = building;
    this.outDoor = { ...door };
    const cam = this.scene.cameras.main;
    this.baseZoom = cam.zoom;
    this.s0 = Math.min(0.9, building.displayWidth / this.pw);
    this.rBarn = building.displayWidth * 0.62;
    const v = cam.worldView;
    this.rOpen = Math.hypot(v.width, v.height) * 0.75 + 400;
    const irisC = { x: building.x, y: building.y + building.displayHeight * 0.05 };

    // 1) El jugador da un par de pasos hacia la puerta mientras el mundo se oscurece.
    this.walk(0, -40, 260, Direction.UP);
    this.setIris(irisC.x, irisC.y, this.rOpen, true);
    this.tweenIris(irisC, this.rOpen, this.rBarn, 260, 'Sine.easeInOut');
    this.scene.tweens.add({ targets: cam, zoom: this.baseZoom * Z_BUMP, duration: 260, ease: 'Sine.easeInOut' });

    this.scene.time.delayedCall(270, () => {
      // 2) Salto al interior en la oscuridad: mismo punto de pantalla, edificio fundiéndose.
      cam.removeBounds();
      const dx = this.ix + this.doorLX - door.x, dy = this.iy + this.doorLY - door.y;
      const p = this.host.player.getPosition();
      this.host.player.setPositionXY(p.x + dx, p.y + dy);
      cam.scrollX += dx; cam.scrollY += dy;
      this.host.setCollisionOverride(this.isBlocked);
      const c2 = { x: irisC.x + dx, y: irisC.y + dy };
      this.setIris(c2.x, c2.y, this.rBarn, true);

      this.ghost ??= this.scene.add.image(0, 0, building.texture.key, building.frame.name);
      this.ghost.setTexture(building.texture.key, building.frame.name).setScale(building.scaleX)
        .setPosition(building.x + dx, building.y + dy).setDepth(D_IRIS - 1).setAlpha(1).setVisible(true);
      this.scene.tweens.add({ targets: this.ghost, alpha: 0, duration: 170, ease: 'Sine.easeOut' });

      this.root.setVisible(true).setAlpha(1);
      this.voidRect.setVisible(true);
      this.motes.forEach(m => m.img.setVisible(true));
      this.applyScale(this.s0);
      // 3) El establo se despliega hasta su tamaño real y el iris se abre.
      const o = { s: this.s0 };
      this.scene.tweens.add({
        targets: o, s: 1, duration: 500, delay: 40, ease: 'Back.easeOut', easeParams: [1.15],
        onUpdate: () => this.applyScale(o.s),
      });
      this.tweenIris(c2, this.rBarn, this.rOpen, 460, 'Cubic.easeIn', 80);
      this.scene.tweens.add({ targets: cam, zoom: this.baseZoom, duration: 460, delay: 60, ease: 'Sine.easeInOut' });
      this.walk(0, -70, 360, Direction.UP, 60);
      this.scene.time.delayedCall(60, () => this.panToRoom(480));
      this.scene.time.delayedCall(580, () => {
        this.hideIris();
        this.spawnAnimals();
        this.state = 'in';
      });
    });
  }

  // ── Salir ───────────────────────────────────────────────────────────────────

  leave(): void {
    if (this.state !== 'in') return;
    this.state = 'leaving';
    const cam = this.scene.cameras.main;
    cam.removeBounds();
    cam.panEffect.reset();
    cam.startFollow(this.host.followTarget, true, 0.2, 0.2);
    const b = this.building;
    const dx = this.ix + this.doorLX - this.outDoor.x, dy = this.iy + this.doorLY - this.outDoor.y;
    const irisIn = { x: (b?.x ?? this.outDoor.x) + dx, y: (b ? b.y + b.displayHeight * 0.05 : this.outDoor.y) + dy };

    this.walk(0, 30, 220, Direction.DOWN);
    this.animals.forEach(a => a.destroy());
    this.animals = [];
    const o = { s: 1 };
    this.scene.tweens.add({ targets: o, s: this.s0, duration: 320, ease: 'Cubic.easeIn', onUpdate: () => this.applyScale(o.s) });
    this.setIris(irisIn.x, irisIn.y, this.rOpen, true);
    this.tweenIris(irisIn, this.rOpen, this.rBarn, 320, 'Cubic.easeOut');
    this.scene.tweens.add({ targets: cam, zoom: this.baseZoom * Z_BUMP, duration: 320, ease: 'Sine.easeInOut' });
    if (this.ghost) {
      this.ghost.setPosition((b?.x ?? 0) + dx, (b?.y ?? 0) + dy).setAlpha(0).setVisible(!!b);
      this.scene.tweens.add({ targets: this.ghost, alpha: 1, duration: 130, delay: 190 });
    }

    this.scene.time.delayedCall(330, () => {
      // De vuelta fuera, en la puerta.
      const p = this.host.player.getPosition();
      this.host.player.setPositionXY(p.x - dx, p.y - dy);
      cam.scrollX -= dx; cam.scrollY -= dy;
      this.host.setCollisionOverride(null);
      this.root.setVisible(false);
      this.voidRect.setVisible(false);
      this.motes.forEach(m => m.img.setVisible(false));
      this.ghost?.setVisible(false);
      const c = { x: irisIn.x - dx, y: irisIn.y - dy };
      this.setIris(c.x, c.y, this.rBarn, true);
      this.tweenIris(c, this.rBarn, this.rOpen, 340, 'Cubic.easeIn');
      this.scene.tweens.add({ targets: cam, zoom: this.baseZoom, duration: 340, ease: 'Sine.easeInOut' });
      this.walk(0, 40, 240, Direction.DOWN);
      this.scene.time.delayedCall(350, () => {
        this.hideIris();
        this.host.restoreCameraBounds();
        this.state = 'out';
      });
    });
  }

  destroy(): void {
    this.animals.forEach(a => a.destroy());
    this.animals = [];
  }

  // ── Animación ───────────────────────────────────────────────────────────────

  /** Coloca el interior a escala `s` con la puerta clavada en su sitio. */
  private applyScale(s: number): void {
    this.root.setScale(s);
    this.root.setPosition(this.ix + this.doorLX - this.doorLX * s, this.iy + this.doorLY - this.doorLY * s);
    // El vacío oscuro solo tapa de verdad cuando el interior ya cubre la vista.
    this.voidRect.setAlpha(Phaser.Math.Clamp((s - this.s0) / (1 - this.s0), 0, 1));
  }

  /** Encuadra la nave: barrido de cámara hasta donde la dejarán los límites del interior y
   *  luego límites + seguimiento normal (sin salto al activar los límites). */
  private panToRoom(ms: number): void {
    const cam = this.scene.cameras.main;
    const m = TS * 1.5;
    const dw = cam.width / this.baseZoom, dh = cam.height / this.baseZoom;
    // Si la nave cabe en pantalla en un eje, los límites se ensanchan a la vista y quedan
    // centrados en ella (Phaser, con límites menores que la vista, la pega a la izquierda).
    const bw = Math.max(this.pw + 2 * m, dw), bh = Math.max(this.ph + 2 * m, dh);
    const bx = this.ix + this.pw / 2 - bw / 2, by = this.iy + this.ph / 2 - bh / 2;
    const t = this.host.followTarget;
    const fx = t.x - cam.followOffset.x, fy = t.y - 70 - cam.followOffset.y;
    const tx = dw >= bw - 1 ? bx + bw / 2 : Phaser.Math.Clamp(fx, bx + dw / 2, bx + bw - dw / 2);
    const ty = dh >= bh - 1 ? by + bh / 2 : Phaser.Math.Clamp(fy, by + dh / 2, by + bh - dh / 2);
    cam.stopFollow();
    cam.pan(tx, ty, ms, 'Sine.easeInOut', true, (_c: Phaser.Cameras.Scene2D.Camera, p: number) => {
      if (p < 1 || this.state === 'leaving') return;
      cam.setBounds(bx, by, bw, bh);
      cam.startFollow(t, true, 0.2, 0.2);
    });
  }

  private walk(dx: number, dy: number, ms: number, dir: Direction, delay = 0): void {
    const pl = this.host.player;
    const o = { k: 0 };
    let last = 0;
    this.scene.tweens.add({
      targets: o, k: 1, duration: ms, delay, ease: 'Sine.easeOut',
      onStart: () => pl.startAnimation(dir),
      onUpdate: () => {
        const p = pl.getPosition();
        pl.setPositionXY(p.x + dx * (o.k - last), p.y + dy * (o.k - last));
        last = o.k;
      },
      onComplete: () => pl.stopAnimation(dir),
    });
  }

  private setIris(cx: number, cy: number, r: number, visible: boolean): void {
    const d = r / 0.4;   // el hueco de la textura es el 40% de su lado
    this.irisImg.setPosition(cx, cy).setDisplaySize(d, d).setVisible(visible);
    const B = 40000, h = d / 2;
    const [t, bo, l, ri] = this.irisRects;
    t.setPosition(cx - B, cy - B).setDisplaySize(2 * B, B - h + 1).setVisible(visible);
    bo.setPosition(cx - B, cy + h - 1).setDisplaySize(2 * B, B).setVisible(visible);
    l.setPosition(cx - B, cy - h).setDisplaySize(B - h + 1, d).setVisible(visible);
    ri.setPosition(cx + h - 1, cy - h).setDisplaySize(B, d).setVisible(visible);
  }

  private tweenIris(c: { x: number; y: number }, from: number, to: number, ms: number, ease: string, delay = 0): void {
    const o = { r: from };
    this.scene.tweens.add({ targets: o, r: to, duration: ms, delay, ease, onUpdate: () => this.setIris(c.x, c.y, o.r, true) });
  }

  private hideIris(): void {
    this.irisImg.setVisible(false);
    this.irisRects.forEach(r => r.setVisible(false));
  }

  private spawnAnimals(): void {
    if (this.kind !== 'stable') return;
    const pen: string[] = [], coop: string[] = [];
    for (let r = 10; r <= 19; r++) for (let c = 3; c <= 12; c++) pen.push(`${c + this.ox},${r + this.oy}`);
    for (let r = 10; r <= 20; r++) for (let c = 27; c <= 37; c++) coop.push(`${c + this.ox},${r + this.oy}`);
    const penSet = new Set(pen), coopSet = new Set(coop);
    const put = (id: string, c: number, r: number, area: Set<string>) => {
      const a = createFarmAnimal(this.scene, id, { x: c + this.ox, y: r + this.oy }, area, this.blockedAbs);
      if (!a) return;
      this.animals.push(a);
      const s = (a as unknown as { sprite: Phaser.GameObjects.Sprite }).sprite;
      if (s) { s.setAlpha(0); this.scene.tweens.add({ targets: s, alpha: 1, duration: 250 }); }
    };
    put('cow', 5, 12, penSet); put('cow', 10, 16, penSet); put('calf', 7, 17, penSet); put('donkey', 11, 11, penSet);
    put('sheep', 4, 18, penSet);
    put('hen', 29, 12, coopSet); put('hen', 33, 14, coopSet); put('hen', 35, 18, coopSet); put('rooster', 36, 11, coopSet);
    put('chick', 30, 17, coopSet); put('chick', 31, 17, coopSet); put('turkey', 32, 19, coopSet); put('duck', 28, 19, coopSet);
    const nap = new Set<string>();
    for (let c = 18; c <= 23; c++) for (let r = 6; r <= 8; r++) nap.add(`${c + this.ox},${r + this.oy}`);
    put('cat', 20, 7, nap); put('dog', 22, 6, nap);
  }

  // ── Construcción (una vez) ──────────────────────────────────────────────────

  private block(c0: number, r0: number, c1: number, r1: number): void {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      this.blockedLocal.add(`${c},${r}`);
      this.blockedAbs.add(`${c + this.ox},${r + this.oy}`);
    }
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    const sc = this.scene;
    makeTextures(sc);

    // Vacío alrededor (tapa el bioma, el clima y todo lo de fuera).
    this.voidRect = sc.add.rectangle(this.ix - 6000, this.iy - 6000, this.pw + 12000, this.ph + 12000, this.kind === 'house' ? 0x2f2929 : 0x0d0805)
      .setOrigin(0).setDepth(this.iy - 20).setVisible(false);
    this.root = sc.add.container(this.ix, this.iy).setDepth(this.iy - 10).setVisible(false);
    const add = <T extends Prop>(o: T): T => { this.root.add(o); return o; };
    this.makeIris();
    if (this.kind === 'house') { this.buildHouse(add); return; }

    // Suelo de tablones.
    add(sc.add.tileSprite(TS * 0.5, 3 * TS, (W - 1) * TS, (H - 3.5) * TS, 'int_planks').setOrigin(0).setTileScale(3));
    // Paja suelta por el suelo (semilla fija).
    const rnd = new Phaser.Math.RandomDataGenerator(['establo']);
    for (let i = 0; i < 160; i++) {
      add(sc.add.image(rnd.between(TS, (W - 1) * TS), rnd.between(3.4 * TS, (H - 1.3) * TS), 'int_straw', rnd.between(0, 2))
        .setScale(3).setAlpha(rnd.realInRange(0.55, 0.95)).setFlipX(rnd.frac() < 0.5));
    }
    // Pared del fondo (alta: se ve de frente) con viga y dos ventanas por las que entra la luz.
    add(sc.add.tileSprite(0, 0, W * TS, 3 * TS, 'int_wall').setOrigin(0).setTileScale(3));
    add(sc.add.rectangle(0, 3 * TS - 10, W * TS, 10, 0x2a170b).setOrigin(0));
    add(sc.add.rectangle(0, 0, W * TS, 14, 0x3a2312).setOrigin(0));
    for (const wx of [9, 20, 31]) {
      add(sc.add.image(wx * TS, 1.2 * TS, 'int_window').setScale(3));
      // Rayo de luz diagonal + motas de polvo.
      const g = add(sc.add.graphics());
      g.fillStyle(0xfff1c2, 0.09);
      g.fillPoints([
        new Phaser.Math.Vector2(wx * TS - 40, 1.6 * TS), new Phaser.Math.Vector2(wx * TS + 40, 1.6 * TS),
        new Phaser.Math.Vector2(wx * TS + 5 * TS, 16 * TS), new Phaser.Math.Vector2(wx * TS + 2 * TS, 16 * TS),
      ], true);
      g.fillStyle(0xfff1c2, 0.06);
      g.fillEllipse(wx * TS + 3.5 * TS, 16 * TS, 3.4 * TS, 1.1 * TS);
      g.setBlendMode(Phaser.BlendModes.ADD);
      for (let i = 0; i < 9; i++) {
        const img = add(sc.add.image(wx * TS + rnd.between(0, 3 * TS), rnd.between(2 * TS, 15 * TS), 'int_mote')
          .setScale(3).setBlendMode(Phaser.BlendModes.ADD));
        this.motes.push({ img, vx: rnd.realInRange(4, 12), vy: rnd.realInRange(6, 16), ph: rnd.frac() * 6 });
      }
    }
    // Paredes laterales y frontal (vista cenital: solo su canto).
    add(sc.add.tileSprite(0, 3 * TS, TS * 0.5, (H - 3) * TS, 'int_beam').setOrigin(0).setTileScale(3));
    add(sc.add.tileSprite((W - 0.5) * TS, 3 * TS, TS * 0.5, (H - 3) * TS, 'int_beam').setOrigin(0).setTileScale(3));
    add(sc.add.tileSprite(0, (H - 0.5) * TS, DOOR_C0 * TS, TS * 0.5, 'int_beam').setOrigin(0).setTileScale(3));
    add(sc.add.tileSprite((DOOR_C1 + 1) * TS, (H - 0.5) * TS, (W - DOOR_C1 - 1) * TS, TS * 0.5, 'int_beam').setOrigin(0).setTileScale(3));
    // Luz de la calle entrando por la puerta.
    const dl = add(sc.add.image(this.doorLX, (H - 0.3) * TS, 'int_glow').setScale(5, 2.6).setTint(0xfff0c8).setAlpha(0.35));
    dl.setBlendMode(Phaser.BlendModes.ADD);
    this.block(0, 0, W - 1, 2);           // pared del fondo
    this.block(0, 3, 0, H - 1);           // izquierda
    this.block(W - 1, 3, W - 1, H - 1);   // derecha
    this.block(0, H - 1, DOOR_C0 - 1, H - 1);
    this.block(DOOR_C1 + 1, H - 1, W - 1, H - 1);

    // Pajar: balas apiladas contra la pared del fondo, a la izquierda.
    for (let i = 0; i < 4; i++) add(sc.add.image((1.5 + i) * TS + 6, 4.6 * TS, 'int_bale').setScale(3));
    for (let i = 0; i < 3; i++) add(sc.add.image((2 + i) * TS + 6, 3.75 * TS, 'int_bale').setScale(3));
    add(sc.add.image(3.4 * TS, 2.95 * TS, 'int_bale').setScale(3));
    this.block(1, 3, 5, 4);
    // Montón de heno suelto a la derecha.
    add(sc.add.image(36.5 * TS, 4 * TS, 'int_haypile').setScale(3));
    this.block(35, 3, 38, 4);
    // Mostrador del establo (abre la tienda de animales) con libro y saco de monedas.
    add(sc.add.image(30.5 * TS, 4 * TS, 'int_counter').setScale(3));
    this.block(29, 3, 32, 4);
    // Abrevadero.
    add(sc.add.image(16 * TS, 11.5 * TS, 'int_trough').setScale(3));
    this.block(15, 11, 16, 11);

    // Cercado de las vacas (izquierda) y del gallinero (derecha), con su portilla.
    this.fence(2, 9, 13, 20, [[7, 20], [8, 20]]);
    this.fence(26, 9, 38, 21, [[26, 15], [26, 16]]);

    // Faroles colgados en la pared del fondo, con halo cálido.
    for (const lx of [4, 15, 26, 36]) {
      add(sc.add.image(lx * TS, 1.9 * TS, 'int_lantern').setScale(3));
      const g = add(sc.add.image(lx * TS, 2.1 * TS, 'int_glow').setScale(3.6).setTint(0xffb050).setAlpha(0.55));
      g.setBlendMode(Phaser.BlendModes.ADD);
      this.glows.push(g);
    }
    // Sombra suave en las esquinas (viñeta del propio granero).
    const vg = add(sc.add.image(W * TS / 2, H * TS / 2, 'int_vignette').setDisplaySize(W * TS, H * TS));
    vg.setAlpha(0.8);

  }

  /** Iris (por encima de todo). */
  private makeIris(): void {
    this.irisImg = this.scene.add.image(0, 0, 'int_iris').setDepth(D_IRIS).setVisible(false);
    for (let i = 0; i < 4; i++) {
      this.irisRects.push(this.scene.add.rectangle(0, 0, 1, 1, 0x000000).setOrigin(0).setDepth(D_IRIS).setVisible(false));
    }
  }

  /** Casa principal: el interior ya montado del pack «home» (suelo, paredes y muebles en una
   *  sola imagen) + luz de la calle por la puerta y una viñeta cálida. */
  private buildHouse(add: <T extends Prop>(o: T) => T): void {
    const sc = this.scene;
    add(sc.add.image(0, 0, HOUSE_INTERIOR_KEY).setOrigin(0).setScale(HOUSE_SCALE));
    const dl = add(sc.add.image(this.doorLX, this.doorLY - 10, 'int_glow').setScale(3.2, 2).setTint(0xfff0c8).setAlpha(0.3));
    dl.setBlendMode(Phaser.BlendModes.ADD);
    add(sc.add.image(this.pw / 2, this.ph / 2, 'int_vignette').setDisplaySize(this.pw, this.ph).setAlpha(0.45));
  }

  /** Cerca rectangular de troncos (en casillas locales) con huecos de portilla. */
  private fence(c0: number, r0: number, c1: number, r1: number, gaps: [number, number][]): void {
    const isGap = (c: number, r: number) => gaps.some(([gc, gr]) => gc === c && gr === r);
    const g = this.scene.add.graphics();
    this.root.add(g);
    const rail = (x0: number, y0: number, x1: number, y1: number) => {
      g.lineStyle(10, 0x3b2412, 1).lineBetween(x0, y0 + 3, x1, y1 + 3);
      g.lineStyle(7, 0x8a5a2f, 1).lineBetween(x0, y0, x1, y1);
      g.lineStyle(2, 0xb27a44, 1).lineBetween(x0, y0 - 2, x1, y1 - 2);
    };
    const post = (c: number, r: number) => {
      const x = (c + 0.5) * TS, y = (r + 0.5) * TS;
      g.fillStyle(0x2a170b, 1).fillRect(x - 8, y - 12, 16, 22);
      g.fillStyle(0x6e4423, 1).fillRect(x - 6, y - 14, 12, 20);
      g.fillStyle(0x9a6a3a, 1).fillRect(x - 6, y - 14, 12, 4);
    };
    const cells: [number, number][] = [];
    for (let c = c0; c <= c1; c++) { cells.push([c, r0]); cells.push([c, r1]); }
    for (let r = r0 + 1; r < r1; r++) { cells.push([c0, r]); cells.push([c1, r]); }
    for (const [c, r] of cells) {
      if (isGap(c, r)) continue;
      this.block(c, r, c, r);
      const x = (c + 0.5) * TS, y = (r + 0.5) * TS;
      // Tramo hacia el vecino derecho / inferior si también es cerca.
      const right = c < c1 && (r === r0 || r === r1) && !isGap(c + 1, r);
      const down = r < r1 && (c === c0 || c === c1) && !isGap(c, r + 1);
      if (right) rail(x, y - 4, x + TS, y - 4);
      if (down) rail(x, y, x, y + TS);
    }
    for (const [c, r] of cells) if (!isGap(c, r)) post(c, r);
  }
}

// ── Texturas pixel-art generadas (no hay tileset de interiores en el proyecto) ──

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  if (!t) return;
  draw(t.getContext());
  t.refresh();
}

function makeTextures(scene: Phaser.Scene): void {
  const px = (c: CanvasRenderingContext2D, col: string, x: number, y: number, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };

  // Tablones del suelo: 4 hileras de 6 px, juntas desplazadas, clavos.
  canvasTex(scene, 'int_planks', 32, 24, c => {
    const tones = ['#9a693b', '#8c5e34', '#a5733f', '#93633a'];
    const joints = [10, 26, 4, 19];
    for (let row = 0; row < 4; row++) {
      const y = row * 6;
      px(c, tones[row], 0, y, 32, 6);
      px(c, '#b07d4a', 0, y, 32, 1);                 // canto claro
      px(c, '#5a3a1f', 0, y + 5, 32, 1);             // junta
      const j = joints[row];
      px(c, '#5a3a1f', j, y, 1, 5);
      px(c, '#3f2714', j + 2, y + 2); px(c, '#3f2714', (j + 14) % 32, y + 2);
      // Vetas.
      px(c, 'rgba(60,35,15,0.35)', (j + 5) % 32, y + 3, 5, 1);
      px(c, 'rgba(255,220,160,0.12)', (j + 18) % 32, y + 2, 4, 1);
    }
  });
  // Pared del fondo: tablas verticales con una viga.
  canvasTex(scene, 'int_wall', 16, 48, c => {
    const tones = ['#6e4627', '#64401f', '#734b2a', '#5f3c1f'];
    for (let i = 0; i < 4; i++) {
      px(c, tones[i], i * 4, 0, 4, 48);
      px(c, '#82572f', i * 4, 0, 1, 48);
      px(c, '#3a2312', i * 4 + 3, 0, 1, 48);
    }
    px(c, '#4a2d16', 0, 20, 16, 5); px(c, '#7a5230', 0, 20, 16, 1); px(c, '#2a170b', 0, 25, 16, 1);
    px(c, '#c9a36a', 3, 22); px(c, '#c9a36a', 11, 22);
  });
  // Canto de pared (laterales y frontal).
  canvasTex(scene, 'int_beam', 8, 8, c => {
    px(c, '#4a2d16', 0, 0, 8, 8); px(c, '#6b4325', 1, 1, 6, 6); px(c, '#2a170b', 0, 7, 8, 1);
    px(c, '#7f5530', 1, 1, 6, 1);
  });
  // Ventana con cielo y cruceta.
  canvasTex(scene, 'int_window', 22, 18, c => {
    px(c, '#2a170b', 0, 0, 22, 18);
    const g = c.createLinearGradient(0, 2, 0, 16); g.addColorStop(0, '#bfe6ff'); g.addColorStop(1, '#fff1c8');
    c.fillStyle = g; c.fillRect(2, 2, 18, 14);
    px(c, '#4a2d16', 10, 2, 2, 14); px(c, '#4a2d16', 2, 8, 18, 2);
    px(c, '#7a5230', 0, 16, 22, 2);
  });
  // Bala de paja.
  canvasTex(scene, 'int_bale', 18, 14, c => {
    px(c, '#6e5018', 0, 1, 18, 13);
    px(c, '#d8b24a', 1, 1, 16, 11); px(c, '#efd27a', 1, 1, 16, 3); px(c, '#b8902f', 1, 10, 16, 2);
    for (let x = 2; x < 17; x += 3) px(c, '#c49a38', x, 5, 1, 4);
    px(c, '#7a5520', 5, 1, 1, 11); px(c, '#7a5520', 12, 1, 1, 11);
  });
  // Montón de heno.
  canvasTex(scene, 'int_haypile', 40, 22, c => {
    c.fillStyle = '#6e5018'; c.beginPath(); c.ellipse(20, 14, 19, 8, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d8b24a'; c.beginPath(); c.ellipse(20, 12, 18, 8, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#efd27a'; c.beginPath(); c.ellipse(17, 9, 11, 4, 0, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 26; i++) px(c, i % 2 ? '#b8902f' : '#f6e09a', 4 + (i * 7) % 32, 6 + (i * 5) % 12, 2, 1);
  });
  // Mostrador con libro y saco de monedas.
  canvasTex(scene, 'int_counter', 64, 26, c => {
    px(c, '#2a170b', 0, 4, 64, 22);
    px(c, '#8a5a2f', 1, 4, 62, 8); px(c, '#b27a44', 1, 4, 62, 1);
    px(c, '#5e3b1f', 1, 12, 62, 13);
    for (let x = 6; x < 64; x += 10) px(c, '#3f2714', x, 12, 1, 13);
    px(c, '#efe2c0', 10, 1, 14, 8); px(c, '#c8b48e', 16, 1, 2, 8); px(c, '#7a2a1f', 10, 8, 14, 1);
    px(c, '#8a6a3a', 42, 0, 10, 9); px(c, '#b8925a', 43, 1, 8, 3); px(c, '#4a3015', 45, 0, 4, 1);
    px(c, '#ffd84a', 54, 6, 3, 2); px(c, '#e0a92a', 57, 7, 3, 2); px(c, '#ffd84a', 55, 8, 3, 1);
  });
  // Abrevadero.
  canvasTex(scene, 'int_trough', 34, 14, c => {
    px(c, '#2a170b', 0, 2, 34, 12); px(c, '#7a4e2b', 1, 2, 32, 11); px(c, '#9a6a3a', 1, 2, 32, 1);
    px(c, '#3f88b8', 3, 4, 28, 6); px(c, '#7fc4ea', 4, 4, 10, 1); px(c, '#9fd8f5', 18, 5, 6, 1);
  });
  // Farol.
  canvasTex(scene, 'int_lantern', 8, 12, c => {
    px(c, '#2a2a2a', 3, 0, 2, 2); px(c, '#3a3030', 1, 2, 6, 9); px(c, '#ffcf6a', 2, 4, 4, 5); px(c, '#fff3c0', 3, 5, 2, 2);
    px(c, '#1c1c1c', 1, 11, 6, 1);
  });
  // Briznas de paja (3 frames de 6×3).
  canvasTex(scene, 'int_straw', 18, 3, c => {
    px(c, '#d8b24a', 0, 1, 5, 1); px(c, '#efd27a', 1, 0, 2, 1);
    px(c, '#c49a38', 6, 0, 2, 1); px(c, '#d8b24a', 8, 1, 3, 1);
    px(c, '#efd27a', 12, 2, 4, 1); px(c, '#b8902f', 14, 1, 2, 1);
  });
  const straw = scene.textures.get('int_straw');
  if (!straw.has('0')) for (let i = 0; i < 3; i++) straw.add(String(i), 0, i * 6, 0, 6, 3);
  canvasTex(scene, 'int_mote', 1, 1, c => px(c, '#fff6d8', 0, 0));
  // Halo radial blanco (se tiñe).
  canvasTex(scene, 'int_glow', 64, 64, c => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  // Viñeta: esquinas en sombra.
  canvasTex(scene, 'int_vignette', 128, 80, c => {
    const g = c.createRadialGradient(64, 40, 20, 64, 40, 78);
    g.addColorStop(0, 'rgba(20,10,4,0)'); g.addColorStop(0.7, 'rgba(20,10,4,0.15)'); g.addColorStop(1, 'rgba(20,10,4,0.6)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 80);
  });
  // Iris: negro con un hueco redondo de borde suave (hueco = 40% del lado).
  canvasTex(scene, 'int_iris', 256, 256, c => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.62, 'rgba(0,0,0,0)');
    g.addColorStop(0.8, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  });
}
