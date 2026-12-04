// Ambiente vivo del mapa: ciclo día/noche (con luces), sombras de nubes, lluvia (y, invocados
// desde admin › Clima: tormenta con relámpagos, nieve y tormenta de arena),
// viento que mece árboles y cultivos, hojas que caen, pájaros que se espantan, mariposas de
// día y luciérnagas de noche, peces que saltan, ondas en el agua, polvo y huellas al andar,
// destellos en menas y cofres y chispas en las forjas encendidas.
//
// Todo es decorado: no colisiona ni toca el estado del juego. GameScene le pasa lo que
// necesita saber del mapa (AmbientHost) y llama a update() cada frame. Las texturas se
// pintan aquí mismo (pixel art pequeño + manchas suaves), sin assets nuevos.
//
// Capas (profundidad): el mundo se ordena por Y (< ~4800). Por encima van las sombras de
// nubes, la lluvia, el velo de color del día/noche (MULTIPLY) y las luces (ADD).
// Los textos flotantes (5000) y marcadores (6000) quedan encima: no se oscurecen de noche.

import { daylightAt, gameMinuteOfDay, lerpColor } from './world-clock';

const D_FLYING = 4840;   // hojas, mariposas, pájaros en vuelo
const D_CLOUD = 4850;
const D_NIGHT = 4870;
const D_LIGHT = 4880;    // luces, luciérnagas, destellos, chispas

const TEX = {
  glow: 'amb_glow', cloud: 'amb_cloud', puff: 'amb_puff', ring: 'amb_ring',
  drop: 'amb_drop', px: 'amb_px', leaf: 'amb_leaf', glint: 'amb_glint',
  bird: 'amb_bird', fly: 'amb_fly', fish: 'amb_fish', print: 'amb_print',
  wave: ['amb_wave0', 'amb_wave1', 'amb_wave2'], worm: 'amb_worm', hole: 'amb_hole',
};

/** Probabilidad de que una bandada espantada suelte una pluma. */
const FEATHER_CHANCE = 0.4;

export interface AmbientLight {
  x: number; y: number;
  /** Radio del halo en px de mundo. */
  r: number;
  color: number;
  /** Intensidad máxima (0..1). */
  strength: number;
  /** Fuego: luce también de día (más flojo), parpadea y suelta chispas desde `sparks`. */
  fire?: boolean;
  sparks?: { x: number; y: number };
}

export interface AmbientHost {
  readonly tile: number;
  readonly mapWpx: number;
  readonly mapHpx: number;
  /** Ajuste «Ciclo día/noche»: apagado = siempre de día. */
  dayNight(): boolean;
  /** Bioma seco: sin lluvia. */
  readonly desert: boolean;
  /** Casillas de agua rodeadas de agua (peces, ondas). */
  readonly waterInner: { x: number; y: number }[];
  isWater(tx: number, ty: number): boolean;
  isBlocked(tx: number, ty: number): boolean;
  /** Centros (px) de las copas de árbol pintadas en las capas del mapa (sueltan hojas). */
  readonly canopy: { x: number; y: number }[];
  /** Casillas con matas/flores de decorado («x,y»): crujen al pisarlas. */
  readonly grass: Set<string>;
  playerFeet(): { x: number; y: number };
  /** Sprites que se mecen con el viento (origen abajo) y cuánto (grados). */
  swayers(): { img: Phaser.GameObjects.Image; amp: number; leaves?: boolean }[];
  /** Sprites con destello (menas, gemas, cofres). */
  shinies(): Phaser.GameObjects.Image[];
  lights(): AmbientLight[];
  /** Deja una pluma recogible en el suelo (px de mundo). */
  dropFeather(x: number, y: number): void;
}

// ── Partículas (pool de imágenes, sin tweens) ───────────────────────────────

interface Part {
  img: Phaser.GameObjects.Image;
  x: number; y: number; vx: number; vy: number; ax: number; ay: number;
  age: number; life: number;
  a0: number; fi: number; fo: number;
  s0: number; s1: number; pulse: boolean;
  wob: number; wobF: number; wobPh: number;
  flip: number; vrot: number; align: boolean;
  /** Profundidad que sigue a la Y (pájaro posado, polvo): offset sobre y; NaN = fija. */
  depthOff: number;
  onEnd?: (p: Part) => void;
}

type PartOpts = Partial<Omit<Part, 'img'>> & { tint?: number; add?: boolean; frame?: string | number; depth?: number; rot?: number };

/** Climas que se pueden forzar desde admin › Clima (null = automático: solo lluvia a ratos). */
export type WeatherKind = 'clear' | 'rain' | 'storm' | 'snow' | 'sandstorm';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[]): T => arr[(Math.random() * arr.length) | 0];

function mulColor(a: number, b: number): number {
  const r = (((a >> 16) & 255) * ((b >> 16) & 255)) / 255;
  const g = (((a >> 8) & 255) * ((b >> 8) & 255)) / 255;
  const bl = ((a & 255) * (b & 255)) / 255;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

// ── Seres pequeños ───────────────────────────────────────────────────────────

interface Bird {
  img: Phaser.GameObjects.Image;
  x: number; y: number; vx: number; vy: number;
  state: 'land' | 'ground' | 'fly';
  t: number; next: number; hop: number; hopFrom: number;
  sx: number; sy: number; tx: number; ty: number;
}
interface Flock { birds: Bird[]; age: number; leaveAt: number; fled: boolean; }

interface Butterfly {
  img: Phaser.GameObjects.Image;
  x: number; y: number; hx: number; hy: number; tx: number; ty: number;
  t: number; life: number; ph: number;
}

/** Gusanito que asoma del suelo, se menea un rato y se vuelve a meter. */
interface Worm {
  img: Phaser.GameObjects.Image;
  hole: Phaser.GameObjects.Image;
  t: number;
  /** ms meneándose fuera antes de volver a entrar. */
  stay: number;
  /** ms desde que empezó a meterse (−1 = aún fuera o saliendo). */
  out: number;
  nextWiggle: number;
}

interface Firefly {
  img: Phaser.GameObjects.Image;
  x: number; y: number; ang: number; t: number; life: number; ph: number;
}

interface Glow { img: Phaser.GameObjects.Image; seen: boolean; ph: number; }

export class AmbientFx {
  private t = 0;
  private alive = true;
  private parts: Part[] = [];
  private freeImgs: Phaser.GameObjects.Image[] = [];

  private veil: Phaser.GameObjects.Image;
  private clouds: { img: Phaser.GameObjects.Image; vx: number; vy: number }[] = [];
  private glows = new Map<string, Glow>();
  private lantern: Phaser.GameObjects.Image;
  private lightList: AmbientLight[] = [];
  private swayList: { img: Phaser.GameObjects.Image; amp: number; leaves?: boolean }[] = [];
  private shinyList: Phaser.GameObjects.Image[] = [];

  private night = 0;
  private dayTint = 0xffffff;
  private wind = 0.6;
  private gust = 0;
  private gustT = 0;
  private rain = 0;
  private rainTarget = 0;
  private nextWeather = 0;
  /** Clima forzado desde admin (null = automático). */
  private forced: WeatherKind | null = null;
  // Intensidades 0..1 (suben/bajan despacio hacia su objetivo)
  private storm = 0; private stormTarget = 0;
  private snow = 0;  private snowTarget = 0;
  private sand = 0;  private sandTarget = 0;
  private boltIn = 2500;
  private flash: Phaser.GameObjects.Image;
  private hazes: { img: Phaser.GameObjects.Image; ox: number; oy: number; v: number }[] = [];

  private flocks: Flock[] = [];
  private flies: Butterfly[] = [];
  private fireflies: Firefly[] = [];
  private worms: Worm[] = [];

  private timers = { refresh: 0, bird: 4000, fly: 1500, firefly: 0, fish: 3000, ripple: 1500, wave: 0, wglint: 600, worm: 6000, leaf: 0, glint: 900, spark: 0, shore: 0 };
  private lastFeet: { x: number; y: number } | null = null;
  private stepAcc = 0;
  private stepSide = 1;

  constructor(private scene: Phaser.Scene, private host: AmbientHost) {
    ensureAmbientTextures(scene);
    this.veil = scene.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(D_NIGHT)
      .setBlendMode(Phaser.BlendModes.MULTIPLY).setVisible(false);
    this.lantern = scene.add.image(0, 0, TEX.glow).setDepth(D_LIGHT)
      .setBlendMode(Phaser.BlendModes.ADD).setTint(0xffd49a).setAlpha(0);

    // Sombras de nubes: 5 manchas grandes repartidas por el mapa que cruzan con el viento.
    const n = Math.max(3, Math.min(7, Math.round((host.mapWpx * host.mapHpx) / 2_500_000)));
    for (let i = 0; i < n; i++) {
      const img = scene.add.image(rnd(0, host.mapWpx), rnd(0, host.mapHpx), TEX.cloud)
        .setDepth(D_CLOUD).setScale(rnd(4.5, 7)).setTint(0x000000).setAlpha(0)
        .setFlipX(Math.random() < 0.5).setFlipY(Math.random() < 0.5);
      this.clouds.push({ img, vx: rnd(14, 22), vy: rnd(3, 7) });
    }

    // Fogonazo de los relámpagos (tormenta) y bruma de arena (tormenta de arena).
    this.flash = scene.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(D_LIGHT + 2)
      .setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setVisible(false);
    for (let i = 0; i < 5; i++) {
      const img = scene.add.image(0, 0, TEX.cloud).setDepth(D_CLOUD + 5).setScale(rnd(5, 8))
        .setTint(0xeccb8a).setAlpha(0).setVisible(false);
      this.hazes.push({ img, ox: Math.random(), oy: Math.random(), v: rnd(0.05, 0.09) });
    }

    // Tiempo inicial: a veces llueve al entrar.
    this.rainTarget = !host.desert && Math.random() < 0.15 ? rnd(0.5, 1) : 0;
    this.rain = this.rainTarget;
    this.nextWeather = rnd(60_000, 150_000);

    scene.events.once('shutdown', () => this.destroy());
  }

  /** Admin › Clima: fuerza un clima (se mantiene al cambiar de mapa); null = automático. */
  setWeather(k: WeatherKind | null): void {
    this.forced = k;
    if (k === null) { this.rainTarget = 0; this.nextWeather = rnd(70_000, 180_000); }
  }

  /** Ahora mismo (para depurar desde consola): fuerza la lluvia 0..1. */
  setRain(v: number): void { this.rainTarget = this.host.desert ? 0 : v; }

  update(delta: number): void {
    if (!this.alive) return;
    const dt = Math.min(delta, 100);
    this.t += dt;
    const cam = this.scene.cameras.main;
    const v = cam.worldView;

    this.updateClockAndWeather(dt);
    this.updateVeil(v);

    for (const k of Object.keys(this.timers) as (keyof typeof this.timers)[]) this.timers[k] -= dt;
    if (this.timers.refresh <= 0) {
      this.timers.refresh = 700;
      this.lightList = this.host.lights();
      this.swayList = this.host.swayers();
      this.shinyList = this.host.shinies();
    }

    this.updateClouds(dt, v);
    this.updateRain(dt, v);
    this.updateStorm(dt, v);
    this.updateSnow(dt, v);
    this.updateSand(dt, v);
    this.updateLights(v);
    this.updateSway(v);
    this.updateLeaves(v);
    this.updateBirds(dt, v);
    this.updateButterflies(dt, v);
    this.updateFireflies(dt, v);
    this.updateWorms(dt, v);
    this.updateWater(v);
    this.updateSteps();
    this.updateGlints(v);
    this.updateParts(dt);
  }

  // ── Reloj, viento y tiempo ────────────────────────────────────────────────

  private updateClockAndWeather(dt: number): void {
    const dl = this.host.dayNight() ? daylightAt(gameMinuteOfDay()) : { tint: 0xffffff, night: 0 };
    this.night = dl.night;
    this.dayTint = dl.tint;

    // Viento: oleaje lento + ráfagas sueltas (más con lluvia).
    this.gustT -= dt;
    if (this.gustT <= 0) { this.gustT = rnd(5000, 14000); this.gust = rnd(0.3, 0.8); }
    this.gust = Math.max(0, this.gust - dt * 0.00025);
    this.wind = 0.45 + 0.25 * Math.sin(this.t / 7000) + this.gust + this.rain * 0.4 + this.storm * 0.9 + this.sand * 1.3;

    const f = this.forced;
    if (f) {
      // Clima de admin: manda sobre el automático (y sobre «el desierto no llueve»).
      this.rainTarget  = f === 'rain' ? 0.8 : f === 'storm' ? 1 : 0;
      this.stormTarget = f === 'storm' ? 1 : 0;
      this.snowTarget  = f === 'snow' ? 1 : 0;
      this.sandTarget  = f === 'sandstorm' ? 1 : 0;
    } else {
      this.stormTarget = this.snowTarget = this.sandTarget = 0;
    }
    const ease = (cur: number, to: number, ms: number) => cur + Math.sign(to - cur) * Math.min(Math.abs(to - cur), dt / ms);
    this.storm = ease(this.storm, this.stormTarget, 4000);
    this.snow  = ease(this.snow,  this.snowTarget, 5000);
    this.sand  = ease(this.sand,  this.sandTarget, 4000);

    // Lluvia: cada 1-3 min se decide si empieza o para.
    this.nextWeather -= dt;
    if (!f && this.nextWeather <= 0) {
      this.nextWeather = rnd(70_000, 180_000);
      if (this.host.desert) this.rainTarget = 0;
      else if (this.rainTarget > 0) { if (Math.random() < 0.55) this.rainTarget = 0; }
      else if (Math.random() < 0.25) this.rainTarget = rnd(0.45, 1);
    }
    this.rain += Math.sign(this.rainTarget - this.rain) * Math.min(Math.abs(this.rainTarget - this.rain), dt / 6000);
  }

  private updateVeil(v: Phaser.Geom.Rectangle): void {
    let tint = this.dayTint;
    if (this.rain > 0) tint = mulColor(tint, lerpColor(0xffffff, 0xa9b2c4, this.rain));
    if (this.storm > 0) tint = mulColor(tint, lerpColor(0xffffff, 0x7d88a8, this.storm));
    if (this.snow > 0) tint = mulColor(tint, lerpColor(0xffffff, 0xdde5f4, this.snow));
    if (this.sand > 0) tint = mulColor(tint, lerpColor(0xffffff, 0xe6b67a, this.sand));
    const on = tint !== 0xffffff;
    this.veil.setVisible(on);
    if (!on) return;
    const pad = 64;
    this.veil.setPosition(v.x - pad, v.y - pad).setDisplaySize(v.width + pad * 2, v.height + pad * 2).setTint(tint);
  }

  // ── Nubes ────────────────────────────────────────────────────────

  private updateClouds(dt: number, v: Phaser.Geom.Rectangle): void {
    const a = (0.12 + this.rain * 0.08) * (1 - this.night * 0.75);
    const W = this.host.mapWpx, H = this.host.mapHpx;
    for (const c of this.clouds) {
      const img = c.img;
      img.x += c.vx * this.wind * dt / 1000;
      img.y += c.vy * this.wind * dt / 1000;
      const hw = img.displayWidth / 2, hh = img.displayHeight / 2;
      if (img.x - hw > W + 200) img.x = -hw - 200;
      if (img.y - hh > H + 200) img.y = -hh - 200;
      const vis = img.x + hw > v.x && img.x - hw < v.right && img.y + hh > v.y && img.y - hh < v.bottom;
      img.setVisible(vis).setAlpha(a);
    }
  }

  // ── Lluvia ────────────────────────────────────────────────────────────────

  private updateRain(dt: number, v: Phaser.Geom.Rectangle): void {
    if (this.rain < 0.02) return;
    // ~2 gotas por frame a 60 fps con lluvia fuerte en una vista de móvil.
    const perSec = 420 * this.rain * (1 + this.storm * 0.8) * (v.width * v.height) / (900 * 1600);
    let n = perSec * dt / 1000;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const gx = rnd(v.x - 100, v.right + 100), gy = rnd(v.y, v.bottom + 40);
      const fall = rnd(260, 420);
      const speed = 1500;
      const vx = -this.wind * 260;
      const life = fall / speed * 1000;
      this.emit(TEX.drop, gx - vx * life / 1000, gy - fall, {
        vx, vy: speed, life, a0: 0.5 + 0.25 * (1 - this.night), fi: 0.1, fo: 0.15, depth: D_LIGHT - 1, tint: 0xd6e6ff,
        rot: Math.atan2(-vx, speed), s0: 3.5, s1: 3.5,
        onEnd: p => {
          const tx = Math.floor(p.x / this.host.tile), ty = Math.floor(p.y / this.host.tile);
          const water = this.host.isWater(tx, ty);
          if (water || Math.random() < 0.5) this.ripple(p.x, p.y, water ? 0.9 : 0.5, 320);
        },
      });
    }
  }

  // ── Tormenta: relámpagos ─────────────────────────────────────────────────

  private updateStorm(dt: number, v: Phaser.Geom.Rectangle): void {
    if (this.storm < 0.6) { this.boltIn = Math.max(this.boltIn, 1500); return; }
    this.boltIn -= dt;
    if (this.boltIn > 0) return;
    this.boltIn = rnd(3500, 9000);
    // Rayo en zigzag de arriba abajo + fogonazo doble de toda la vista
    const g = this.scene.add.graphics().setDepth(D_LIGHT + 1).setBlendMode(Phaser.BlendModes.ADD);
    let x = rnd(v.x + v.width * 0.1, v.right - v.width * 0.1), y = v.y - 20;
    const endY = rnd(v.y + v.height * 0.45, v.bottom - 20);
    const pts: [number, number][] = [[x, y]];
    while (y < endY) { y += rnd(22, 46); x += rnd(-28, 28); pts.push([x, y]); }
    for (const [w, a] of [[9, 0.25], [4, 0.9]] as const) {
      g.lineStyle(w, 0xe8f0ff, a).beginPath().moveTo(pts[0][0], pts[0][1]);
      for (const [px, py] of pts.slice(1)) g.lineTo(px, py);
      g.strokePath();
    }
    this.scene.tweens.add({ targets: g, alpha: 0, duration: 380, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
    const pad = 64;
    this.flash.setPosition(v.x - pad, v.y - pad).setDisplaySize(v.width + pad * 2, v.height + pad * 2)
      .setVisible(true).setAlpha(0.55);
    this.scene.tweens.killTweensOf(this.flash);
    this.scene.tweens.chain({
      targets: this.flash,
      tweens: [
        { alpha: 0.08, duration: 90 },
        { alpha: 0.4, duration: 60 },
        { alpha: 0, duration: 420, ease: 'Quad.easeOut', onComplete: () => this.flash.setVisible(false) },
      ],
    });
  }

  // ── Nieve ─────────────────────────────────────────────────────────────────

  private updateSnow(dt: number, v: Phaser.Geom.Rectangle): void {
    if (this.snow < 0.02) return;
    const perSec = 110 * this.snow * (v.width * v.height) / (900 * 1600);
    let n = perSec * dt / 1000;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const life = rnd(3000, 5500), vy = rnd(45, 85), vx = -this.wind * 35;
      const gx = rnd(v.x - 80, v.right + 80), gy = rnd(v.y, v.bottom + 20);
      const s = rnd(3.5, 6);   // la cámara va alejada (~0,4 px de pantalla por px de mundo)
      this.emit(TEX.px, gx - vx * life / 1000, gy - vy * life / 1000, {
        vx, vy, life, a0: 0.95, fi: 0.15, fo: 0.25, depth: D_LIGHT - 1, tint: 0xffffff,
        s0: s, s1: s, wob: rnd(10, 22), wobF: rnd(1, 2.2),
      });
    }
  }

  // ── Tormenta de arena ─────────────────────────────────────────────────────

  private updateSand(dt: number, v: Phaser.Geom.Rectangle): void {
    // Bruma: manchas color arena que barren la vista de izquierda a derecha
    const a = this.sand * 0.95;
    for (const h of this.hazes) {
      const on = a > 0.01;
      h.img.setVisible(on);
      if (!on) continue;
      h.ox = (h.ox + h.v * (0.6 + this.wind * 0.4) * dt / 1000) % 1;
      const w = h.img.displayWidth;
      h.img.setPosition(v.x - w / 2 + h.ox * (v.width + w), v.y + h.oy * v.height).setAlpha(a);
    }
    if (this.sand < 0.02) return;
    // Granos: rayitas rápidas casi horizontales
    const perSec = 520 * this.sand * (v.width * v.height) / (900 * 1600);
    let n = perSec * dt / 1000;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const vx = rnd(520, 820), vy = rnd(-15, 45), life = rnd(450, 900);
      // La gota de la lluvia, tumbada: rayita clara que cruza la vista
      const sc = rnd(4, 6.5);
      this.emit(TEX.drop, rnd(v.x - 300, v.right - 100), rnd(v.y, v.bottom), {
        vx, vy, life, a0: rnd(0.75, 1), fi: 0.15, fo: 0.3, depth: D_LIGHT - 1,
        tint: pick([0xf3dca0, 0xffe9b8, 0xe8c27a]), s0: sc, s1: sc,
        rot: Math.atan2(-vx, vy),
      });
    }
  }

  // ── Luces ─────────────────────────────────────────────────────────────────

  private updateLights(v: Phaser.Geom.Rectangle): void {
    const night = this.night;
    for (const g of this.glows.values()) g.seen = false;
    for (const l of this.lightList) {
      const key = `${Math.round(l.x)},${Math.round(l.y)}`;
      let g = this.glows.get(key);
      if (!g) {
        g = { img: this.scene.add.image(l.x, l.y, TEX.glow).setDepth(D_LIGHT).setBlendMode(Phaser.BlendModes.ADD), seen: true, ph: rnd(0, 100) };
        this.glows.set(key, g);
      }
      g.seen = true;
      const level = l.fire ? Math.max(0.3, night) : night;
      const flick = l.fire ? 0.85 + 0.1 * Math.sin(this.t / 90 + g.ph) + 0.05 * Math.sin(this.t / 37 + g.ph * 3) : 1;
      const a = l.strength * level * flick;
      const on = a > 0.01 && l.x + l.r > v.x && l.x - l.r < v.right && l.y + l.r > v.y && l.y - l.r < v.bottom;
      g.img.setVisible(on);
      if (on) g.img.setPosition(l.x, l.y).setTint(l.color).setAlpha(a).setScale((l.r * 2 / 128) * (l.fire ? flick : 1));
      if (on && l.fire && l.sparks && this.timers.spark <= 0) this.spark(l.sparks.x, l.sparks.y);
    }
    if (this.timers.spark <= 0) this.timers.spark = 140;
    for (const [k, g] of this.glows) if (!g.seen) { g.img.destroy(); this.glows.delete(k); }

    // Farol del jugador: un halo cálido a su alrededor cuando oscurece.
    const feet = this.host.playerFeet();
    const la = Math.max(0, night - 0.15) * 0.3;
    this.lantern.setVisible(la > 0.01);
    if (la > 0.01) this.lantern.setPosition(feet.x, feet.y - 30).setScale(this.host.tile * 4.5 * 2 / 128).setAlpha(la);
  }

  private spark(x: number, y: number): void {
    this.emit(TEX.px, x + rnd(-10, 10), y, {
      vx: rnd(-25, 25) + this.wind * 20, vy: rnd(-130, -70), ay: 30, life: rnd(600, 1200),
      a0: 1, fi: 0.05, fo: 0.5, s0: 4, s1: 1.5, add: true, depth: D_LIGHT,
      tint: pick([0xffd166, 0xffa53a, 0xff7a2a]), wob: 6, wobF: 0.012,
    });
  }

  // ── Viento en árboles, cultivos y flores ─────────────────────────────────

  private updateSway(v: Phaser.Geom.Rectangle): void {
    const t = this.t;
    for (const s of this.swayList) {
      const img = s.img;
      if (!img.active) continue;
      if (img.x < v.x - 300 || img.x > v.right + 300 || img.y < v.y - 100 || img.y > v.bottom + 500) continue;
      const ph = img.x * 0.013 + img.y * 0.007;
      const sway = Math.sin(t * 0.0017 + ph) * 0.7 + Math.sin(t * 0.0041 + ph * 2) * 0.3;
      img.setAngle(s.amp * (this.wind * 0.35 + sway * (0.4 + this.wind * 0.6)));
    }
  }

  private updateLeaves(v: Phaser.Geom.Rectangle): void {
    if (this.timers.leaf > 0) return;
    this.timers.leaf = 320 / (0.5 + this.wind);
    // Fuentes visibles: árboles-sprite (copa) y copas pintadas en el mapa.
    const srcs: { x: number; y: number }[] = [];
    for (const s of this.swayList) {
      if (!s.leaves || !s.img.active) continue;
      const b = s.img;
      if (b.x > v.x - 100 && b.x < v.right + 100 && b.y > v.y && b.y - b.displayHeight < v.bottom) {
        srcs.push({ x: b.x + rnd(-0.35, 0.35) * b.displayWidth, y: b.y - b.displayHeight * rnd(0.45, 0.85) });
      }
    }
    for (let i = 0; i < 6 && this.host.canopy.length; i++) {
      const c = pick(this.host.canopy);
      if (c.x > v.x && c.x < v.right && c.y > v.y && c.y < v.bottom) srcs.push(c);
    }
    if (!srcs.length) return;
    const s = pick(srcs);
    const fall = rnd(90, 160);
    this.emit(TEX.leaf, s.x, s.y, {
      vx: this.wind * rnd(25, 45), vy: rnd(28, 45), life: fall / 35 * 1000 + 600,
      a0: 1, fi: 0.1, fo: 0.25, s0: 3, s1: 3, flip: rnd(0.004, 0.008), wob: rnd(10, 20), wobF: rnd(0.003, 0.005),
      tint: pick([0x6aa84f, 0x8bc34a, 0x5c9440, 0xd4a537, 0xc97a2e]), depth: D_FLYING, rot: rnd(-1, 1), vrot: rnd(-1.5, 1.5),
    });
  }

  // ── Pájaros ───────────────────────────────────────────────────────────────

  private updateBirds(dt: number, v: Phaser.Geom.Rectangle): void {
    const feet = this.host.playerFeet();
    const T = this.host.tile;
    if (this.timers.bird <= 0) {
      this.timers.bird = rnd(9000, 20000);
      if (this.flocks.length < 2 && this.night < 0.4 && this.rain < 0.3) this.spawnFlock(v, feet);
    }
    for (let fi = this.flocks.length - 1; fi >= 0; fi--) {
      const f = this.flocks[fi];
      f.age += dt;
      if (!f.fled) {
        const scare = f.age > f.leaveAt || this.night > 0.6 || this.rain > 0.5
          || f.birds.some(b => b.state === 'ground' && Math.hypot(b.x - feet.x, b.y - feet.y) < T * 3.3);
        if (scare) {
          f.fled = true;
          // Solo si la espanta el jugador (no al irse sola o al anochecer): a veces cae una pluma.
          const byPlayer = f.age <= f.leaveAt && this.night <= 0.6 && this.rain <= 0.5;
          if (byPlayer && Math.random() < FEATHER_CHANCE) this.dropFeather(pick(f.birds));
          for (const b of f.birds) {
            const away = Math.sign(b.x - feet.x) || 1;
            b.state = 'fly'; b.t = -rnd(0, 180);
            b.vx = away * rnd(170, 250); b.vy = rnd(-190, -130);
            b.img.setFlipX(away < 0);
          }
        }
      }
      let gone = 0;
      for (const b of f.birds) {
        b.t += dt;
        let lift = 0;   // salto del saltito (px hacia arriba)
        if (b.state === 'land') {
          const k = Math.max(0, Math.min(1, b.t / 1300));
          const e = 1 - (1 - k) * (1 - k);
          b.x = b.sx + (b.tx - b.sx) * e; b.y = b.sy + (b.ty - b.sy) * e;
          b.img.setFrame((this.t / 90 | 0) % 2 ? 'up' : 'down').setDepth(D_FLYING).setAlpha(Math.max(0, Math.min(1, b.t / 300)));
          if (k >= 1) { b.state = 'ground'; b.next = rnd(300, 1200); b.img.setFrame('sit'); }
        } else if (b.state === 'ground') {
          b.next -= dt;
          if (b.hop > 0) {
            b.hop -= dt;
            const k = 1 - Math.max(0, b.hop) / 220;
            b.x = b.hopFrom + (b.tx - b.hopFrom) * k;
            lift = Math.sin(k * Math.PI) * 7;
          }
          if (b.next <= 0) {
            const r = Math.random();
            if (r < 0.5) { b.img.setFrame('peck'); b.next = rnd(200, 400); }
            else if (r < 0.8) {
              b.img.setFrame('sit');
              const dir = Math.random() < 0.5 ? -1 : 1;
              b.img.setFlipX(dir < 0);
              b.hopFrom = b.x; b.tx = b.x + dir * rnd(8, 16); b.hop = 220; b.next = rnd(400, 900);
            } else { b.img.setFrame('sit'); b.img.setFlipX(!b.img.flipX); b.next = rnd(500, 1500); }
          }
          b.img.setDepth(b.y);
        } else {
          if (b.t < 0) continue;
          b.vy -= 40 * dt / 1000;
          b.x += b.vx * dt / 1000; b.y += b.vy * dt / 1000;
          b.img.setFrame((b.t / 80 | 0) % 2 ? 'up' : 'down').setDepth(D_FLYING);
          if (b.t > 1800) b.img.setAlpha(Math.max(0, 1 - (b.t - 1800) / 700));
          if (b.t > 2500) gone++;
        }
        b.img.setPosition(b.x, b.y - lift);
      }
      if (gone === f.birds.length) {
        for (const b of f.birds) b.img.destroy();
        this.flocks.splice(fi, 1);
      }
    }
  }

  /** La pluma sale como el botín de un enemigo: despedida desde el pájaro (GameScene usa
   *  el mismo spawnDrop que las bajas). */
  private dropFeather(b: Bird): void {
    this.host.dropFeather(b.x, b.y);
  }

  private spawnFlock(v: Phaser.Geom.Rectangle, feet: { x: number; y: number }): void {
    const T = this.host.tile;
    for (let tries = 0; tries < 12; tries++) {
      const cx = rnd(v.x + T, v.right - T), cy = rnd(v.y + T * 2, v.bottom - T);
      if (Math.hypot(cx - feet.x, cy - feet.y) < T * 6) continue;
      const tx = Math.floor(cx / T), ty = Math.floor(cy / T);
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1 && ok; dx++) {
        if (this.host.isBlocked(tx + dx, ty + dy) || this.host.isWater(tx + dx, ty + dy)) ok = false;
      }
      if (!ok) continue;
      const birds: Bird[] = [];
      const n = (rnd(3, 6) | 0);
      const fromLeft = Math.random() < 0.5;
      for (let i = 0; i < n; i++) {
        const bx = cx + rnd(-T * 1.1, T * 1.1), by = cy + rnd(-T * 0.7, T * 0.7);
        const sx = bx + (fromLeft ? -1 : 1) * rnd(320, 420), sy = by - rnd(320, 420);
        const img = this.scene.add.image(sx, sy, TEX.bird, 'up').setScale(4).setOrigin(0.5, 1).setAlpha(0).setFlipX(!fromLeft);
        birds.push({ img, x: sx, y: sy, vx: 0, vy: 0, state: 'land', t: -rnd(0, 400), next: 0, hop: 0, hopFrom: 0, sx, sy, tx: bx, ty: by });
      }
      this.flocks.push({ birds, age: 0, leaveAt: rnd(40_000, 80_000), fled: false });
      return;
    }
  }

  // ── Gusanitos que asoman del suelo ──────────────────────────────────────
  // Hoyito que se abre → el gusano sube por fotogramas → se menea a un lado y a otro →
  // vuelve a bajar y el hoyo se cierra. Si el jugador se acerca, se esconde de golpe.
  // Pocos: uno a la vez (dos con lluvia) cada 9-18 s. En el desierto no hay.

  private static readonly WORM_RISE = ['w1', 'w2', 'w3', 'w4'];
  private static readonly WORM_HOLE_MS = 260;
  private static readonly WORM_RISE_MS = 420;

  private updateWorms(dt: number, v: Phaser.Geom.Rectangle): void {
    const T = this.host.tile;
    const feet = this.host.playerFeet();
    const want = this.host.desert ? 0 : this.rain > 0.3 ? 2 : 1;
    if (this.timers.worm <= 0) {
      this.timers.worm = rnd(9000, 18000) / (1 + this.rain);
      if (this.worms.length < want) {
        const p = this.freeSpotInView(v, false);
        if (p) {
          const tx = Math.floor(p.x / T), ty = Math.floor(p.y / T);
          const far = Math.hypot(p.x - feet.x, p.y - feet.y) > T * 3.5;
          const clear = !this.host.isBlocked(tx, ty) && !this.host.isWater(tx + 1, ty) && !this.host.isWater(tx - 1, ty) && !this.host.isWater(tx, ty + 1);
          const inside = p.x > T && p.y > T && p.x < this.host.mapWpx - T && p.y < this.host.mapHpx - T;
          if (far && clear && inside) {
            const x = Math.round(p.x), y = Math.round(p.y);
            const hole = this.scene.add.image(x, y, TEX.hole).setScale(3).setDepth(3).setAlpha(0);
            const img = this.scene.add.image(x, y + 2, TEX.worm, 'w1').setOrigin(0.5, 1).setScale(3).setDepth(y + 2)
              .setVisible(false).setFlipX(Math.random() < 0.5)
              .setTint(pick([0xffffff, 0xffffff, 0xf3d6c8, 0xe6c2b0]));
            this.worms.push({ img, hole, t: 0, stay: rnd(2500, 6000), out: -1, nextWiggle: 0 });
          }
        }
      }
    }

    const H = AmbientFx.WORM_HOLE_MS, R = AmbientFx.WORM_RISE_MS, F = AmbientFx.WORM_RISE.length;
    for (let i = this.worms.length - 1; i >= 0; i--) {
      const w = this.worms[i];
      w.t += dt;
      const up = w.t - H;   // ms desde que empieza a asomar
      // ¡Susto! El jugador cerca → se mete ya.
      if (w.out < 0 && up > 0 && Math.hypot(w.img.x - feet.x, w.img.y - feet.y) < T * 1.8) w.out = R * 0.6;
      if (w.out < 0 && up > R + w.stay) w.out = 0;

      if (w.out >= 0) {
        w.out += dt * (w.out >= R * 0.6 && w.t - H < R + w.stay ? 2.2 : 1);   // si es por susto, baja rápido
        const k = 1 - w.out / R;   // 1 → fuera, 0 → dentro
        if (k > 0) { w.img.setVisible(true).setFrame(AmbientFx.WORM_RISE[Math.max(0, Math.ceil(k * F) - 1)]); }
        else {
          w.img.setVisible(false);
          const fade = 1 - (w.out - R) / H;
          w.hole.setAlpha(Math.max(0, fade) * 0.85);
          if (fade <= 0) { w.img.destroy(); w.hole.destroy(); this.worms.splice(i, 1); }
        }
        continue;
      }

      if (up <= 0) { w.hole.setAlpha((w.t / H) * 0.85); continue; }
      w.hole.setAlpha(0.85);
      w.img.setVisible(true);
      if (up < R) { w.img.setFrame(AmbientFx.WORM_RISE[Math.min(F - 1, Math.floor(up / R * F))]); continue; }

      // Fuera: se menea (recto / doblado, mirando a un lado u otro) y a veces se estira.
      w.nextWiggle -= dt;
      if (w.nextWiggle <= 0) {
        w.nextWiggle = rnd(160, 320);
        const r = Math.random();
        if (r < 0.45) w.img.setFrame('bend');
        else if (r < 0.75) w.img.setFrame('w4');
        else if (r < 0.9) { w.img.setFrame('bend').setFlipX(!w.img.flipX); }
        else w.img.setFrame('w3');   // se agacha un poquito
      }
    }
  }

  // ── Mariposas (día) y luciérnagas (noche) ────────────────────────────────

  private freeSpotInView(v: Phaser.Geom.Rectangle, preferGrass: boolean): { x: number; y: number } | null {
    const T = this.host.tile;
    for (let i = 0; i < 10; i++) {
      const x = rnd(v.x, v.right), y = rnd(v.y, v.bottom);
      const tx = Math.floor(x / T), ty = Math.floor(y / T);
      if (this.host.isWater(tx, ty)) continue;
      if (preferGrass && i < 7 && this.host.grass.size && !this.host.grass.has(`${tx},${ty}`)) continue;
      return { x, y };
    }
    return null;
  }

  private updateButterflies(dt: number, v: Phaser.Geom.Rectangle): void {
    const want = this.night < 0.3 && this.rain < 0.2 ? 5 : 0;
    if (this.timers.fly <= 0) {
      this.timers.fly = rnd(1500, 3500);
      if (this.flies.length < want) {
        const p = this.freeSpotInView(v, true);
        if (p) {
          const img = this.scene.add.image(p.x, p.y, TEX.fly, 'open').setScale(4).setDepth(D_FLYING).setAlpha(0)
            .setTint(pick([0xffffff, 0xffe066, 0x8ecbff, 0xffa64d, 0xf59bd6]));
          this.flies.push({ img, x: p.x, y: p.y, hx: p.x, hy: p.y, tx: p.x, ty: p.y, t: 0, life: rnd(25_000, 45_000), ph: rnd(0, 6) });
        }
      }
    }
    for (let i = this.flies.length - 1; i >= 0; i--) {
      const f = this.flies[i];
      f.t += dt;
      if (want === 0 && f.life - f.t > 1000) f.life = f.t + 1000;
      const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy);
      if (d < 6) { f.tx = f.hx + rnd(-110, 110); f.ty = f.hy + rnd(-80, 80); }
      else { f.x += dx / d * 42 * dt / 1000 + this.wind * 6 * dt / 1000; f.y += dy / d * 42 * dt / 1000; }
      const bob = Math.sin(f.t * 0.008 + f.ph) * 6;
      const a = Math.min(1, f.t / 800, (f.life - f.t) / 800);
      f.img.setPosition(f.x, f.y + bob).setFrame((f.t / 110 | 0) % 2 ? 'open' : 'shut').setFlipX(dx < 0).setAlpha(Math.max(0, a));
      if (f.t >= f.life) { f.img.destroy(); this.flies.splice(i, 1); }
    }
  }

  private updateFireflies(dt: number, v: Phaser.Geom.Rectangle): void {
    const want = this.night > 0.5 && this.rain < 0.4 ? 16 : 0;
    if (this.timers.firefly <= 0) {
      this.timers.firefly = rnd(250, 600);
      if (this.fireflies.length < want) {
        const p = this.freeSpotInView(v, true);
        if (p) {
          const img = this.scene.add.image(p.x, p.y, TEX.glow).setScale(0.32).setDepth(D_LIGHT)
            .setBlendMode(Phaser.BlendModes.ADD).setTint(0xd4ff6a).setAlpha(0);
          this.fireflies.push({ img, x: p.x, y: p.y, ang: rnd(0, 6.28), t: 0, life: rnd(15_000, 30_000), ph: rnd(0, 6) });
        }
      }
    }
    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const f = this.fireflies[i];
      f.t += dt;
      if (want === 0 && f.life - f.t > 1500) f.life = f.t + 1500;
      f.ang += rnd(-0.08, 0.08);
      f.x += Math.cos(f.ang) * 18 * dt / 1000;
      f.y += Math.sin(f.ang) * 12 * dt / 1000;
      const pulse = 0.5 + 0.5 * Math.sin(f.t * 0.003 + f.ph);
      const a = Math.min(1, f.t / 1500, (f.life - f.t) / 1500) * (0.15 + pulse * 0.85) * this.night;
      f.img.setPosition(f.x, f.y).setAlpha(Math.max(0, a)).setScale(0.22 + pulse * 0.14);
      if (f.t >= f.life) { f.img.destroy(); this.fireflies.splice(i, 1); }
    }
  }

  // ── Agua: peces, ondas y orillas ─────────────────────────────────────────

  private waterInView(v: Phaser.Geom.Rectangle): { x: number; y: number } | null {
    const T = this.host.tile, list = this.host.waterInner;
    if (!list.length) return null;
    for (let i = 0; i < 14; i++) {
      const w = pick(list);
      const x = w.x * T + T / 2, y = w.y * T + T / 2;
      if (x > v.x && x < v.right && y > v.y && y < v.bottom) return { x: x + rnd(-14, 14), y: y + rnd(-14, 14) };
    }
    return null;
  }

  private updateWater(v: Phaser.Geom.Rectangle): void {
    // Oleaje: rayitas claras que aparecen, derivan con el viento y se apagan. Siempre hay
    // unas cuantas a la vez, así el agua nunca queda plana (el pack no anima el agua abierta).
    if (this.timers.wave <= 0) {
      this.timers.wave = rnd(90, 160);
      const p = this.waterInView(v);
      if (p) {
        const life = rnd(2200, 3800);
        this.emit(pick(TEX.wave), Math.round(p.x), Math.round(p.y), {
          vx: (4 + this.wind * 10) * (Math.random() < 0.85 ? 1 : -1), life,
          a0: rnd(0.35, 0.6), fi: 0.3, fo: 0.4, s0: 3, s1: 3, depth: 1.9, tint: 0xdff2ff,
        });
      }
    }
    // Destellos del sol en el agua (de día; de noche, alguno suelto y más tenue).
    if (this.timers.wglint <= 0) {
      this.timers.wglint = rnd(220, 520) * (1 + this.night * 3);
      const p = this.waterInView(v);
      if (p) this.emit(TEX.glint, p.x, p.y, {
        life: rnd(380, 600), a0: 0.85 * (1 - this.night * 0.6), fi: 0, fo: 0, s0: 0, s1: rnd(1.2, 2),
        pulse: true, add: true, depth: 1.96, tint: this.night > 0.5 ? 0xcfe0ff : 0xffffff,
      });
    }
    if (this.timers.ripple <= 0) {
      this.timers.ripple = rnd(700, 1800);
      const p = this.waterInView(v);
      if (p) this.ripple(p.x, p.y, rnd(0.5, 0.8), 900);
    }
    if (this.timers.fish <= 0) {
      this.timers.fish = rnd(3500, 8000);
      const p = this.waterInView(v);
      if (p) this.fishJump(p.x, p.y);
    }
  }

  private ripple(x: number, y: number, size: number, life: number): void {
    this.emit(TEX.ring, x, y, { life, a0: 0.55, fi: 0.05, fo: 0.8, s0: size * 0.6, s1: size * 2.4, depth: 1.95, tint: 0xe8f6ff });
  }

  private fishJump(x: number, y: number): void {
    const dir = Math.random() < 0.5 ? -1 : 1;
    const life = rnd(650, 850);
    const vy0 = -rnd(150, 200);
    const ay = -2 * vy0 / (life / 1000);   // vuelve a la misma altura al final
    this.ripple(x, y, 0.8, 800);
    this.drops(x, y, 4);
    this.emit(TEX.fish, x, y, {
      vx: dir * rnd(45, 70), vy: vy0, ay, life, a0: 1, fi: 0.05, fo: 0.05, s0: 3, s1: 3,
      align: true, depth: D_FLYING, tint: pick([0xffffff, 0xffe2b8, 0xcfe0ff]),
      onEnd: p => { this.ripple(p.x, p.y, 1, 900); this.drops(p.x, p.y, 5); },
    });
  }

  private drops(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      this.emit(TEX.px, x, y, {
        vx: rnd(-60, 60), vy: rnd(-140, -70), ay: 420, life: rnd(350, 550),
        a0: 0.9, fi: 0, fo: 0.4, s0: 3, s1: 2, depth: D_FLYING, tint: 0xdff3ff,
      });
    }
  }

  // ── Pasos: polvo, huellas, hierba y orillas ──────────────────────────────

  private updateSteps(): void {
    const feet = this.host.playerFeet();
    const last = this.lastFeet;
    this.lastFeet = { x: feet.x, y: feet.y };
    if (!last) return;
    const dx = feet.x - last.x, dy = feet.y - last.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.5 || d > 60) return;   // quieto o teletransporte
    this.stepAcc += d;
    if (this.stepAcc < 30) return;
    this.stepAcc = 0;
    this.stepSide = -this.stepSide;
    const T = this.host.tile;
    const nx = -dy / d, ny = dx / d;   // perpendicular a la marcha
    const fx = feet.x + nx * 7 * this.stepSide, fy = feet.y + ny * 7 * this.stepSide;
    const tx = Math.floor(feet.x / T), ty = Math.floor(feet.y / T);

    // Huella (se borra sola).
    this.emit(TEX.print, fx, fy + 4, {
      life: 4500, a0: this.host.desert ? 0.3 : 0.2, fi: 0, fo: 0.6, s0: 3, s1: 3, depth: Math.max(10, feet.y - 40),
      tint: this.host.desert ? 0x8a6a3a : 0x2f3a1e, rot: Math.atan2(dy, dx) + Math.PI / 2,
    });
    // Polvillo.
    if (Math.random() < 0.6) {
      for (let i = 0; i < 2; i++) {
        this.emit(TEX.puff, fx + rnd(-4, 4), fy + 2, {
          vx: -dx / d * rnd(8, 20) + rnd(-8, 8), vy: rnd(-18, -6), life: rnd(450, 650),
          a0: 0.4, fi: 0.1, fo: 0.7, s0: 0.12, s1: 0.32, depth: feet.y + 1,
          tint: this.host.desert ? 0xe6cb92 : 0xcdbb94,
        });
      }
    }
    // Matas: saltan briznas.
    if (this.host.grass.has(`${tx},${ty}`)) {
      for (let i = 0; i < 3; i++) {
        this.emit(TEX.leaf, fx, fy - 4, {
          vx: rnd(-50, 50), vy: rnd(-90, -50), ay: 260, life: rnd(400, 600), a0: 1, fi: 0, fo: 0.4,
          s0: 2.5, s1: 2, depth: feet.y + 2, tint: pick([0x7cc25a, 0x5fa847, 0x9bd46a]), vrot: rnd(-8, 8),
        });
      }
    }
    // Orilla: ondas en el agua de al lado.
    if (this.timers.shore <= 0) {
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (this.host.isWater(tx + ox, ty + oy)) {
          this.timers.shore = 350;
          this.ripple((tx + ox) * T + T / 2 - ox * T * 0.3, (ty + oy) * T + T / 2 - oy * T * 0.3, 0.7, 800);
          break;
        }
      }
    }
  }

  // ── Destellos en menas, gemas y cofres ───────────────────────────────────

  private updateGlints(v: Phaser.Geom.Rectangle): void {
    if (this.timers.glint > 0) return;
    this.timers.glint = rnd(500, 1100);
    const vis = this.shinyList.filter(s => s.active && s.visible && s.x > v.x && s.x < v.right && s.y > v.y && s.y - s.displayHeight < v.bottom);
    if (!vis.length) return;
    const s = pick(vis);
    const b = s.getBounds();
    this.emit(TEX.glint, rnd(b.x + b.width * 0.2, b.right - b.width * 0.2), rnd(b.y + b.height * 0.1, b.y + b.height * 0.6), {
      life: rnd(450, 650), a0: 1, fi: 0, fo: 0, s0: 0, s1: rnd(2.5, 3.5), pulse: true, vrot: 2, add: true, depth: D_LIGHT,
      tint: 0xfff6d8,
    });
  }

  // ── Motor de partículas ──────────────────────────────────────────────────

  private emit(tex: string, x: number, y: number, o: PartOpts): void {
    if (this.parts.length > 450) return;
    const img = this.freeImgs.pop() ?? this.scene.add.image(0, 0, tex);
    img.setTexture(tex, o.frame).setVisible(true).setActive(true)
      .setBlendMode(o.add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL)
      .setRotation(o.rot ?? 0).setFlipX(false).setDepth(o.depth ?? D_FLYING);
    if (o.tint !== undefined) img.setTint(o.tint); else img.clearTint();
    const p: Part = {
      img, x, y, vx: o.vx ?? 0, vy: o.vy ?? 0, ax: o.ax ?? 0, ay: o.ay ?? 0,
      age: 0, life: o.life ?? 1000, a0: o.a0 ?? 1, fi: o.fi ?? 0.1, fo: o.fo ?? 0.3,
      s0: o.s0 ?? 1, s1: o.s1 ?? o.s0 ?? 1, pulse: !!o.pulse,
      wob: o.wob ?? 0, wobF: o.wobF ?? 0, wobPh: Math.random() * 6.28,
      flip: o.flip ?? 0, vrot: o.vrot ?? 0, align: !!o.align, depthOff: NaN, onEnd: o.onEnd,
    };
    this.parts.push(p);
    this.drawPart(p);
  }

  private drawPart(p: Part): void {
    const k = p.age / p.life;
    let a = p.a0;
    if (p.fi > 0) a *= Math.min(1, k / p.fi);
    if (p.fo > 0) a *= Math.min(1, (1 - k) / p.fo);
    const s = p.pulse ? p.s1 * Math.sin(Math.min(1, k) * Math.PI) : p.s0 + (p.s1 - p.s0) * k;
    const wx = p.wob ? Math.sin(p.age * p.wobF + p.wobPh) * p.wob : 0;
    p.img.setPosition(p.x + wx, p.y).setAlpha(Math.max(0, a));
    p.img.setScale(p.flip ? s * Math.cos(p.age * p.flip) : s, s);
  }

  private updateParts(dt: number): void {
    const sec = dt / 1000;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.onEnd?.(p);
        p.img.setVisible(false).setActive(false);
        this.freeImgs.push(p.img);
        this.parts[i] = this.parts[this.parts.length - 1];
        this.parts.pop();
        continue;
      }
      p.vx += p.ax * sec; p.vy += p.ay * sec;
      p.x += p.vx * sec; p.y += p.vy * sec;
      if (p.vrot) p.img.rotation += p.vrot * sec;
      if (p.align) p.img.setRotation(Math.atan2(p.vy, p.vx)).setFlipY(p.vx < 0);
      this.drawPart(p);
    }
  }

  destroy(): void {
    if (!this.alive) return;
    this.alive = false;
    // El shutdown de la escena destruye los objetos; aquí solo soltamos referencias.
    this.parts = []; this.freeImgs = [];
    this.flocks = []; this.flies = []; this.fireflies = []; this.worms = [];
    this.glows.clear(); this.clouds = []; this.hazes = [];
    this.swayList = []; this.shinyList = []; this.lightList = [];
  }
}

// ── Texturas pintadas a mano ────────────────────────────────────────────────

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, smooth = false): Phaser.Textures.CanvasTexture | null {
  if (scene.textures.exists(key)) return null;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return null;
  draw(tex.getContext());
  tex.refresh();
  if (smooth) tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return tex;
}

/** Pinta un dibujo de píxeles («.» = vacío) con su paleta en (ox, oy). */
function pixels(ctx: CanvasRenderingContext2D, rows: string[], pal: Record<string, string>, ox = 0, oy = 0): void {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = pal[row[x]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  });
}

function softBlobs(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, rgb: string, seed: number): void {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const cx = w * (0.2 + r() * 0.6), cy = h * (0.25 + r() * 0.5);
    const rad = Math.min(w, h) * (0.22 + r() * 0.25);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, `rgba(${rgb},0.55)`);
    g.addColorStop(0.6, `rgba(${rgb},0.3)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

export function ensureAmbientTextures(scene: Phaser.Scene): void {
  canvasTex(scene, TEX.glow, 128, 128, ctx => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }, true);
  canvasTex(scene, TEX.cloud, 256, 160, ctx => softBlobs(ctx, 256, 160, 7, '255,255,255', 7), true);
  canvasTex(scene, TEX.puff, 64, 64, ctx => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }, true);
  canvasTex(scene, TEX.ring, 40, 20, ctx => {
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(20, 10, 18, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }, true);
  canvasTex(scene, TEX.drop, 1, 9, ctx => {
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, 0, 1, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(0, 3, 1, 6);
  });
  canvasTex(scene, TEX.px, 2, 2, ctx => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 2, 2); });
  canvasTex(scene, TEX.leaf, 3, 2, ctx => pixels(ctx, ['ww.', '.ww'], { w: '#fff' }));
  canvasTex(scene, TEX.print, 3, 4, ctx => pixels(ctx, ['.w.', 'www', 'www', '.w.'], { w: '#fff' }));
  canvasTex(scene, TEX.glint, 9, 9, ctx => pixels(ctx, [
    '....w....',
    '....w....',
    '....w....',
    '...www...',
    'wwwwWwwww',
    '...www...',
    '....w....',
    '....w....',
    '....w....',
  ], { w: 'rgba(255,255,255,0.75)', W: '#fff' }));
  // Olas (pixel art, se pintan a escala 3 como el mapa): l = media luz, w = cresta.
  const wavePal = { w: 'rgba(255,255,255,0.95)', l: 'rgba(255,255,255,0.45)' };
  canvasTex(scene, TEX.wave[0], 12, 2, ctx => pixels(ctx, ['..lwwwwl....', 'lwl....lwwwl'], wavePal));
  canvasTex(scene, TEX.wave[1], 8, 2, ctx => pixels(ctx, ['.lwwwl..', 'lwl..lwl'], wavePal));
  canvasTex(scene, TEX.wave[2], 14, 3, ctx => pixels(ctx, ['....lwwl......', 'lwwl....lwwwl.', '..........lwl'], wavePal));
  // Gusano (6×8, de abajo arriba): w1..w4 = asomando por alturas, bend = doblado a un lado.
  // Cabeza clara con ojito, anillos alternos rosa/rosa oscuro.
  const wormPal = { h: '#f2aaa0', k: '#2a1a1a', p: '#d9848a', d: '#b45f69' };
  const wormBody = ['..hk..', '..pp..', '..dd..', '..pp..', '..dd..', '..pp..', '..dd..', '..pp..'];
  const wormFrames: Record<string, string[]> = {
    w1: [...Array(6).fill('......'), '..hk..', '..pp..'],
    w2: [...Array(4).fill('......'), '..hk..', '..pp..', '..dd..', '..pp..'],
    w3: ['......', '......', '..hk..', '..pp..', '..dd..', '..pp..', '..dd..', '..pp..'],
    w4: wormBody,
    bend: ['hk....', '.pp...', '..dd..', '..pp..', '..dd..', '..pp..', '..dd..', '..pp..'],
  };
  const worm = canvasTex(scene, TEX.worm, 6 * Object.keys(wormFrames).length, 8, ctx =>
    Object.values(wormFrames).forEach((rows, i) => pixels(ctx, rows, wormPal, i * 6, 0)));
  if (worm) Object.keys(wormFrames).forEach((k, i) => worm.add(k, 0, i * 6, 0, 6, 8));
  canvasTex(scene, TEX.hole, 8, 3, ctx => pixels(ctx, ['.dddddd.', 'dDDDDDDd', '.dddddd.'], { d: 'rgba(70,45,28,0.75)', D: '#2b1c12' }));
  canvasTex(scene, TEX.fish, 9, 3, ctx => pixels(ctx, [
    '.ssssd.t.',
    'sksssddtt',
    '.ssssd.t.',
  ], { s: '#c9d6e3', d: '#8da3b8', k: '#22303d', t: '#7f97ad' }));

  // Pájaro (8×6): posado, picoteando, alas arriba, alas abajo. Mira a la derecha.
  const bird = canvasTex(scene, TEX.bird, 32, 6, ctx => {
    const pal = { b: '#7a5236', k: '#3b2a1f', w: '#d9b98f', o: '#e8a040' };
    pixels(ctx, ['........', '.....bb.', '....bkbo', '.bbbbbb.', '..bwww..', '...k.k..'], pal, 0, 0);
    pixels(ctx, ['........', '........', '.bbbb...', '..bbwbb.', '..bwwwbo', '...k.k..'], pal, 8, 0);
    pixels(ctx, ['.k....k.', '..b..b..', '...bb.b.', '..bbbbko', '...ww...', '........'], pal, 16, 0);
    pixels(ctx, ['........', '......b.', '..bbbbko', '.bbwwbb.', 'k.....k.', '........'], pal, 24, 0);
  });
  if (bird) ['sit', 'peck', 'up', 'down'].forEach((f, i) => bird.add(f, 0, i * 8, 0, 8, 6));
  // Mariposa (5×4): alas abiertas / cerradas. Alas blancas (se tiñen), cuerpo oscuro.
  const fly = canvasTex(scene, TEX.fly, 10, 4, ctx => {
    const pal = { w: '#fff', d: '#3a2c20' };
    pixels(ctx, ['ww.ww', 'wwdww', '.wdw.', 'w...w'], pal, 0, 0);
    pixels(ctx, ['.....', '.wdw.', '.wdw.', '..d..'], pal, 5, 0);
  });
  if (fly) { fly.add('open', 0, 0, 0, 5, 4); fly.add('shut', 0, 5, 0, 5, 4); }
}
