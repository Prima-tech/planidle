import Phaser from 'phaser';

/** Lo que pinta la placa. */
export interface ChopPlateData {
  /** Nivel de Tala ya en letras: «Nv. 2» (o «MAX»). */
  level: string;
  /** XP dentro del nivel y la que pide (0 = nivel máximo). */
  xpInto: number;
  xpNeeded: number;
  energy: number;
  energyMax: number;
  /** Ms que faltan para recuperar el siguiente punto; 0 si la energía está llena. */
  msToNext: number;
  /** Ms que tarda en recuperarse un punto entero (para saber por dónde va el que se recarga). */
  regenMs: number;
}

const W = 250, H = 64;          // tamaño de la placa (px de mundo)
const CELL = 46;                // casilla del hacha
const INK = 0x2b1a12, WOOD = 0xa86f3e, DARK = 0x38241d;
const GOLD_BAR = 0xffb347, ENERGY = 0x9be36b, ENERGY_MID = 0x6f9f52, ENERGY_EDGE = 0xf1ffd9;
const FONT = '"Pixelify Sans", Arial, sans-serif';
/** Escala de la placa en pantalla (1 = 250 px de ancho). */
const SCREEN_SCALE = 1.3;
/** Cuánto sigue a la vista tras el último hachazo. */
const LINGER_MS = 3500;

/**
 * Placa de tala (diseño D del lienzo «Energía de tala»): placa de madera BAJO el personaje
 * mientras tala, con el hacha, el nivel de Tala («Nv. 2», sin la palabra «Tala»), su XP y
 * los puntos de energía en tramos finos. Arriba a la derecha, la cuenta atrás del siguiente punto.
 * Aparece con cada hachazo y se desvanece a los pocos segundos de parar.
 */
export class ChopPlate {
  private box: Phaser.GameObjects.Container;
  private bars: Phaser.GameObjects.Graphics;
  private level: Phaser.GameObjects.Text;
  private timer: Phaser.GameObjects.Text;
  private source: (() => ChopPlateData) | null = null;
  private hideAt = 0;
  private fading = false;

  constructor(private scene: Phaser.Scene, axeTexture: string) {
    const g = scene.add.graphics();
    // Placa: contorno, madera y bisel de metal (claro arriba, oscuro abajo), como las ventanas.
    g.fillStyle(0x000000, 0.25).fillRoundedRect(-W / 2, -H / 2 + 4, W, H, 8);
    g.fillStyle(INK, 1).fillRoundedRect(-W / 2, -H / 2, W, H, 8);
    g.fillStyle(WOOD, 1).fillRoundedRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6, 6);
    g.fillStyle(0xcfc7b8, 1).fillRect(-W / 2 + 7, -H / 2 + 3, W - 14, 3);
    g.fillStyle(0x6b6357, 1).fillRect(-W / 2 + 7, H / 2 - 6, W - 14, 3);
    // Casilla del hacha: metal cálido de la fragua con su aro fino.
    const cx = -W / 2 + 9, cy = -CELL / 2;
    g.fillStyle(0xb4b4b8, 1).fillRoundedRect(cx, cy, CELL, CELL, 5);
    g.fillStyle(0x594434, 1).fillRoundedRect(cx + 1, cy + 1, CELL - 2, CELL - 2, 4);
    g.fillStyle(0x7c6650, 1).fillRoundedRect(cx + 1, cy + 1, CELL - 2, (CELL - 2) / 2, 4);
    const axe = scene.add.image(cx + CELL / 2, 0, axeTexture).setDisplaySize(34, 34);

    // Nivel arriba a la izquierda, en letras; a la derecha, el temporizador de la energía.
    this.level = scene.add.text(cx + CELL + 9, -H / 2 + 8, '', {
      fontFamily: FONT, fontSize: '17px', fontStyle: 'bold', color: '#ffd79a', stroke: '#2b1a12', strokeThickness: 3,
    });
    this.timer = scene.add.text(W / 2 - 10, -H / 2 + 8, '', {
      fontFamily: FONT, fontSize: '17px', fontStyle: 'bold', color: '#fff0c8', stroke: '#2b1a12', strokeThickness: 3,
    }).setOrigin(1, 0);
    this.bars = scene.add.graphics();

    this.box = scene.add.container(0, 0, [g, axe, this.bars, this.level, this.timer])
      .setDepth(5900).setAlpha(0).setVisible(false);
  }

  /** Muestra (o refresca) la placa. `source` se vuelve a leer cada frame mientras se ve,
   *  para que el punto que se recarga avance a la vista. */
  show(source: () => ChopPlateData): void {
    this.source = source;
    this.draw(source());
    this.hideAt = this.scene.time.now + LINGER_MS;
    this.fading = false;
    this.scene.tweens.killTweensOf(this.box);
    this.box.setVisible(true).setAlpha(1);
  }

  private draw(d: ChopPlateData): void {
    if (this.level.text !== d.level) this.level.setText(d.level);
    // Arriba a la derecha: cuenta atrás del siguiente punto de energía (nada si está llena).
    const secs = Math.ceil(d.msToNext / 1000);
    const timer = secs > 0 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '';
    if (this.timer.text !== timer) this.timer.setText(timer);

    const x0 = -W / 2 + 9 + CELL + 9, w = W / 2 - 10 - x0;
    const b = this.bars.clear();
    // Barra de XP (fina)
    const xpY = -2;
    b.fillStyle(DARK, 1).fillRoundedRect(x0, xpY, w, 9, 3);
    const ratio = d.xpNeeded > 0 ? Phaser.Math.Clamp(d.xpInto / d.xpNeeded, 0, 1) : 1;
    if (ratio > 0) b.fillStyle(GOLD_BAR, 1).fillRoundedRect(x0 + 1, xpY + 1, Math.max(3, (w - 2) * ratio), 7, 2);
    // Energía: un tramo fino por punto. El que se recarga se va llenando en verde medio con
    // un filo claro en el borde que avanza (diseño «Carga 4»), sin parpadeo.
    const n = Math.max(1, d.energyMax), gap = 2, pipW = (w - gap * (n - 1)) / n, pipY = 13, pipH = 8;
    const regen = d.msToNext > 0 && d.regenMs > 0 ? Phaser.Math.Clamp(1 - d.msToNext / d.regenMs, 0, 1) : 0;
    for (let i = 0; i < n; i++) {
      const px = x0 + i * (pipW + gap);
      b.fillStyle(i < d.energy ? ENERGY : DARK, 1).fillRect(px, pipY, pipW, pipH);
      if (i === d.energy && regen > 0) {
        const fw = pipW * regen, edge = Math.min(2, fw);
        b.fillStyle(ENERGY_MID, 1).fillRect(px, pipY, fw, pipH);
        b.fillStyle(ENERGY_EDGE, 1).fillRect(px + fw - edge, pipY, edge, pipH);
      }
    }
  }

  /** Cada frame: se queda bajo los pies del personaje y se va al dejar de talar. */
  update(x: number, feetY: number): void {
    if (!this.box.visible) return;
    // Tamaño constante EN PANTALLA: la cámara del juego va alejada (zoom ~0,6) y a escala
    // de mundo el texto quedaba ilegible.
    const k = SCREEN_SCALE / (this.scene.cameras.main.zoom || 1);
    this.box.setScale(k).setPosition(x, feetY + (H / 2 + 10) * k);
    if (this.source) this.draw(this.source());   // la recarga avanza a la vista
    if (!this.fading && this.scene.time.now >= this.hideAt) {
      this.fading = true;
      this.scene.tweens.add({
        targets: this.box, alpha: 0, duration: 350,
        onComplete: () => { if (this.fading) this.box.setVisible(false); },
      });
    }
  }
}
