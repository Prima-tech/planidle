import Phaser from 'phaser';
import { FRUIT_ITEMS } from 'src/app/services/farm-config';

/**
 * Arbustos con fruto colocados en dradis (categoría «Arbustos con fruto» → capa «Objetos»
 * del .tmj). Al pulsar la acción junto a uno CON fruto suelta 1–3 frutos al suelo y pasa a
 * su versión sin fruto («_empty», solo en el juego) hasta que vuelve a dar fruto.
 *
 * El estado (cuándo vuelve a tener fruto) se guarda por mapa y posición en memoria de la
 * sesión: sobrevive a cambiar de mapa y volver, no a recargar la página.
 */
export const FRUIT_BUSH_REGROW_MS = 3 * 60_000;   // 3 min hasta volver a dar fruto
const RANGE = 48 * 2.4;                            // alcance de interacción (px de mundo), como los recogibles

const KINDS: Record<string, { item: string }> = {
  fruit_bush_red:  { item: FRUIT_ITEMS.red.name },
  fruit_bush_dark: { item: FRUIT_ITEMS.dark.name },
};
const emptyKey = (sprite: string) => `fruitbush_empty:${sprite}`;

export interface FruitBush {
  img: Phaser.GameObjects.Image;
  sprite: string;      // fruit_bush_red | fruit_bush_dark
  item: string;        // nombre del fruto que suelta
  fullKey: string;     // textura con fruto (la del .tmj)
  cx: number;          // centro de la base (px de mundo)
  cy: number;
  stateKey: string;
  timer?: Phaser.Time.TimerEvent;
}

/** Cuándo vuelve a tener fruto cada arbusto (`mapId:x,y` → epoch ms). Memoria de sesión. */
const READY_AT = new Map<string, number>();

export class FruitBushes {
  readonly list: FruitBush[] = [];

  /** Encola las texturas «sin fruto» (las «con fruto» vienen del propio .tmj). */
  static preload(scene: Phaser.Scene): void {
    for (const sprite of Object.keys(KINDS)) {
      if (!scene.textures.exists(emptyKey(sprite)))
        scene.load.image(emptyKey(sprite), `assets/sprites/map/bushes/${sprite}_empty.png`);
    }
  }

  constructor(private scene: Phaser.Scene, mapId: string, mapObjects: Phaser.GameObjects.Image[]) {
    for (const img of mapObjects) {
      const sprite = img.texture.key.split(/[/:]/).pop() ?? '';
      const kind = KINDS[sprite];
      if (!kind) continue;
      const b: FruitBush = {
        img, sprite, item: kind.item, fullKey: img.texture.key,
        cx: img.x, cy: img.y,
        stateKey: `${mapId}:${Math.round(img.x)},${Math.round(img.y)}`,
      };
      this.list.push(b);
      const left = (READY_AT.get(b.stateKey) ?? 0) - Date.now();
      if (left > 0) this.setEmpty(b, left);
    }
  }

  hasFruit(b: FruitBush): boolean {
    return (READY_AT.get(b.stateKey) ?? 0) <= Date.now();
  }

  /** Arbusto con fruto más cercano a (x, y) dentro de alcance, o null. */
  nearest(x: number, y: number): FruitBush | null {
    let best: FruitBush | null = null, bestD = RANGE * RANGE;
    for (const b of this.list) {
      const dx = x - b.cx, dy = y - b.cy;
      const d = dx * dx + dy * dy;
      if (d <= bestD && this.hasFruit(b)) { bestD = d; best = b; }
    }
    return best;
  }

  /** Recolecta: devuelve cuántos frutos suelta (1–3) y deja el arbusto sin fruto. */
  harvest(b: FruitBush): number {
    if (!this.hasFruit(b)) return 0;
    READY_AT.set(b.stateKey, Date.now() + FRUIT_BUSH_REGROW_MS);
    this.setEmpty(b, FRUIT_BUSH_REGROW_MS);
    // Sacudida del arbusto.
    this.scene.tweens.add({ targets: b.img, angle: { from: -4, to: 4 }, duration: 70, yoyo: true, repeat: 2,
      onComplete: () => b.img.setAngle(0) });
    return Phaser.Math.Between(1, 3);
  }

  private setEmpty(b: FruitBush, ms: number): void {
    if (this.scene.textures.exists(emptyKey(b.sprite))) b.img.setTexture(emptyKey(b.sprite));
    b.timer?.remove(false);
    b.timer = this.scene.time.delayedCall(ms, () => {
      if (!b.img.active) return;
      b.img.setTexture(b.fullKey);
      // «Pop» al volver a dar fruto.
      const sx = b.img.scaleX, sy = b.img.scaleY;
      this.scene.tweens.add({ targets: b.img, scaleX: sx * 1.08, scaleY: sy * 1.08, duration: 140, yoyo: true,
        onComplete: () => b.img.setScale(sx, sy) });
    });
  }
}
