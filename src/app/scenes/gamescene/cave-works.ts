import Phaser from 'phaser';
import { Subscription } from 'rxjs';
import { CaveWorksService, CaveDrill, CavePost, CaveVein, CaveTileCtx } from 'src/app/services/cave-works.service';
import { spawnFloatingText } from './floating-text';

/**
 * Cueva automática, lo que se VE en la caverna (la economía está en CaveWorksService):
 * vías de raíles pintadas casilla a casilla, taladros sobre las vetas, vagonetas que van y
 * vienen del taladro a la tolva, la tolva con su contador, puestos con su gólem (que pica por
 * la cámara y vuelve al puesto a descargar; descansa cuando se le acaba la energía), el
 * derrumbe que corta una vía y el modo construir (rejilla + vetas libres resaltadas).
 *
 * El arte de taladro, vagoneta, tolva, puesto y derrumbe se DIBUJA aquí a píxel (no hay
 * sprites de eso en los packs). Los gólems son los del pack (golem1/2/3 según el núcleo).
 */
export interface CaveWorksHooks {
  TS: number;
  mapW: number;
  mapH: number;
  /** Casilla no pisable (muro, roca, o algo nuestro que bloquea). */
  isBlocked(x: number, y: number): boolean;
  /** Veta pintada en el mapa en esa casilla (zona «minerales» / «gemas»), o null. */
  veinAt(x: number, y: number): CaveVein | null;
  veinTiles(): { x: number; y: number }[];
  /** Roca de mena/gema del mapa que ocupa esa casilla (el taladro se puede montar encima). */
  rockAt(x: number, y: number): CaveVein | null;
  /** Quita esa roca (sin botín): el taladro ocupa su sitio. */
  takeRock(x: number, y: number): void;
  setBlocked(x: number, y: number, on: boolean): void;
  playerPos(): { x: number; y: number };
  openWindow(): void;
  t(key: string, params?: Record<string, unknown>): string;
  sfx(id: string): void;
}

const GOLEM_SCALE = 1.5;
const GOLEM_SPEED = 70;      // px/s
const CART_SPEED = 110;      // px/s
const GOLEM_RADIUS = 4;      // casillas alrededor del puesto por las que pica
const DEPTH_RAILS = 6;
/** Columna del cofre de la mina en la hoja «chests» (filas = cada vez más abierto). */
const CHEST_COL = 6;
const DEPTH_GRID = 7;

type Dir = 'down' | 'up' | 'left' | 'right';
const DIR_ROW: Record<Dir, number> = { down: 0, up: 1, left: 2, right: 3 };

interface DrillActor { d: CaveDrill; base: Phaser.GameObjects.Image; bit: Phaser.GameObjects.Image; led: Phaser.GameObjects.Rectangle; puff: number; }
interface CartActor { drillId: number; img: Phaser.GameObjects.Image; pts: { x: number; y: number }[]; seg: number[]; len: number; pos: number; dir: 1 | -1; wait: number; kind: CaveVein; }
interface GolemActor {
  post: CavePost; variant: number; sprite: Phaser.GameObjects.Sprite; chunk: Phaser.GameObjects.Image;
  state: 'idle' | 'walk' | 'mine' | 'rest'; timer: number; tx: number; ty: number; then: 'mine' | 'drop' | 'rest';
  carrying: boolean; tripMs: number; hx: number; hy: number;
}
interface PostActor { p: CavePost; img: Phaser.GameObjects.Image; }

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): void {
  if (scene.textures.exists(key)) return;
  const t = scene.textures.createCanvas(key, w, h);
  draw(t.getContext());
  t.refresh();
  t.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

export class CaveWorks {
  private drills = new Map<number, DrillActor>();
  private posts = new Map<number, PostActor>();
  private golems = new Map<number, GolemActor>();
  private carts: CartActor[] = [];
  private railGfx: Phaser.GameObjects.Graphics;
  private gridGfx: Phaser.GameObjects.Graphics;
  private hopper: Phaser.GameObjects.Sprite;
  private pile: Phaser.GameObjects.Image;
  private geode: Phaser.GameObjects.Image;
  private label: Phaser.GameObjects.Text;
  private rubble: Phaser.GameObjects.Image | null = null;
  private rubbleMark: Phaser.GameObjects.Text | null = null;
  private subs: Subscription[] = [];
  private labelTimer = 0;
  private lastLay = '';
  private layArmed = false;
  private costWarned = 0;
  private dead = false;

  static preload(scene: Phaser.Scene): void {
    for (const n of [1, 2, 3]) {
      if (!scene.textures.exists(`cw_g${n}_walk`)) scene.load.spritesheet(`cw_g${n}_walk`, `assets/sprites/cave/golem${n}_walk.png`, { frameWidth: 128, frameHeight: 128 });
      if (!scene.textures.exists(`cw_g${n}_atk`))  scene.load.spritesheet(`cw_g${n}_atk`, `assets/sprites/cave/golem${n}_attack.png`, { frameWidth: 128, frameHeight: 128 });
    }
  }

  constructor(private scene: Phaser.Scene, private svc: CaveWorksService, private h: CaveWorksHooks) {
    this.makeTextures();
    this.makeAnims();
    const TS = h.TS, s = svc.state!;
    this.railGfx = scene.add.graphics().setDepth(DEPTH_RAILS);
    this.gridGfx = scene.add.graphics().setDepth(DEPTH_GRID).setVisible(false);

    const hx = s.hopper.x * TS + TS / 2, hy = (s.hopper.y + 1) * TS;
    // El depósito donde llega todo es un COFRE (hoja «chests», columna 6): cerrado si está vacío,
    // entreabierto con algo dentro y abierto del todo cuando está lleno.
    this.hopper = scene.add.sprite(hx, hy, 'chests', CHEST_COL).setOrigin(0.5, 0.86).setScale(3).setDepth(hy);
    this.pile = scene.add.image(hx, hy - 48, 'cw_pile').setOrigin(0.5, 1).setScale(3).setDepth(hy - 1).setVisible(false);
    this.geode = scene.add.image(hx + 4, hy - 74, 'cw_geode').setScale(3).setDepth(hy + 1).setVisible(false);
    scene.tweens.add({ targets: this.geode, alpha: 0.55, duration: 500, yoyo: true, repeat: -1 });
    this.label = scene.add.text(hx, hy - 92, '', { fontSize: '17px', fontStyle: 'bold', color: '#fff0c8', stroke: '#2b1a10', strokeThickness: 5 })
      .setOrigin(0.5, 1).setDepth(5000);
    h.setBlocked(s.hopper.x, s.hopper.y, true);

    this.syncLayout();
    this.syncBlock();
    this.refreshHopper();

    this.subs.push(svc.event$.subscribe(e => {
      if (this.dead) return;
      if (e.type === 'layout') { this.syncLayout(); this.drawGrid(); }
      else if (e.type === 'block') { this.syncBlock(); this.rebuildCarts(); h.sfx('mine'); this.float(e.x * TS + TS / 2, e.y * TS, h.t('CAVE.FLOAT_BLOCK'), '#ff8a70'); }
      else if (e.type === 'cleared') { this.syncBlock(); this.rebuildCarts(); }
      else if (e.type === 'geode') { h.sfx('pick_gem'); this.float(hx, hy - 96, h.t('CAVE.FLOAT_GEODE'), '#d9a8ff'); this.refreshHopper(); }
      else if (e.type === 'collected') this.refreshHopper();
    }));
    this.subs.push(svc.buildMode$.subscribe(on => { if (!this.dead) { this.gridGfx.setVisible(on); this.lastLay = ''; if (on) this.drawGrid(); } }));
  }

  destroy(): void {
    this.dead = true;
    this.subs.forEach(s => s.unsubscribe());
    this.subs = [];
  }

  // ── Texturas dibujadas a píxel ───────────────────────────────────────────────

  private makeTextures(): void {
    const sc = this.scene;
    // Torre de madera de cuatro patas abiertas con el motor de metal arriba (28×32).
    canvasTex(sc, 'cw_drill', 28, 32, c => {
      for (let y = 9; y <= 31; y++) {
        const k = (y - 9) * 9 / 22, xl = Math.round(10 - k), xr = Math.round(17 + k);
        c.fillStyle = '#2b1a10'; c.fillRect(xl - 1, y, 4, 1); c.fillRect(xr - 2, y, 4, 1);
        c.fillStyle = '#8a5530'; c.fillRect(xl, y, 2, 1); c.fillRect(xr - 1, y, 2, 1);
        c.fillStyle = '#c08349'; c.fillRect(xl, y, 1, 1); c.fillRect(xr - 1, y, 1, 1);
      }
      c.fillStyle = '#2b1a10'; c.fillRect(6, 15, 16, 4); c.fillRect(2, 24, 24, 4);
      c.fillStyle = '#6b4425'; c.fillRect(7, 16, 14, 2); c.fillRect(3, 25, 22, 2);
      c.fillStyle = '#1c1714'; c.fillRect(5, 0, 18, 11);
      c.fillStyle = '#6b6357'; c.fillRect(6, 1, 16, 9);
      c.fillStyle = '#cfc7b8'; c.fillRect(6, 1, 16, 1); c.fillRect(6, 1, 1, 9);
      c.fillStyle = '#3d3833'; c.fillRect(8, 4, 5, 4);
      c.fillStyle = '#ffb347'; c.fillRect(9, 5, 3, 2);
      c.fillStyle = '#1c1714'; c.fillRect(22, 3, 3, 4);
    });
    canvasTex(sc, 'cw_bit', 4, 22, c => {
      c.fillStyle = '#1c1714'; c.fillRect(0, 0, 4, 22);
      c.fillStyle = '#cfc7b8'; c.fillRect(1, 0, 2, 19);
      c.fillStyle = '#8f8678'; c.fillRect(1, 19, 2, 2);
    });
    const cart = (key: string, load: string | null) => canvasTex(sc, key, 14, 12, c => {
      if (load) {
        c.fillStyle = '#17120f'; c.fillRect(2, 0, 10, 4);
        c.fillStyle = load; c.fillRect(3, 1, 8, 3);
        c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(4, 1, 2, 1); c.fillRect(8, 2, 2, 1);
      }
      c.fillStyle = '#17120f'; c.fillRect(0, 3, 14, 7);
      c.fillStyle = '#8b8377'; c.fillRect(1, 4, 12, 2);
      c.fillStyle = '#5c554c'; c.fillRect(1, 6, 12, 3);
      c.fillStyle = '#17120f'; c.fillRect(2, 9, 3, 3); c.fillRect(9, 9, 3, 3);
      c.fillStyle = '#6b6357'; c.fillRect(3, 10, 1, 1); c.fillRect(10, 10, 1, 1);
    });
    cart('cw_cart_empty', null);
    cart('cw_cart_ore', '#a9b3c0');
    cart('cw_cart_gem', '#7fe0c0');
    canvasTex(sc, 'cw_hopper', 26, 22, c => {
      for (let y = 4; y < 20; y++) {
        const k = Math.round((y - 4) * 3 / 15);
        c.fillStyle = '#2b1a10'; c.fillRect(1 + k, y, 24 - 2 * k, 1);
        c.fillStyle = y % 5 === 3 ? '#6b4425' : '#8a5530'; c.fillRect(2 + k, y, 22 - 2 * k, 1);
      }
      c.fillStyle = '#2b1a10'; c.fillRect(0, 3, 26, 2); c.fillRect(4, 20, 18, 1);
      c.fillStyle = '#b9b0a0'; c.fillRect(1, 3, 24, 1);
      c.fillStyle = '#6b6357'; c.fillRect(3, 9, 20, 2); c.fillRect(4, 15, 18, 2);
      c.fillStyle = '#2b1a10'; c.fillRect(5, 20, 3, 2); c.fillRect(18, 20, 3, 2);
    });
    canvasTex(sc, 'cw_pile', 18, 8, c => {
      const rows = [[6, 6], [4, 10], [2, 14], [1, 16], [0, 18], [0, 18], [0, 18], [0, 18]];
      rows.forEach(([x, w], y) => { c.fillStyle = '#2b1a10'; c.fillRect(x, y, w, 1); if (w > 2) { c.fillStyle = y < 2 ? '#c8d0da' : '#9aa5b3'; c.fillRect(x + 1, y, w - 2, 1); } });
      c.fillStyle = '#6f7a88'; c.fillRect(5, 4, 3, 2); c.fillRect(11, 5, 3, 2);
    });
    canvasTex(sc, 'cw_geode', 7, 7, c => {
      c.fillStyle = '#2b1a10'; c.fillRect(1, 0, 5, 7); c.fillRect(0, 1, 7, 5);
      c.fillStyle = '#b35cff'; c.fillRect(1, 1, 5, 5);
      c.fillStyle = '#e9c9ff'; c.fillRect(2, 2, 2, 2);
    });
    canvasTex(sc, 'cw_post', 16, 20, c => {
      c.fillStyle = '#1d1310'; c.fillRect(1, 13, 14, 7);
      c.fillStyle = '#8f8678'; c.fillRect(2, 14, 12, 5);
      c.fillStyle = '#b9b0a0'; c.fillRect(2, 14, 12, 1);
      c.fillStyle = '#6b6357'; c.fillRect(2, 18, 12, 1);
      c.fillStyle = '#2b1a10'; c.fillRect(6, 0, 4, 14);
      c.fillStyle = '#8a5530'; c.fillRect(7, 1, 2, 13);
      c.fillStyle = '#2b1a10'; c.fillRect(9, 1, 7, 8);
      c.fillStyle = '#d0752e'; c.fillRect(10, 2, 5, 6);
      c.fillStyle = '#ffd79a'; c.fillRect(12, 4, 1, 2);
    });
    canvasTex(sc, 'cw_rubble', 24, 18, c => {
      const blob = (x: number, y: number, w: number, hh: number) => {
        c.fillStyle = '#1d1310'; c.fillRect(x + 1, y, w - 2, hh); c.fillRect(x, y + 1, w, hh - 2);
        c.fillStyle = '#5d4034'; c.fillRect(x + 1, y + 1, w - 2, hh - 2);
        c.fillStyle = '#86604c'; c.fillRect(x + 2, y + 1, w - 5, 1); c.fillRect(x + 1, y + 2, 1, hh - 5);
      };
      blob(0, 7, 12, 11); blob(10, 4, 14, 14); blob(5, 0, 10, 9);
    });
    canvasTex(sc, 'cw_chunk', 5, 5, c => {
      c.fillStyle = '#17120f'; c.fillRect(0, 1, 5, 3); c.fillRect(1, 0, 3, 5);
      c.fillStyle = '#b9c2cf'; c.fillRect(1, 1, 3, 3);
    });
    canvasTex(sc, 'cw_dust', 4, 4, c => { c.fillStyle = '#cdb89a'; c.fillRect(1, 0, 2, 4); c.fillRect(0, 1, 4, 2); });
  }

  private makeAnims(): void {
    const a = this.scene.anims;
    for (const n of [1, 2, 3]) {
      for (const dir of Object.keys(DIR_ROW) as Dir[]) {
        const row = DIR_ROW[dir];
        if (!a.exists(`cw_g${n}_walk_${dir}`)) a.create({ key: `cw_g${n}_walk_${dir}`, frames: a.generateFrameNumbers(`cw_g${n}_walk`, { start: row * 8, end: row * 8 + 7 }), frameRate: 9, repeat: -1 });
        if (!a.exists(`cw_g${n}_atk_${dir}`)) a.create({ key: `cw_g${n}_atk_${dir}`, frames: a.generateFrameNumbers(`cw_g${n}_atk`, { start: row * 9, end: row * 9 + 8 }), frameRate: 9, repeat: -1 });
      }
    }
  }

  // ── Sincronizar con el estado ────────────────────────────────────────────────

  private cx(tx: number): number { return tx * this.h.TS + this.h.TS / 2; }
  private cy(ty: number): number { return ty * this.h.TS + this.h.TS / 2; }

  private syncLayout(): void {
    const s = this.svc.state;
    if (!s) return;
    const TS = this.h.TS, sc = this.scene;

    // Taladros
    const liveDrills = new Set(s.drills.map(d => d.id));
    for (const [id, a] of this.drills) {
      if (liveDrills.has(id)) continue;
      a.base.destroy(); a.bit.destroy(); a.led.destroy();
      this.h.setBlocked(a.d.x, a.d.y, false);
      this.drills.delete(id);
    }
    for (const d of s.drills) {
      const old = this.drills.get(d.id);
      if (old) { old.d = d; continue; }
      const x = this.cx(d.x), y = (d.y + 1) * TS - 4;
      const bit = sc.add.image(x, y - 66, 'cw_bit').setOrigin(0.5, 0).setScale(3).setDepth(y - 1);
      const base = sc.add.image(x, y, 'cw_drill').setOrigin(0.5, 1).setScale(3).setDepth(y);
      const led = sc.add.rectangle(x + 18, y - 78, 6, 6, 0x7cfc6a).setDepth(y + 1);
      this.drills.set(d.id, { d, base, bit, led, puff: Math.random() * 900 });
      this.h.setBlocked(d.x, d.y, true);
    }

    // Puestos y gólems
    const livePosts = new Set(s.posts.map(p => p.id));
    for (const [id, a] of this.posts) {
      if (livePosts.has(id)) continue;
      a.img.destroy();
      this.posts.delete(id);
    }
    for (const p of s.posts) {
      const old = this.posts.get(p.id);
      if (old) { old.p = p; continue; }
      const y = (p.y + 1) * TS - 6;
      this.posts.set(p.id, { p, img: sc.add.image(this.cx(p.x), y, 'cw_post').setOrigin(0.5, 1).setScale(3).setDepth(y - 30) });
    }
    for (const [id, g] of this.golems) {
      const p = s.posts.find(v => v.id === id);
      const variant = p?.golem ? Math.min(3, p.golem.core) : 0;
      if (p?.golem && variant === g.variant) { g.post = p; continue; }
      g.sprite.destroy(); g.chunk.destroy();
      this.golems.delete(id);
    }
    for (const p of s.posts) {
      if (!p.golem || this.golems.has(p.id)) continue;
      const variant = Math.min(3, p.golem.core);
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => !this.h.isBlocked(p.x + dx, p.y + dy)) ?? [0, 0];
      const x = this.cx(p.x) + side[0] * TS * 0.7, y = this.cy(p.y) + 8 + side[1] * TS * 0.7;
      const sprite = sc.add.sprite(x, y, `cw_g${variant}_walk`, 0).setOrigin(0.5, 0.6).setScale(GOLEM_SCALE).setDepth(y);
      const chunk = sc.add.image(x, y - 70, 'cw_chunk').setScale(3).setDepth(y + 1).setVisible(false);
      this.golems.set(p.id, { post: p, variant, sprite, chunk, state: 'idle', timer: 400, tx: x, ty: y, then: 'mine', carrying: false, tripMs: 0, hx: x, hy: y });
    }

    this.drawRails();
    this.rebuildCarts();
  }

  private drawRails(): void {
    const s = this.svc.state, g = this.railGfx, TS = this.h.TS;
    g.clear();
    if (!s) return;
    const rails = new Set(s.rails);
    const linked = (x: number, y: number) =>
      rails.has(`${x},${y}`) || (s.hopper.x === x && s.hopper.y === y) || s.drills.some(d => d.x === x && d.y === y);
    const tiles = s.rails.map(k => { const [x, y] = k.split(',').map(Number); return { x, y }; });
    const arms = (t: { x: number; y: number }) => {
      const a = { e: linked(t.x + 1, t.y), w: linked(t.x - 1, t.y), s: linked(t.x, t.y + 1), n: linked(t.x, t.y - 1) };
      if (!a.e && !a.w && !a.s && !a.n) { a.e = true; a.w = true; }   // suelto: tramo horizontal
      return a;
    };
    const half = TS / 2, B = 15, R = 8;   // semiancho del balasto, separación de los raíles
    // 1) balasto
    g.fillStyle(0x2e2019, 1);
    for (const t of tiles) {
      const cx = this.cx(t.x), cy = this.cy(t.y), a = arms(t);
      g.fillRect(cx - B, cy - B, B * 2, B * 2);
      if (a.e) g.fillRect(cx, cy - B, half, B * 2);
      if (a.w) g.fillRect(cx - half, cy - B, half, B * 2);
      if (a.s) g.fillRect(cx - B, cy, B * 2, half);
      if (a.n) g.fillRect(cx - B, cy - half, B * 2, half);
    }
    // 2) traviesas
    g.fillStyle(0x7a5230, 1);
    for (const t of tiles) {
      const cx = this.cx(t.x), cy = this.cy(t.y), a = arms(t);
      for (const o of [-18, -6, 6, 18]) {
        if ((o > 0 && a.e) || (o < 0 && a.w)) g.fillRect(cx + o - 3, cy - 13, 6, 26);
        if ((o > 0 && a.s) || (o < 0 && a.n)) g.fillRect(cx - 13, cy + o - 3, 26, 6);
      }
    }
    // 3) raíles
    g.fillStyle(0xb9bcc4, 1);
    for (const t of tiles) {
      const cx = this.cx(t.x), cy = this.cy(t.y), a = arms(t);
      for (const o of [-R, R]) {
        if (a.e) g.fillRect(cx - R - 1, cy + o - 1, half + R + 1, 3);
        if (a.w) g.fillRect(cx - half, cy + o - 1, half + R + 1, 3);
        if (a.s) g.fillRect(cx + o - 1, cy - R - 1, 3, half + R + 1);
        if (a.n) g.fillRect(cx + o - 1, cy - half, 3, half + R + 1);
      }
    }
  }

  private rebuildCarts(): void {
    for (const c of this.carts) c.img.destroy();
    this.carts = [];
    const s = this.svc.state;
    if (!s) return;
    for (const d of s.drills) {
      const route = this.svc.routeOf(d);
      if (!route?.length) continue;
      const pts = route.map(t => ({ x: this.cx(t.x), y: this.cy(t.y) }));
      const seg: number[] = [];
      let len = 0;
      for (let i = 1; i < pts.length; i++) { const l = Phaser.Math.Distance.Between(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y); seg.push(l); len += l; }
      const img = this.scene.add.image(pts[0].x, pts[0].y, d.kind === 'gem' ? 'cw_cart_gem' : 'cw_cart_ore').setOrigin(0.5, 0.75).setScale(3);
      this.carts.push({ drillId: d.id, img, pts, seg, len, pos: Math.random() * len, dir: 1, wait: 0, kind: d.kind });
    }
  }

  private syncBlock(): void {
    const b = this.svc.state?.block ?? null;
    this.rubble?.destroy(); this.rubbleMark?.destroy();
    this.rubble = null; this.rubbleMark = null;
    if (!b) return;
    const x = this.cx(b.x), y = this.cy(b.y) + 14;
    this.rubble = this.scene.add.image(x, y, 'cw_rubble').setOrigin(0.5, 1).setScale(3).setDepth(y);
    this.rubbleMark = this.scene.add.text(x, y - 62, '!', { fontSize: '26px', fontStyle: 'bold', color: '#ff5a44', stroke: '#2b1a10', strokeThickness: 6 })
      .setOrigin(0.5, 1).setDepth(5000);
    this.scene.tweens.add({ targets: this.rubbleMark, y: y - 70, duration: 450, yoyo: true, repeat: -1 });
  }

  private refreshHopper(): void {
    const s = this.svc.state;
    if (!s) return;
    const n = this.svc.storeTotal(), cap = this.svc.storeCap();
    this.label.setText(`${n}/${cap}`).setColor(n >= cap ? '#ff8a70' : '#fff0c8');
    this.pile.setVisible(false);
    this.hopper.setFrame(CHEST_COL + (n >= cap ? 30 : n > 0 ? 10 : 0));
    this.geode.setVisible(s.geodes > 0);
  }

  private drawGrid(): void {
    const g = this.gridGfx, TS = this.h.TS, s = this.svc.state;
    g.clear();
    if (!s || !this.svc.buildMode$.value) return;
    // Rejilla solo sobre el suelo pisable.
    g.lineStyle(1, 0xfff0c8, 0.13);
    for (let y = 0; y < this.h.mapH; y++) for (let x = 0; x < this.h.mapW; x++) {
      if (!this.h.isBlocked(x, y)) g.strokeRect(x * TS, y * TS, TS, TS);
    }
    // Vetas libres (donde cabe un taladro).
    for (const t of this.h.veinTiles()) {
      if ((this.h.isBlocked(t.x, t.y) && !this.h.rockAt(t.x, t.y)) || s.drills.some(d => d.x === t.x && d.y === t.y) || s.rails.includes(`${t.x},${t.y}`)) continue;
      g.fillStyle(0xffd79a, 0.2).fillRect(t.x * TS + 2, t.y * TS + 2, TS - 4, TS - 4);
    }
    // Casillas junto a la tolva: ahí tiene que llegar la vía.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = s.hopper.x + dx, y = s.hopper.y + dy;
      if (this.h.isBlocked(x, y)) continue;
      g.lineStyle(2, 0x8dff7a, 0.8).strokeRect(x * TS + 3, y * TS + 3, TS - 6, TS - 6);
    }
  }

  private float(x: number, y: number, msg: string, color: string): void {
    spawnFloatingText(this.scene, x, y, msg, { fontSize: 18, color, strokeThickness: 5, rise: 40, duration: 1100 });
  }

  // ── Toques ───────────────────────────────────────────────────────────────────

  /** Acción del toque en (wx, wy) del mundo, o null si no cae en nada de la cueva. En modo
   *  construir, CUALQUIER toque en el mapa coloca la pieza elegida en esa casilla. */
  tapTarget(wx: number, wy: number): (() => void) | null {
    const TS = this.h.TS;
    if (this.svc.buildMode$.value) {
      const tx = Math.floor(wx / TS), ty = Math.floor(wy / TS);
      return () => this.applyTool(tx, ty, true);
    }
    if (this.rubble?.getBounds().contains(wx, wy)) return () => this.clearRubble();
    if (this.hopper.getBounds().contains(wx, wy) || this.label.getBounds().contains(wx, wy)) return () => this.open({ type: 'hopper' });
    for (const g of this.golems.values()) {
      const b = g.sprite.getBounds();
      // El fotograma es mucho mayor que el gólem: solo cuenta el centro.
      if (Math.abs(wx - b.centerX) < 40 && Math.abs(wy - (g.sprite.y - 30)) < 50) return () => this.open({ type: 'post', id: g.post.id });
    }
    for (const a of this.drills.values()) if (a.base.getBounds().contains(wx, wy)) return () => this.open({ type: 'drill', id: a.d.id });
    for (const a of this.posts.values()) if (a.img.getBounds().contains(wx, wy)) return () => this.open({ type: 'post', id: a.p.id });
    return null;
  }

  /** Taladro, puesto de gólem o tolva más cercano al jugador y a mano (para el botón de acción),
   *  o null. Construyendo no cuenta: ahí el botón no abre nada. */
  nearest(pos: { x: number; y: number }): NonNullable<Parameters<CaveWorksService['select']>[0]> | null {
    const s = this.svc.state;
    if (!s || this.svc.buildMode$.value) return null;
    const range = this.h.TS * 2.4;   // como los recogibles del mapa
    let best: NonNullable<Parameters<CaveWorksService['select']>[0]> | null = null, bestD = range * range;
    const test = (tx: number, ty: number, sel: NonNullable<Parameters<CaveWorksService['select']>[0]>) => {
      const dx = pos.x - this.cx(tx), dy = pos.y - this.cy(ty) - this.h.TS / 2, d = dx * dx + dy * dy;
      if (d <= bestD) { bestD = d; best = sel; }
    };
    for (const d of s.drills) test(d.x, d.y, { type: 'drill', id: d.id });
    for (const p of s.posts) test(p.x, p.y, { type: 'post', id: p.id });
    test(s.hopper.x, s.hopper.y, { type: 'hopper' });
    return best;
  }

  /** Botón de acción junto a algo de la cueva: abre su ventana (mejorar el taladro, etc.). */
  openNearest(pos: { x: number; y: number }): void {
    const sel = this.nearest(pos);
    if (sel) this.open(sel);
  }

  private open(sel: Parameters<CaveWorksService['select']>[0]): void {
    this.h.sfx('ui_click');
    this.svc.select(sel);
    this.h.openWindow();
  }

  private clearRubble(): void {
    const b = this.svc.state?.block;
    if (!b) return;
    const p = this.h.playerPos(), x = this.cx(b.x), y = this.cy(b.y);
    if (Phaser.Math.Distance.Between(p.x, p.y, x, y) > this.h.TS * 3.5) { this.float(x, y - 30, this.h.t('CAVE.FLOAT_TOO_FAR'), '#fff0c8'); return; }
    this.h.sfx('mine');
    for (let i = 0; i < 8; i++) {
      const d = this.scene.add.image(x, y, 'cw_dust').setScale(3).setDepth(5000);
      this.scene.tweens.add({ targets: d, x: x + Phaser.Math.Between(-50, 50), y: y - Phaser.Math.Between(10, 60), alpha: 0, duration: 500, onComplete: () => d.destroy() });
    }
    this.float(x, y - 30, this.h.t('CAVE.FLOAT_CLEARED'), '#a6ff8f');
    this.svc.clearBlock();
  }

  /** Lo que hay en la casilla. Para el TALADRO, una roca de mena cuenta como veta libre: se
   *  monta encima (es donde uno toca de forma natural) y la roca desaparece. */
  private ctxAt(tx: number, ty: number, tool = this.svc.tool$.value): CaveTileCtx {
    const rock = tool === 'drill' ? this.h.rockAt(tx, ty) : null;
    if (rock) return { walkable: true, vein: rock };
    return { walkable: !this.h.isBlocked(tx, ty), vein: this.h.veinAt(tx, ty) };
  }

  private applyTool(tx: number, ty: number, loud: boolean): void {
    const tool = this.svc.tool$.value, ctx = this.ctxAt(tx, ty, tool);
    let err = this.svc.placeError(tool, tx, ty, ctx);
    if (!err) {
      // La roca se quita ANTES de colocar: al irse libera su huella, y el taladro bloquea la suya después.
      if (tool === 'drill' && this.h.rockAt(tx, ty)) this.h.takeRock(tx, ty);
      err = this.svc.place(tool, tx, ty, ctx);
    }
    if (!err) { this.h.sfx(tool === 'remove' ? 'pick_miss' : 'pick'); return; }
    if (!loud) return;
    // Si lo que falta es material, dice cuál y cuánto.
    const s = this.svc.state;
    const msg = err === 'CAVE.ERR_COST' && s
      ? this.h.t('CAVE.ERR_COST_LIST', { list: this.svc.toolCost(tool, s).filter(c => this.svc.have(c.name) < c.qty).map(c => `${c.qty - this.svc.have(c.name)} ${c.name}`).join(', ') })
      : this.h.t(err);
    this.float(this.cx(tx), this.cy(ty), msg, '#ff8a70');
  }

  // ── Por fotograma ────────────────────────────────────────────────────────────

  update(delta: number, playerPos: { x: number; y: number }): void {
    const s = this.svc.state;
    if (!s || this.dead) return;
    const TS = this.h.TS, now = this.scene.time.now, full = this.svc.storeFull();

    this.labelTimer -= delta;
    if (this.labelTimer <= 0) { this.labelTimer = 500; this.refreshHopper(); }

    // Tender vía andando: con el raíl elegido, cada casilla que pisas recibe su tramo.
    // La casilla es la del punto de los pies, la misma que usa la colisión del jugador (así nunca
    // cae en un muro). La casilla en la que estás al elegir el raíl no cuenta: hay que moverse.
    if (this.svc.buildMode$.value && this.svc.tool$.value === 'rail') {
      const tx = Math.floor(playerPos.x / TS), ty = Math.floor(playerPos.y / TS), k = `${tx},${ty}`;
      if (!this.layArmed) { this.layArmed = true; this.lastLay = k; }
      else if (k !== this.lastLay) {
        // Paso en diagonal: se rellena la esquina para que la vía no quede cortada.
        const [px, py] = this.lastLay.split(',').map(Number);
        if (Math.abs(px - tx) === 1 && Math.abs(py - ty) === 1) {
          const corner = [[px, ty], [tx, py]].find(([cx, cy]) => !this.svc.placeError('rail', cx, cy, this.ctxAt(cx, cy)));
          if (corner) this.applyTool(corner[0], corner[1], false);
        }
        this.lastLay = k;
        const err = this.svc.placeError('rail', tx, ty, this.ctxAt(tx, ty));
        if (!err) this.applyTool(tx, ty, false);
        else if (err === 'CAVE.ERR_COST' && now - this.costWarned > 3000) { this.costWarned = now; this.float(playerPos.x, playerPos.y - 90, this.h.t(err), '#ff8a70'); }
      }
    }

    else this.layArmed = false;

    // Taladros: la broca baja y sube si su vía llega a la tolva.
    for (const a of this.drills.values()) {
      const on = !!this.svc.routeOf(a.d) && !full;
      a.led.setFillStyle(on ? 0x7cfc6a : 0xffb347).setAlpha(on ? (Math.floor(now / 500) % 2 ? 1 : 0.45) : 1);
      a.bit.y = a.base.y - 66 + (on ? Math.round(Math.sin(now / 45) * 2) * 3 : 0);
      if (!on) continue;
      a.puff -= delta;
      if (a.puff <= 0) {
        a.puff = 800 + Math.random() * 500;
        const d = this.scene.add.image(a.base.x + Phaser.Math.Between(-8, 8), a.base.y - 6, 'cw_dust').setScale(3).setDepth(a.base.depth + 2).setAlpha(0.85);
        this.scene.tweens.add({ targets: d, x: d.x + Phaser.Math.Between(-20, 20), y: d.y - 30, alpha: 0, scale: 5, duration: 800, onComplete: () => d.destroy() });
      }
    }

    // Vagonetas: del taladro (pos 0) a la tolva (pos len) y vuelta.
    for (const c of this.carts) {
      if (c.wait > 0) { c.wait -= delta; }
      else if (!(full && c.dir === 1 && c.pos <= 0)) {
        c.pos += c.dir * CART_SPEED * delta / 1000;
        if (c.pos >= c.len) {
          c.pos = c.len; c.dir = -1; c.wait = 700;
          c.img.setTexture('cw_cart_empty');
          const d = this.svc.drill(c.drillId);
          if (d && !full) {
            const n = Math.max(1, Math.round(this.svc.drillRate(d) * (2 * c.len / CART_SPEED + 1.4) / 60));
            this.float(this.hopper.x + Phaser.Math.Between(-14, 14), this.hopper.y - 100, `+${n}`, c.kind === 'gem' ? '#9df0d8' : '#ffd79a');
          }
        } else if (c.pos <= 0) {
          c.pos = 0; c.dir = 1; c.wait = 700;
          c.img.setTexture(c.kind === 'gem' ? 'cw_cart_gem' : 'cw_cart_ore');
        }
      }
      let rest = c.pos, i = 0;
      while (i < c.seg.length - 1 && rest > c.seg[i]) { rest -= c.seg[i]; i++; }
      const a = c.pts[i], b = c.pts[Math.min(i + 1, c.pts.length - 1)], f = c.seg[i] ? Math.min(1, rest / c.seg[i]) : 0;
      const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
      c.img.setPosition(x, y + 10).setDepth(y + 8);
    }

    for (const g of this.golems.values()) this.updateGolem(g, delta);
  }

  private updateGolem(g: GolemActor, delta: number): void {
    const golem = g.post.golem;
    if (!golem) return;
    const TS = this.h.TS, sp = g.sprite, v = g.variant;
    const homeX = g.hx, homeY = g.hy;
    const working = this.svc.golemStatus(golem).working;
    g.tripMs += delta;

    if (g.state === 'walk') {
      const dx = g.tx - sp.x, dy = g.ty - sp.y, dist = Math.hypot(dx, dy), step = GOLEM_SPEED * delta / 1000;
      if (dist <= step) {
        sp.setPosition(g.tx, g.ty);
        if (g.then === 'mine') { g.state = 'mine'; g.timer = 4000 + Math.random() * 3000; sp.play(`cw_g${v}_atk_down`, true); }
        else if (g.then === 'drop') {
          if (g.carrying) {
            const n = Math.max(1, Math.round(this.svc.golemRate(golem) * g.tripMs / 60_000));
            if (!this.svc.storeFull()) this.float(sp.x, sp.y - 80, `+${n}`, '#ffd79a');
            g.carrying = false; g.tripMs = 0;
          }
          g.state = 'idle'; g.timer = 500;
          sp.anims.stop(); sp.setTexture(`cw_g${v}_walk`, 0);
        } else { g.state = 'rest'; g.timer = 0; sp.anims.stop(); sp.setTexture(`cw_g${v}_walk`, 0); }
      } else {
        sp.x += dx / dist * step; sp.y += dy / dist * step;
        const dir: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        sp.play(`cw_g${v}_walk_${dir}`, true);
      }
    } else if (g.state === 'mine') {
      g.timer -= delta;
      if (g.timer <= 0) { g.carrying = true; this.walkTo(g, homeX, homeY, working ? 'drop' : 'rest'); }
    } else if (g.state === 'idle') {
      g.timer -= delta;
      if (!working) { this.walkTo(g, homeX, homeY, 'rest'); }
      else if (g.timer <= 0) {
        const t = this.pickMineSpot(g, homeX, homeY);
        if (t) this.walkTo(g, t.x, t.y, 'mine');
        else { g.state = 'mine'; g.timer = 5000; sp.play(`cw_g${v}_atk_down`, true); }   // sin sitio: pica junto al puesto
      }
    } else {   // rest
      if (working) { g.state = 'idle'; g.timer = 300; sp.setAlpha(1); }
      else {
        sp.setAlpha(0.8);
        g.timer -= delta;
        if (g.timer <= 0) { g.timer = 2600; this.float(sp.x + 14, sp.y - 70, 'z', '#cfe3ff'); }
      }
    }
    if (g.state !== 'rest') sp.setAlpha(1);
    sp.setDepth(sp.y);
    g.chunk.setVisible(g.carrying).setPosition(sp.x, sp.y - 72 + Math.sin(this.scene.time.now / 120) * 2).setDepth(sp.y + 1);
  }

  private walkTo(g: GolemActor, x: number, y: number, then: GolemActor['then']): void {
    g.state = 'walk'; g.tx = x; g.ty = y; g.then = then;
  }

  /** Casilla pisable cerca del puesto (mejor si es de veta) a la que se llega en línea recta. */
  private pickMineSpot(g: GolemActor, homeX: number, homeY: number): { x: number; y: number } | null {
    const TS = this.h.TS;
    let best: { x: number; y: number } | null = null;
    for (let i = 0; i < 14; i++) {
      const tx = g.post.x + Phaser.Math.Between(-GOLEM_RADIUS, GOLEM_RADIUS), ty = g.post.y + Phaser.Math.Between(-GOLEM_RADIUS, GOLEM_RADIUS);
      if (this.h.isBlocked(tx, ty) || (tx === g.post.x && ty === g.post.y)) continue;
      const x = this.cx(tx), y = this.cy(ty) + 8;
      if (!this.clearLine(homeX, homeY, x, y)) continue;
      if (this.h.veinAt(tx, ty)) return { x, y };
      best = best ?? { x, y };
    }
    return best;
  }

  private clearLine(x0: number, y0: number, x1: number, y1: number): boolean {
    const TS = this.h.TS, n = Math.ceil(Phaser.Math.Distance.Between(x0, y0, x1, y1) / (TS / 3));
    for (let i = 1; i < n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      if (this.h.isBlocked(Math.floor(x / TS), Math.floor(y / TS))) return false;
    }
    return true;
  }
}
