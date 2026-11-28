// Viento del molino: mientras las aspas giran (anim a ratos, ver GameScene.playIntermittent)
// pasan ráfagas de viento por delante, líneas blancas de pixel art, algunas con un rizo
// al final, que cruzan de izquierda a derecha y se desvanecen. Con el molino parado no sale
// ninguna.

const STRAIGHT_TEX = 'wind_streak';
const CURL_TEX = 'wind_streak_curl';

/** Zona por la que pasa el viento, en px del dibujo del molino (230×288, sin el margen). */
const WIND_Y0 = 20, WIND_Y1 = 190;
const PAD = 35;   // margen de la hoja windmill_anim.png alrededor del dibujo

export interface WindmillDecor { destroy(): void; }

/** Texturas de 1 px de arte (se pintan a la escala del molino). */
function ensureWindTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists(STRAIGHT_TEX)) {
    const g = scene.make.graphics({}, false);
    // Línea con la cola más tenue: 6 px flojos + 16 px llenos.
    g.fillStyle(0xffffff, 0.45).fillRect(0, 0, 6, 1);
    g.fillStyle(0xffffff, 1).fillRect(6, 0, 16, 1);
    g.generateTexture(STRAIGHT_TEX, 22, 1);
    g.destroy();
  }
  if (!scene.textures.exists(CURL_TEX)) {
    const g = scene.make.graphics({}, false);
    // Línea que termina en un rizo hacia arriba (bucle de 5×5).
    g.fillStyle(0xffffff, 0.45).fillRect(0, 5, 5, 1);
    g.fillStyle(0xffffff, 1).fillRect(5, 5, 13, 1);
    for (const [x, y] of [[18, 4], [19, 3], [19, 2], [18, 1], [17, 0], [16, 0], [15, 1], [15, 2], [16, 3]]) g.fillRect(x, y, 1, 1);
    g.generateTexture(CURL_TEX, 20, 6);
    g.destroy();
  }
}

export function attachWindmillWind(scene: Phaser.Scene, mill: Phaser.GameObjects.Sprite): WindmillDecor {
  ensureWindTextures(scene);
  const s = mill.scaleX;
  const left = mill.x - mill.displayWidth * mill.originX;
  const top = mill.y - mill.displayHeight * mill.originY;
  const streaks = new Map<Phaser.GameObjects.Image, Phaser.Tweens.Tween>();
  let timer: Phaser.Time.TimerEvent | null = null;

  const blow = () => {
    const curl = Phaser.Math.Between(0, 2) === 0;
    const y0 = top + (PAD + Phaser.Math.Between(WIND_Y0, WIND_Y1)) * s;
    const x0 = left + Phaser.Math.Between(0, 70) * s;
    const dist = Phaser.Math.Between(140, 200) * s;
    const wave = Phaser.Math.FloatBetween(2, 5) * s;
    const img = scene.add.image(x0, y0, curl ? CURL_TEX : STRAIGHT_TEX)
      .setOrigin(1, 0.5).setScale(s).setDepth(mill.depth + 0.02).setAlpha(0);
    const tween = scene.tweens.addCounter({
      from: 0, to: 1, duration: Phaser.Math.Between(900, 1400),
      onUpdate: tw => {
        const t = tw.getValue();
        img.setPosition(x0 + dist * t, y0 + Math.sin(t * Math.PI * 2) * wave);
        // Entra estirándose y sale apagándose.
        img.setScale(s * Math.min(1, 0.3 + t * 3), s);
        img.setAlpha(0.7 * Math.min(1, t * 5, (1 - t) * 3));
      },
      onComplete: () => { streaks.delete(img); img.destroy(); },
    });
    streaks.set(img, tween);
  };

  const schedule = () => {
    timer = scene.time.delayedCall(Phaser.Math.Between(250, 600), () => {
      // Solo con las aspas a buena velocidad (no en el arranque/frenada lentos).
      if (mill.active && mill.anims.isPlaying && mill.anims.timeScale > 0.4) blow();
      schedule();
    });
  };
  schedule();

  return {
    destroy() {
      timer?.remove(false);
      timer = null;
      for (const [img, tw] of streaks) { tw.remove(); img.destroy(); }
      streaks.clear();
    },
  };
}
