// Efectos eléctricos procedurales (Graphics en modo aditivo), al estilo de los rayitos del
// Super Saiyan. Los usan la subida de nivel (rayo del cielo) y los ataques custom eléctricos
// (lienzo «Cartel de subida de nivel», fila «Efectos v2 · eléctricos»: G, H, I, K, L).
// Todo va pegado al sprite del jugador (origen = pies) y se limpia solo.

export type ElecColor = 'blue' | 'gold';

const PAL: Record<ElecColor, { glow: number; core: number }> = {
  blue: { glow: 0x3fa0ff, core: 0xf4fbff },
  gold: { glow: 0xffb92e, core: 0xfff6c8 },
};

type Sprite = Phaser.GameObjects.Sprite;

export class ElectricFx {
  constructor(private scene: Phaser.Scene, private sprite: () => Sprite | null | undefined) {}

  /** Puntos de un rayo en zigzag entre dos puntos (jit = desvío lateral máximo en px). */
  static zig(x0: number, y0: number, x1: number, y1: number, segs: number, jit: number): number[] {
    const pts = [x0, y0];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    for (let i = 1; i < segs; i++) {
      const t = i / segs, j = Phaser.Math.FloatBetween(-jit, jit);
      pts.push(x0 + dx * t + nx * j, y0 + dy * t + ny * j);
    }
    pts.push(x1, y1);
    return pts;
  }

  private stroke(g: Phaser.GameObjects.Graphics, pts: number[], color: ElecColor, w = 3, closed = false): void {
    const p = PAL[color];
    for (const [lw, col, al] of [[w * 2.7, p.glow, 0.55], [w, p.core, 1]] as const) {
      g.lineStyle(lw, col, al).beginPath().moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      if (closed) g.closePath();
      g.strokePath();
    }
  }

  /** Graphics aditivo que sigue al jugador y se redibuja cada frame durante `ms`. */
  private follow(ms: number, draw: (g: Phaser.GameObjects.Graphics, h: number, now: number, t01: number) => void): void {
    const g = this.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD);
    const start = this.scene.time.now;
    const tick = () => {
      const s = this.sprite();
      const now = this.scene.time.now;
      if (!g.active || !s?.active || now - start > ms) {
        this.scene.events.off('update', tick);
        if (g.active) g.destroy();
        return;
      }
      g.setPosition(s.x, s.y).setDepth(s.y + 3);
      g.clear();
      // Los últimos 250 ms se apaga.
      g.setAlpha(Math.min(1, (ms - (now - start)) / 250));
      draw(g, s.displayHeight, now, (now - start) / ms);
    };
    this.scene.events.on('update', tick);
    tick();
  }

  /** Rayo suelto entre dos puntos del mundo (parpadea y se apaga). */
  bolt(x0: number, y0: number, x1: number, y1: number, color: ElecColor, ms = 180, w = 4): void {
    const g = this.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(6000);
    const segs = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) / 28));
    const redraw = () => { g.clear(); this.stroke(g, ElectricFx.zig(x0, y0, x1, y1, segs, 16), color, w); };
    redraw();
    this.scene.time.delayedCall(ms * 0.4, () => { if (g.active) redraw(); });
    this.scene.tweens.add({ targets: g, alpha: 0, delay: ms * 0.6, duration: ms * 0.4, onComplete: () => g.destroy() });
  }

  /** Rayitos chisporroteando alrededor del cuerpo durante `ms` (los del Super Saiyan). */
  crackle(ms: number, color: ElecColor, density = 1): void {
    let bolts: { pts: number[]; until: number }[] = [];
    let next = 0;
    this.follow(ms, (g, h, now) => {
      if (now >= next) {
        next = now + Phaser.Math.Between(35, 65) / density;
        for (let k = Phaser.Math.Between(1, 2); k > 0; k--) {
          const ang = Phaser.Math.FloatBetween(0, Math.PI * 2);
          let x = Math.cos(ang) * h * Phaser.Math.FloatBetween(0.22, 0.42);
          let y = -h * 0.5 + Math.sin(ang) * h * Phaser.Math.FloatBetween(0.3, 0.55);
          const pts = [x, y];
          const dir = Phaser.Math.FloatBetween(0, Math.PI * 2);
          for (let i = Phaser.Math.Between(4, 6); i > 0; i--) {
            x += Math.cos(dir) * 9 + Phaser.Math.FloatBetween(-9, 9);
            y += Math.sin(dir) * 9 + Phaser.Math.FloatBetween(-9, 9);
            pts.push(x, y);
          }
          bolts.push({ pts, until: now + Phaser.Math.Between(110, 180) });
        }
      }
      bolts = bolts.filter(b => b.until > now);
      for (const b of bolts) this.stroke(g, b.pts, color);
    });
  }

  /** Electricidad recorriendo el contorno: aros dentados que suben de los pies a la cabeza,
   *  con chispas en los costados, una y otra vez durante `ms`. */
  outline(ms: number, color: ElecColor): void {
    this.follow(ms, (g, h, now) => {
      for (let k = 0; k < 2; k++) {
        const p = ((now / 650) + k / 2) % 1;              // 0 pies → 1 cabeza
        const y = -p * h * 0.95;
        const rx = h * (0.2 + 0.12 * Math.sin(Math.PI * p)), ry = rx * 0.3;
        const pts: number[] = [];
        const n = 14;
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n;
          const j = 1 + Phaser.Math.FloatBetween(-0.16, 0.16);
          pts.push(Math.cos(a) * rx * j, y + Math.sin(a) * ry * j + Phaser.Math.FloatBetween(-3, 3));
        }
        this.stroke(g, pts, color, 2.5, true);
        // Chispas que saltan de los costados del aro.
        for (const side of [-1, 1]) {
          if (Math.random() < 0.5) continue;
          const sx = side * rx;
          this.stroke(g, ElectricFx.zig(sx, y, sx + side * Phaser.Math.Between(10, 22), y - Phaser.Math.Between(8, 26), 3, 6), color, 2);
        }
      }
    });
  }

  /** Rayo grande que cae del cielo sobre el jugador: dos fogonazos y destello de cámara. */
  skyStrike(color: ElecColor, withFlash = true): void {
    const s = this.sprite();
    if (!s) return;
    const h = s.displayHeight;
    const top = 1100;
    const p = PAL[color];
    const cam = this.scene.cameras.main;
    const flash = (ms: number) => withFlash && cam.flash(ms, (p.core >> 16) & 255, (p.core >> 8) & 255, p.core & 255);
    const strike = (ms: number, w: number) => this.follow(ms, (g) => {
      const x0 = Phaser.Math.Between(-60, 60);
      const main = ElectricFx.zig(x0, -top, 0, -h * 0.75, 12, 46);
      this.stroke(g, main, color, w);
      // Dos ramas cortas que salen del tronco.
      for (const i of [8, 16]) {
        const bx = main[i], by = main[i + 1], dir = Math.random() < 0.5 ? -1 : 1;
        this.stroke(g, ElectricFx.zig(bx, by, bx + dir * Phaser.Math.Between(50, 90), by + Phaser.Math.Between(50, 110), 4, 14), color, w * 0.45);
      }
    });
    strike(130, 9); flash(160);
    this.scene.time.delayedCall(210, () => { strike(170, 7); flash(120); });
  }

  /** Onda eléctrica que se abre por el suelo desde los pies (radio final en px). */
  ring(color: ElecColor, radiusPx: number, ms = 600): void {
    this.follow(ms, (g, _h, _now, t) => {
      const r = radiusPx * (0.12 + 0.88 * Phaser.Math.Easing.Cubic.Out(t));
      const pts: number[] = [];
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        const j = 1 + Phaser.Math.FloatBetween(-0.05, 0.05);
        pts.push(Math.cos(a) * r * j, Math.sin(a) * r * 0.42 * j);
      }
      g.setAlpha(1 - t * t);
      this.stroke(g, pts, color, 4, true);
    });
  }

  /** Carga: motas de energía que vienen de fuera y se juntan en el pecho durante `ms`. */
  gather(color: ElecColor, ms: number): void {
    const s = this.sprite();
    if (!s) return;
    const p = PAL[color];
    const seeds = Array.from({ length: 14 }, (_, i) => ({
      a: (Math.PI * 2 * i) / 14 + Phaser.Math.FloatBetween(-0.2, 0.2),
      d: Phaser.Math.FloatBetween(1.3, 2.1),
      off: Phaser.Math.FloatBetween(0, 0.35),
    }));
    this.follow(ms, (g, h, _now, t) => {
      g.setAlpha(1);
      for (const sd of seeds) {
        const k = Phaser.Math.Clamp((t - sd.off) / (1 - sd.off), 0, 1);
        if (k <= 0 || k >= 1) continue;
        const r = h * sd.d * (1 - Phaser.Math.Easing.Quadratic.In(k));
        const x = Math.cos(sd.a) * r, y = -h * 0.45 + Math.sin(sd.a) * r * 0.8;
        g.fillStyle(p.glow, 0.5).fillCircle(x, y, 7);
        g.fillStyle(p.core, 1).fillRect(x - 3, y - 3, 6, 6);
      }
      // Bola que crece en el pecho.
      g.fillStyle(p.glow, 0.45).fillCircle(0, -h * 0.45, 6 + 20 * t);
      g.fillStyle(p.core, 0.9).fillCircle(0, -h * 0.45, 3 + 9 * t);
    });
  }

  /** Estallido de estrellas de píxel desde el pecho (en el mundo, no siguen al jugador). */
  stars(color: ElecColor, n = 10, dist = 1.6): void {
    const s = this.sprite();
    if (!s) return;
    const p = PAL[color];
    const h = s.displayHeight;
    const cx = s.x, cy = s.y - h * 0.45;
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Phaser.Math.FloatBetween(-0.2, 0.2);
      const d = h * dist * Phaser.Math.FloatBetween(0.7, 1.1);
      const r = i % 3 === 0 ? 5 : 8;
      const g = this.scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(6000).setPosition(cx, cy);
      g.fillStyle(p.glow, 0.6).fillCircle(0, 0, r * 0.9);
      g.fillStyle(p.core, 1);
      g.fillRect(-r * 1.6, -r * 0.28, r * 3.2, r * 0.56);
      g.fillRect(-r * 0.28, -r * 1.6, r * 0.56, r * 3.2);
      g.setScale(0.3);
      this.scene.tweens.add({
        targets: g, x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d * 0.85, scale: 1, angle: 90,
        duration: 650, ease: 'Cubic.easeOut',
      });
      this.scene.tweens.add({ targets: g, alpha: 0, delay: 430, duration: 300, onComplete: () => g.destroy() });
    }
  }
}
