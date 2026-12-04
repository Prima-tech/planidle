// Animación «Nave que cae» (admin › Clima y animaciones). Diseño del canvas «Nave espacial
// que cae», nave C (platillo): baja del cielo en diagonal con estela de fuego y su sombra
// crece en el suelo; al chocar, fogonazo + temblor + explosión (sprites del juego) + onda de
// polvo + trozos; quedan los restos en un cráter con fuego y humo, y a los ~15 s se apagan.
// Con `persistent` los restos se quedan: es la nave de Italien en 1-1 (italien-story.ts; la
// escena los hace sólidos y hablables). `placeShipWreck` los pinta ya caídos al recargar.
//
// La animación en sí es decorado: no toca el estado del juego. El platillo se pinta aquí desde
// su mapa de píxeles (sin asset). La explosión usa 'skill_explosion_1..10', que GameScene
// ya precarga.

const UFO_KEY = 'fx_ufo';
const FIRE_KEY = 'fx_fireball';
const EXPLOSION_ANIM = 'fx_ship_explosion';
/** Por encima del mundo (ordenado por Y, < ~4800) y por debajo de nubes/velo del ambiente. */
const D_SKY = 4845;

const UFO_ROWS = [
  '..............kkkkkk..............',
  '............kkGGGGggkk............',
  '...........kGGggggggggk...........',
  '..........kGgggggggggggk..........',
  '.......kkkkkkkkkkkkkkkkkkkk.......',
  '....kkkMMMMMMMMMMMMMMMMMMMMkkk....',
  '..kkMMMMMMMMMMMMMMMMMMMMMMMMMMkk..',
  '.kmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmk.',
  'kmmrmmmmrmmmmrmmmmrmmmmrmmmmrmmmmk',
  '.kkmmmmmmmmmmmmmmmmmmmmmmmmmmmmkk.',
  '...kkkddddddddddddddddddddddkkk...',
  '......kkkkkkkkkkkkkkkkkkkkkk......',
];
const UFO_PAL: Record<string, string> = {
  k: '#2a1a10', m: '#7d766b', M: '#cfc7b8', g: '#6fe3ff', G: '#e8fbff', r: '#7df0c8', d: '#5b3a20',
};
/** Colores de los trozos que salen volando. */
const DEBRIS = [0x7d766b, 0xcfc7b8, 0x5b3a20, 0x6fe3ff, 0x2a1a10];

export interface ShipCrashFx {
  shake(duration: number, intensity: number): void;
  flash(duration: number, r: number, g: number, b: number): void;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function ensureTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists(UFO_KEY)) {
    const w = Math.max(...UFO_ROWS.map(r => r.length)), h = UFO_ROWS.length;
    const tex = scene.textures.createCanvas(UFO_KEY, w, h);
    const ctx = tex.getContext();
    UFO_ROWS.forEach((row, y) => [...row].forEach((ch, x) => {
      const c = UFO_PAL[ch];
      if (c) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); }
    }));
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
  if (!scene.textures.exists(FIRE_KEY)) {
    const tex = scene.textures.createCanvas(FIRE_KEY, 64, 64);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    tex.refresh();
  }
  if (!scene.anims.exists(EXPLOSION_ANIM) && scene.textures.exists('skill_explosion_1')) {
    const frames: Phaser.Types.Animations.AnimationFrame[] = [];
    for (let i = 1; i <= 10; i++) if (scene.textures.exists(`skill_explosion_${i}`)) frames.push({ key: `skill_explosion_${i}` });
    scene.anims.create({ key: EXPLOSION_ANIM, frames, frameRate: 14, repeat: 0 });
  }
}

/** Bola de fuego/humo suelta que crece y se apaga. */
function puff(scene: Phaser.Scene, x: number, y: number, o: {
  tint: number; add: boolean; s0: number; s1: number; a0: number; life: number; dx?: number; dy?: number; depth: number;
}): void {
  const img = scene.add.image(x, y, FIRE_KEY).setTint(o.tint).setScale(o.s0).setAlpha(o.a0).setDepth(o.depth);
  if (o.add) img.setBlendMode(Phaser.BlendModes.ADD);
  scene.tweens.add({
    targets: img, scale: o.s1, alpha: 0, x: x + (o.dx ?? 0), y: y + (o.dy ?? 0),
    duration: o.life, ease: 'Quad.easeOut', onComplete: () => img.destroy(),
  });
}

/**
 * Lanza la animación con el impacto en (tx, ty) (px de mundo, a ras de suelo).
 * `fx` = temblor/destello de GameScene (respetan el ajuste «screenShake»).
 * `persistent` = los restos se quedan (nave de Italien); `onWreck` los recibe.
 */
export function playShipCrash(
  scene: Phaser.Scene, tx: number, ty: number, fx: ShipCrashFx,
  opts: { persistent?: boolean; onWreck?: (w: ShipWreck) => void } = {},
): void {
  ensureTextures(scene);
  const FALL_MS = 2200, SCALE = 9;
  const startX = tx + 1100, startY = ty - 1500;

  // Sombra que crece en el punto de impacto
  const shadow = scene.add.ellipse(tx, ty + 10, 340, 80, 0x140e08, 1).setAlpha(0).setScale(0.15).setDepth(ty - 1);
  scene.tweens.add({ targets: shadow, alpha: 0.45, scale: 1, duration: FALL_MS, ease: 'Quad.easeIn' });

  // El platillo, inclinado, con un balanceo
  const ship = scene.add.image(startX, startY, UFO_KEY).setScale(3).setAngle(-20).setDepth(D_SKY);
  const glow = scene.add.image(startX, startY, FIRE_KEY).setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD)
    .setAlpha(0.8).setScale(3).setDepth(D_SKY - 1);
  scene.tweens.add({ targets: ship, angle: -12, duration: 260, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

  // Estela: fuego (ADD) y humo gris que quedan atrás mientras cae
  const trail = scene.time.addEvent({
    delay: 30, loop: true, callback: () => {
      const s = ship.scale / SCALE;
      puff(scene, ship.x + rnd(-10, 10) * s, ship.y + rnd(-10, 10) * s, {
        tint: Math.random() < 0.5 ? 0xffd34d : 0xf08a2a, add: true, s0: 2.6 * s, s1: 0.6 * s, a0: 0.9, life: 380, depth: D_SKY - 2,
      });
      if (Math.random() < 0.5) puff(scene, ship.x + 40 * s, ship.y - 30 * s, {
        tint: 0x6e6a64, add: false, s0: 2.2 * s, s1: 5 * s, a0: 0.45, life: 900, dx: 60, dy: -40, depth: D_SKY - 3,
      });
    },
  });

  scene.tweens.add({
    targets: [ship, glow], x: tx, y: ty - 40, duration: FALL_MS, ease: 'Quad.easeIn',
  });
  scene.tweens.add({ targets: ship, scale: SCALE, duration: FALL_MS, ease: 'Quad.easeIn' });
  scene.tweens.add({
    targets: glow, scale: SCALE * 0.9, duration: FALL_MS, ease: 'Quad.easeIn',
    onComplete: () => impact(),
  });

  function impact(): void {
    trail.remove();
    scene.tweens.killTweensOf(ship);
    ship.destroy(); glow.destroy(); shadow.destroy();
    fx.flash(260, 255, 240, 200);
    fx.shake(550, 0.014);

    // Explosión del juego
    if (scene.anims.exists(EXPLOSION_ANIM)) {
      const ex = scene.add.sprite(tx, ty - 110, 'skill_explosion_1').setScale(3.2).setDepth(D_SKY);
      ex.play(EXPLOSION_ANIM);
      ex.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => ex.destroy());
    }
    for (let i = 0; i < 6; i++) puff(scene, tx + rnd(-80, 80), ty - rnd(20, 120), {
      tint: 0xffb43a, add: true, s0: 3, s1: 7, a0: 0.9, life: 520, depth: D_SKY - 1,
    });

    // Onda de polvo
    const ring = scene.add.ellipse(tx, ty + 10, 160, 46).setStrokeStyle(14, 0xd6be8c, 0.85).setDepth(ty + 1);
    scene.tweens.add({ targets: ring, scale: 4, alpha: 0, duration: 700, ease: 'Quad.easeOut', onComplete: () => ring.destroy() });

    // Trozos que salen volando y caen
    for (let i = 0; i < 14; i++) {
      const size = rnd(8, 18);
      const bit = scene.add.rectangle(tx, ty - 40, size, size * rnd(0.5, 1), DEBRIS[i % DEBRIS.length]).setDepth(D_SKY);
      const dx = rnd(-420, 420), up = rnd(160, 380);
      scene.tweens.add({ targets: bit, x: tx + dx, duration: 800, ease: 'Linear' });
      scene.tweens.add({
        targets: bit, y: ty - 40 - up, duration: 380, ease: 'Quad.easeOut', yoyo: false,
        onComplete: () => scene.tweens.add({
          targets: bit, y: ty + rnd(0, 60), angle: rnd(-360, 360), duration: 420, ease: 'Quad.easeIn',
          onComplete: () => scene.tweens.add({ targets: bit, alpha: 0, delay: 4000, duration: 800, onComplete: () => bit.destroy() }),
        }),
      });
    }

    wreck();
  }

  function wreck(): void {
    const w = placeShipWreck(scene, tx, ty, { fadeIn: true });
    if (opts.persistent) { opts.onWreck?.(w); return; }
    // A los ~15 s: se apaga el fuego, deja de humear y desaparecen los restos
    scene.time.delayedCall(15000, () => w.fadeOut());
  }
}

export interface ShipWreck {
  /** Casco (sprite: sirve de punto hablable en la escena). */
  hull: Phaser.GameObjects.Sprite;
  /** Apaga fuego y humo y quita los restos con un fundido. */
  fadeOut(): void;
}

/** Restos de la nave: cráter, casco clavado (más oscuro), borde de tierra delante,
 *  fuegos y humo. `fadeIn` = aparecen tras el impacto; sin él, ya están (mapa recargado). */
export function placeShipWreck(scene: Phaser.Scene, tx: number, ty: number, o: { fadeIn?: boolean } = {}): ShipWreck {
  ensureTextures(scene);
  const SCALE = 9;
  const parts: Phaser.GameObjects.GameObject[] = [];
  const crater = scene.add.ellipse(tx, ty + 10, 420, 120, 0x3b2a1a, 0.9).setDepth(ty - 2);
  const craterIn = scene.add.ellipse(tx, ty + 6, 300, 80, 0x241810, 0.9).setDepth(ty - 1);
  const hull = scene.add.sprite(tx - 10, ty - 30, UFO_KEY).setScale(SCALE * 0.95).setAngle(-24)
    .setTint(0xa09a92).setDepth(ty);
  const rim = scene.add.ellipse(tx, ty + 34, 400, 56, 0x8c6c3e, 0.95).setDepth(ty + 2);
  parts.push(crater, craterIn, hull, rim);
  if (o.fadeIn) {
    crater.setAlpha(0); craterIn.setAlpha(0); hull.setAlpha(0); rim.setAlpha(0);
    scene.tweens.add({ targets: parts, alpha: { from: 0, to: 0.95 }, duration: 260, delay: 120 });
  } else {
    crater.setAlpha(0.95); craterIn.setAlpha(0.95); hull.setAlpha(0.95); rim.setAlpha(0.95);
  }

  const fires = [[-60, -40, 1.1], [70, -70, 0.8], [10, -10, 0.7]].map(([dx, dy, s]) => {
    const f = scene.add.image(tx + dx, ty + dy, FIRE_KEY).setTint(0xff9a30).setBlendMode(Phaser.BlendModes.ADD)
      .setScale(s).setDepth(ty + 3).setAlpha(0.9);
    scene.tweens.add({ targets: f, scale: s * 0.7, alpha: 0.6, duration: 140, yoyo: true, repeat: -1 });
    return f;
  });
  parts.push(...fires);

  const smoke = scene.time.addEvent({
    delay: 260, loop: true, callback: () => puff(scene, tx + rnd(-50, 50), ty - rnd(40, 80), {
      tint: Math.random() < 0.5 ? 0x4a4642 : 0x625e58, add: false, s0: 1.6, s1: 6, a0: 0.6, life: 2600,
      dx: rnd(-160, -40), dy: -rnd(420, 620), depth: D_SKY - 4,
    }),
  });

  return {
    hull,
    fadeOut: () => {
      smoke.remove();
      scene.tweens.killTweensOf(fires);
      scene.tweens.add({
        targets: parts, alpha: 0, duration: 1500,
        onComplete: () => parts.forEach(p => p.destroy()),
      });
    },
  };
}
