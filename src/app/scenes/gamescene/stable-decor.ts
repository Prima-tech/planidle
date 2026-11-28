// Decorado vivo del establo (las contraventanas al viento van en la propia hoja del sprite):
//  · Gallina: cada pocos segundos asoma la cabeza por el pajar (la ventana de arriba del
//    dibujo), mira a un lado y a otro y se vuelve a esconder. Usa la hoja de la gallina de
//    la granja (farm_hen) recortada a la altura del alféizar para que parezca que sale de dentro.
//  · Paja: solo mientras sopla (las contraventanas se mueven) caen briznas del pajar, se
//    mecen y se desvanecen antes del suelo.

/** Hoja Hen_animation_with_shadow: 32 px, 8 columnas; fila 0, col. 4/6/7 = quieta de
 *  frente / mirando a la izquierda / a la derecha. Cabeza en y≈12, pecho en y≈22. */
const HEN_TEX = 'farm_hen';
const FRAME = { front: 4, left: 6, right: 7, frontAlt: 12 } as const;
const HEN_SCALE = 3;          // igual que los animales que pasean por la granja
const HEAD_Y = 11;            // primera fila con plumas (cresta) dentro del frame
/** Pausa entre dos asomadas de la gallina (ms, al azar). */
const HEN_PAUSE_MS: [number, number] = [7000, 9000];
const PEEK_ROWS = 12;         // filas del frame que asoman por encima del alféizar (cabeza y cuerpo)

/** Pajar en px de stable.png (182×166): centro del hueco y alféizar. */
const LOFT_X = 90;
const SILL_Y = 108;

/** Pajar: ancho del hueco por donde cae la paja y suelo (px de stable.png). */
const LOFT_X0 = 78, LOFT_X1 = 102, STRAW_FLOOR_Y = 160;
const STRAW_TEX = 'stable_straw';

export interface StableDecor { destroy(): void; }

export function attachStableDecor(scene: Phaser.Scene, stable: Phaser.GameObjects.Sprite): StableDecor {
  const hen = attachStableHen(scene, stable);
  const straw = attachStableStraw(scene, stable);
  return { destroy() { hen?.destroy(); straw.destroy(); } };
}

/** Brizna de paja de 4×1 px de arte (dos tonos), se pinta a la escala del establo. */
function ensureStrawTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(STRAW_TEX)) return;
  const g = scene.make.graphics({}, false);
  g.fillStyle(0xe8c860).fillRect(0, 0, 3, 1);
  g.fillStyle(0xb8903c).fillRect(3, 0, 1, 1);
  g.generateTexture(STRAW_TEX, 4, 1);
  g.destroy();
}

function attachStableStraw(scene: Phaser.Scene, stable: Phaser.GameObjects.Sprite): StableDecor {
  ensureStrawTexture(scene);
  const s = stable.scaleX;
  const left = stable.x - stable.displayWidth * stable.originX;
  const top = stable.y - stable.displayHeight * stable.originY;
  const bits = new Map<Phaser.GameObjects.Image, Phaser.Tweens.Tween>();
  let timer: Phaser.Time.TimerEvent | null = null;

  const drop = () => {
    const x0 = left + Phaser.Math.Between(LOFT_X0, LOFT_X1) * s;
    const y0 = top + SILL_Y * s;
    const fall = (STRAW_FLOOR_Y - SILL_Y) * s * Phaser.Math.FloatBetween(0.7, 1);
    const drift = Phaser.Math.FloatBetween(-12, 12) * s;
    const sway = Phaser.Math.FloatBetween(3, 6) * s;
    const spin = Phaser.Math.Between(-240, 240);
    const bit = scene.add.image(x0, y0, STRAW_TEX).setScale(s).setDepth(stable.depth + 0.02)
      .setAngle(Phaser.Math.Between(0, 180));
    const a0 = bit.angle;
    const tween = scene.tweens.addCounter({
      from: 0, to: 1, duration: Phaser.Math.Between(2200, 3200),
      onUpdate: tw => {
        const t = tw.getValue();
        bit.setPosition(x0 + drift * t + Math.sin(t * Math.PI * 3) * sway, y0 + fall * t);
        bit.setAngle(a0 + spin * t);
        bit.setAlpha(t < 0.7 ? 1 : (1 - t) / 0.3);
      },
      onComplete: () => { bits.delete(bit); bit.destroy(); },
    });
    bits.set(bit, tween);
  };
  const schedule = () => {
    timer = scene.time.delayedCall(Phaser.Math.Between(500, 1100), () => {
      if (stable.active && stable.anims.isPlaying) drop();   // solo con ráfaga de viento
      schedule();
    });
  };
  schedule();

  return {
    destroy() {
      timer?.remove(false);
      timer = null;
      for (const [b, tw] of bits) { tw.remove(); b.destroy(); }
      bits.clear();
    },
  };
}

function attachStableHen(scene: Phaser.Scene, stable: Phaser.GameObjects.Sprite): StableDecor | null {
  if (!scene.textures.exists(HEN_TEX)) return null;
  const s = stable.scaleX;
  const left = stable.x - stable.displayWidth * stable.originX;
  const top = stable.y - stable.displayHeight * stable.originY;
  const x = left + LOFT_X * s;
  const sill = top + SILL_Y * s;
  const hiddenTop = sill - HEAD_Y * HEN_SCALE;
  const shownTop = hiddenTop - PEEK_ROWS * HEN_SCALE;

  const hen = scene.add.sprite(x, hiddenTop, HEN_TEX, FRAME.front)
    .setOrigin(0.5, 0).setScale(HEN_SCALE).setDepth(stable.depth + 0.01).setVisible(false);
  // Solo se ve lo que queda por encima del alféizar.
  const clip = () => {
    const rows = Math.max(0, (sill - hen.y) / HEN_SCALE);
    hen.setCrop(0, 0, 32, rows);
    hen.setVisible(rows > HEAD_Y);
  };

  let timers: Phaser.Time.TimerEvent[] = [];
  let alive = true;
  const later = (ms: number, fn: () => void) => {
    if (!alive) return;
    timers = timers.filter(t => t.getOverallProgress() < 1);
    timers.push(scene.time.delayedCall(ms, fn));
  };
  const move = (toY: number, ms: number, done: () => void) => {
    if (!alive) return;
    scene.tweens.add({ targets: hen, y: toY, duration: ms, ease: 'Sine.easeOut', onUpdate: clip, onComplete: () => { clip(); done(); } });
  };

  const cycle = () => {
    hen.setFrame(FRAME.front);
    move(shownTop, 350, () => {
      later(500, () => hen.setFrame(Phaser.Math.Between(0, 1) ? FRAME.left : FRAME.right));
      later(1200, () => hen.setFrame(hen.frame.name === String(FRAME.left) ? FRAME.right : FRAME.left));
      later(1900, () => hen.setFrame(FRAME.frontAlt));
      later(2300, () => hen.setFrame(FRAME.front));
      later(2700, () => move(hiddenTop, 300, () => later(Phaser.Math.Between(HEN_PAUSE_MS[0], HEN_PAUSE_MS[1]), cycle)));
    });
  };
  clip();
  later(Phaser.Math.Between(2000, HEN_PAUSE_MS[1]), cycle);

  return {
    destroy() {
      alive = false;
      for (const t of timers) t.remove(false);
      scene.tweens.killTweensOf(hen);
      hen.destroy();
    },
  };
}
