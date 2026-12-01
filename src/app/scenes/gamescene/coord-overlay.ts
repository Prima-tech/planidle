import Phaser from 'phaser';

/**
 * Overlay de COORDENADAS (Ajustes → Admin → «Coordenadas»): para señalar casillas del mapa
 * («pon un árbol en 34,22»). Mismas coordenadas de casilla que el editor de dradis y que
 * `tilePos` de map-config.
 *
 *  - Rejilla: una sola Graphics estática con una línea por casilla (dorada cada 5).
 *  - Reglas pegadas a los bordes de la pantalla: nº de columna arriba y nº de fila a la
 *    izquierda, una etiqueta por casilla visible.
 *  - Casilla del jugador resaltada en azul + su «x,y» bajo los pies.
 *
 * Rendimiento: nada se crea por frame. Las etiquetas de las reglas son un POOL fijo que
 * solo se reescribe (setText) cuando la vista cruza a otra casilla, y solo las que cambian
 * de número; por frame solo se mueven dos contenedores para seguir a la cámara.
 */
export class CoordOverlay {
  private static readonly DEPTH = 900000;   // por encima de todo (objetos usan su y, cartel de nivel 6000)
  private static readonly BAR = 30;         // grosor de las reglas (px de mundo)
  private static readonly FONT = 22;

  private readonly grid: Phaser.GameObjects.Graphics;
  private readonly mark: Phaser.GameObjects.Graphics;
  private readonly top: Phaser.GameObjects.Container;
  private readonly left: Phaser.GameObjects.Container;
  private readonly topBg: Phaser.GameObjects.Rectangle;
  private readonly leftBg: Phaser.GameObjects.Rectangle;
  private readonly corner: Phaser.GameObjects.Text;
  private readonly cols = new Map<number, Phaser.GameObjects.Text>();
  private readonly rows = new Map<number, Phaser.GameObjects.Text>();
  private c0 = -1; private c1 = -1; private r0 = -1; private r1 = -1;
  private px = -1; private py = -1;

  constructor(private scene: Phaser.Scene, private ts: number, private w: number, private h: number) {
    const D = CoordOverlay.DEPTH;
    this.grid = scene.add.graphics().setDepth(D);
    this.grid.lineStyle(2, 0xffffff, 0.38);
    for (let x = 0; x <= w; x++) if (x % 5) this.grid.lineBetween(x * ts, 0, x * ts, h * ts);
    for (let y = 0; y <= h; y++) if (y % 5) this.grid.lineBetween(0, y * ts, w * ts, y * ts);
    this.grid.lineStyle(3, 0xffd700, 0.6);
    for (let x = 0; x <= w; x += 5) this.grid.lineBetween(x * ts, 0, x * ts, h * ts);
    for (let y = 0; y <= h; y += 5) this.grid.lineBetween(0, y * ts, w * ts, y * ts);

    this.mark = scene.add.graphics().setDepth(D + 1);

    const B = CoordOverlay.BAR;
    this.topBg  = scene.add.rectangle(0, 0, 10, B, 0x1a120c, 0.72).setOrigin(0, 0);
    this.leftBg = scene.add.rectangle(0, 0, B * 1.6, 10, 0x1a120c, 0.72).setOrigin(0, 0);
    this.top  = scene.add.container(0, 0, [this.topBg]).setDepth(D + 2);
    this.left = scene.add.container(0, 0, [this.leftBg]).setDepth(D + 3);
    this.corner = scene.add.text(0, 0, '', this.style('#1a120c', 24)).setDepth(D + 4)
      .setBackgroundColor('#ffd700').setPadding(6, 3, 6, 3).setOrigin(0.5, 0);
  }

  private style(color: string, size = CoordOverlay.FONT): Phaser.Types.GameObjects.Text.TextStyle {
    return { fontFamily: 'Arial, sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color };
  }

  /** Llamar cada frame. Barato: solo reposiciona contenedores; reescribe etiquetas al cruzar casilla. */
  update(playerTile: { x: number; y: number } | null): void {
    const cam = this.scene.cameras.main;
    const v = cam.worldView;
    const ts = this.ts, B = CoordOverlay.BAR;

    // Las reglas siguen a la cámara (en coordenadas de mundo).
    this.top.setPosition(0, v.y);
    this.left.setPosition(v.x, 0);
    this.topBg.setPosition(v.x, 0).setSize(v.width, B);
    this.leftBg.setPosition(0, v.y).setSize(B * 1.6, v.height);

    const c0 = Math.max(0, Math.floor(v.x / ts)), c1 = Math.min(this.w - 1, Math.floor(v.right / ts));
    const r0 = Math.max(0, Math.floor(v.y / ts)), r1 = Math.min(this.h - 1, Math.floor(v.bottom / ts));
    if (c0 !== this.c0 || c1 !== this.c1) {
      this.c0 = c0; this.c1 = c1;
      this.sync(this.cols, c0, c1, this.top, (t, i) => t.setPosition(i * ts + ts / 2, B / 2));
    }
    if (r0 !== this.r0 || r1 !== this.r1) {
      this.r0 = r0; this.r1 = r1;
      this.sync(this.rows, r0, r1, this.left, (t, i) => t.setPosition(B * 0.8, i * ts + ts / 2));
    }

    // Casilla del jugador (solo al cambiar).
    if (playerTile && (playerTile.x !== this.px || playerTile.y !== this.py)) {
      this.px = playerTile.x; this.py = playerTile.y;
      this.mark.clear().lineStyle(4, 0x4de0ff, 0.95).strokeRect(this.px * ts, this.py * ts, ts, ts);
      this.corner.setText(`${this.px},${this.py}`).setPosition(this.px * ts + ts / 2, (this.py + 1) * ts + 4);
      for (const [i, t] of this.cols) t.setColor(this.color(i, this.px));
      for (const [i, t] of this.rows) t.setColor(this.color(i, this.py));
    }
  }

  /** Deja en `pool` exactamente las etiquetas lo..hi: recicla las que salen para las que entran. */
  private sync(pool: Map<number, Phaser.GameObjects.Text>, lo: number, hi: number,
               parent: Phaser.GameObjects.Container,
               place: (t: Phaser.GameObjects.Text, i: number) => void): void {
    const spare: Phaser.GameObjects.Text[] = [];
    for (const [i, t] of pool) if (i < lo || i > hi) { pool.delete(i); spare.push(t); }
    for (let i = lo; i <= hi; i++) {
      if (pool.has(i)) continue;
      let t = spare.pop();
      if (!t) {
        t = this.scene.add.text(0, 0, '', this.style('#ffd79a')).setOrigin(0.5);
        parent.add(t);
      }
      t.setText(String(i)).setColor(this.color(i, pool === this.cols ? this.px : this.py));
      place(t, i);
      pool.set(i, t);
    }
    for (const t of spare) parent.remove(t, true);   // sobrantes (la vista encogió)
  }

  /** Azul = fila/columna del jugador; dorado = múltiplos de 5; crema = el resto. */
  private color(i: number, player: number): string {
    return i === player ? '#4de0ff' : (i % 5 === 0 ? '#ffd700' : '#ffd79a');
  }

  destroy(): void {
    this.grid.destroy(); this.mark.destroy();
    this.top.destroy(true); this.left.destroy(true);
    this.corner.destroy();
    this.cols.clear(); this.rows.clear();
  }
}
