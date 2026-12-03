// Efectos de espada procedurales (Graphics en modo aditivo), hermanos de los eléctricos
// (electric-fx.ts). Los usan los ataques custom de espada (effectType 'blade'):
// tajo creciente, torbellino de acero, lluvia de espadas, mil cortes y corte del juicio.
// Todo se limpia solo.

export type BladeColor = 'steel' | 'crimson' | 'gold';

const PAL: Record<BladeColor, { glow: number; core: number }> = {
  steel:   { glow: 0x7fc4ff, core: 0xffffff },
  crimson: { glow: 0xff4a3a, core: 0xffe6d8 },
  gold:    { glow: 0xffb92e, core: 0xfff6c8 },
};

type Sprite = Phaser.GameObjects.Sprite;
type Gfx = Phaser.GameObjects.Graphics;

// (Phaser es global y aún no existe al cargar el módulo: nada de Phaser.* aquí arriba.)
const DEPTH = 6000;

export class SwordFx {
  constructor(private scene: Phaser.Scene, private sprite: () => Sprite | null | undefined) {}

  /** `solid` = mezcla normal en vez de aditiva: el rojo, sumado sobre la hierba clara, se
   *  volvía amarillo y casi no se veía. */
  private gfx(x = 0, y = 0, solid = false): Gfx {
    return this.scene.add.graphics().setBlendMode(solid ? Phaser.BlendModes.NORMAL : Phaser.BlendModes.ADD)
      .setDepth(DEPTH).setPosition(x, y);
  }

  private poly(g: Gfx, pts: number[], color: number, alpha: number): void {
    g.fillStyle(color, alpha).beginPath().moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.closePath();
    g.fillPath();
  }

  /** Puntos de una media luna: arco de radio `r` centrado en el origen que mira a `rot`,
   *  con `span` radianes de abertura y `thick` px de grosor en el centro (puntas afiladas).
   *  `sy` aplasta en vertical (perspectiva de suelo) y `oy` la sube o baja. */
  private static crescent(r: number, span: number, thick: number, rot = 0, sy = 1, oy = 0): number[] {
    const n = 14, out: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = rot - span / 2 + (span * i) / n;
      out.push(Math.cos(a) * r, Math.sin(a) * r * sy + oy);
    }
    for (let i = n; i >= 0; i--) {
      const a = rot - span / 2 + (span * i) / n;
      const rr = r - thick * Math.sin((Math.PI * i) / n);
      out.push(Math.cos(a) * rr, Math.sin(a) * rr * sy + oy);
    }
    return out;
  }

  private drawCrescent(g: Gfx, color: BladeColor, r: number, span: number, thick: number, rot = 0, sy = 1, oy = 0): void {
    const p = PAL[color];
    this.poly(g, SwordFx.crescent(r + 4, span * 1.05, thick + 9, rot, sy, oy), p.glow, 0.45);
    this.poly(g, SwordFx.crescent(r, span, thick, rot, sy, oy), p.core, 0.95);
  }

  /** Graphics aditivo que sigue al jugador y se redibuja cada frame durante `ms`. */
  private follow(ms: number, draw: (g: Gfx, h: number, now: number, t01: number) => void): void {
    const g = this.gfx();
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
      g.setAlpha(Math.min(1, (ms - (now - start)) / 200));   // los últimos 200 ms se apaga
      draw(g, s.displayHeight, now, (now - start) / ms);
    };
    this.scene.events.on('update', tick);
    tick();
  }

  /** Tajo creciente: una media luna de acero sale volando en la dirección `ang`, creciendo
   *  y dejando estela. `onMove` recibe su posición cada frame (para golpear lo que cruza). */
  wave(x0: number, y0: number, ang: number, dist: number, ms: number, color: BladeColor,
       onMove: (x: number, y: number) => void): void {
    const g = this.gfx(x0, y0).setRotation(ang).setScale(0.55);
    this.drawCrescent(g, color, 46, 2.1, 16);
    let nextGhost = 0;
    this.scene.tweens.add({
      targets: g, x: x0 + Math.cos(ang) * dist, y: y0 + Math.sin(ang) * dist, scale: 1.35,
      duration: ms, ease: 'Sine.easeOut',
      onUpdate: () => {
        onMove(g.x, g.y);
        const now = this.scene.time.now;
        if (now < nextGhost) return;
        nextGhost = now + 45;
        // Estela: copias que se quedan atrás y se apagan.
        const ghost = this.gfx(g.x, g.y).setRotation(ang).setScale(g.scale).setAlpha(0.4);
        this.poly(ghost, SwordFx.crescent(46, 2.1, 10), PAL[color].glow, 0.8);
        this.scene.tweens.add({ targets: ghost, alpha: 0, scale: g.scale * 0.85, duration: 200, onComplete: () => ghost.destroy() });
      },
      onComplete: () => {
        this.scene.tweens.add({ targets: g, alpha: 0, scale: 1.6, duration: 150, onComplete: () => g.destroy() });
      },
    });
  }

  /** Torbellino: tres hojas de luz giran alrededor del jugador durante `ms`. */
  whirl(ms: number, radiusPx: number, color: BladeColor): void {
    const p = PAL[color];
    this.follow(ms, (g, h, now, t) => {
      const grow = Math.min(1, t * 5);                    // se abre en el primer quinto
      const r = radiusPx * (0.45 + 0.55 * grow);
      const spin = now / 62;
      for (let k = 0; k < 3; k++) {
        this.drawCrescent(g, color, r, 1.5, 15, spin + (k * Math.PI * 2) / 3, 0.5, -h * 0.3);
      }
      // Aro fino por dentro, girando al revés: da sensación de vendaval.
      for (let k = 0; k < 4; k++) {
        this.poly(g, SwordFx.crescent(r * 0.62, 0.9, 4, -spin * 1.4 + (k * Math.PI) / 2, 0.5, -h * 0.3), p.glow, 0.5);
      }
    });
  }

  /** Aro de luz que se abre por el suelo en un punto del mundo. */
  ring(x: number, y: number, radiusPx: number, color: BladeColor, ms = 320): void {
    const p = PAL[color];
    const g = this.gfx(x, y).setScale(0.25);
    g.lineStyle(7, p.glow, 0.55).strokeEllipse(0, 0, radiusPx * 2, radiusPx * 0.84);
    g.lineStyle(2.5, p.core, 1).strokeEllipse(0, 0, radiusPx * 2, radiusPx * 0.84);
    this.scene.tweens.add({ targets: g, scale: 1, alpha: 0, duration: ms, ease: 'Cubic.easeOut', onComplete: () => g.destroy() });
  }

  /** Chispas de metal que saltan de un punto. */
  sparks(x: number, y: number, color: BladeColor, n = 6): void {
    const p = PAL[color];
    for (let i = 0; i < n; i++) {
      const ang = Phaser.Math.FloatBetween(Math.PI, Math.PI * 2);   // hacia arriba
      const d = Phaser.Math.Between(18, 46);
      const g = this.gfx(x, y, color === 'crimson').setRotation(ang);
      this.poly(g, [0, -1.5, 12, 0, 0, 1.5], color === 'crimson' ? p.glow : p.core, 1);
      this.scene.tweens.add({
        targets: g, x: x + Math.cos(ang) * d, y: y + Math.sin(ang) * d * 0.8, alpha: 0,
        duration: Phaser.Math.Between(200, 340), ease: 'Cubic.easeOut', onComplete: () => g.destroy(),
      });
    }
  }

  /** Lluvia de espadas: una espada espectral cae del cielo y se clava en (x, y). */
  fallingSword(x: number, y: number, color: BladeColor, onLand: () => void): void {
    const p = PAL[color];
    const g = this.gfx(x, y - 460).setAlpha(0);
    // Estela de luz por encima.
    g.fillStyle(p.glow, 0.3).fillRect(-2.5, -290, 5, 200);
    // Hoja (punta abajo), halo y núcleo.
    this.poly(g, [0, 4, -9, -16, -8, -76, 8, -76, 9, -16], p.glow, 0.5);
    this.poly(g, [0, 0, -5, -14, -4, -72, 4, -72, 5, -14], p.core, 1);
    // Guarda, empuñadura y pomo.
    g.fillStyle(p.glow, 0.9).fillRect(-14, -78, 28, 6);
    g.fillStyle(p.core, 1).fillRect(-12, -77, 24, 3);
    g.fillStyle(p.core, 0.95).fillRect(-2.5, -94, 5, 16);
    g.fillStyle(p.glow, 1).fillCircle(0, -96, 4);
    this.scene.tweens.add({ targets: g, alpha: 1, duration: 70 });
    this.scene.tweens.add({
      targets: g, y, duration: 210, ease: 'Quad.easeIn',
      onComplete: () => {
        onLand();
        this.ring(x, y, 34, color, 340);
        this.sparks(x, y - 4, color, 5);
        this.scene.tweens.add({ targets: g, alpha: 0, delay: 190, duration: 260, onComplete: () => g.destroy() });
      },
    });
  }

  /** Corte rápido: una línea afilada que aparece de golpe en (x, y) y se apaga. */
  slashMark(x: number, y: number, ang: number, len: number, color: BladeColor, w = 5): void {
    const p = PAL[color];
    const g = this.gfx(x, y, color === 'crimson').setRotation(ang);
    this.poly(g, [-len / 2, 0, 0, -w * 2.2, len / 2, 0, 0, w * 2.2], p.glow, color === 'crimson' ? 0.8 : 0.5);
    this.poly(g, [-len / 2, 0, 0, -w * 0.7, len / 2, 0, 0, w * 0.7], p.core, 1);
    g.setScale(0.1, 1);
    this.scene.tweens.add({ targets: g, scaleX: 1, duration: 60, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: g, alpha: 0, scaleY: 0.3, delay: 70, duration: 190, onComplete: () => g.destroy() });
  }

  /** Corte del juicio (carga): una espada de luz enorme crece sobre la cabeza durante `ms`,
   *  mientras suben motas de luz desde el suelo. */
  judgementCharge(ms: number, color: BladeColor): void {
    const p = PAL[color];
    const motes = Array.from({ length: 12 }, () => ({
      x: Phaser.Math.FloatBetween(-0.7, 0.7), off: Phaser.Math.FloatBetween(0, 0.5), sp: Phaser.Math.FloatBetween(0.8, 1.3),
    }));
    this.follow(ms + 120, (g, h, now, t) => {
      g.setAlpha(1);
      const k = Math.min(1, t * 1.1);
      const len = h * (0.5 + 2.1 * Phaser.Math.Easing.Cubic.Out(k));   // largo de la hoja
      const w = 7 + 9 * k;
      const base = -h * 1.05;                                          // sobre la cabeza
      const flick = 0.85 + 0.15 * Math.sin(now / 28);
      // Hoja apuntando al cielo: halo + núcleo.
      this.poly(g, [0, base - len - 12, -w * 1.9, base - len * 0.82, -w * 1.5, base, w * 1.5, base, w * 1.9, base - len * 0.82], p.glow, 0.42 * flick);
      this.poly(g, [0, base - len, -w, base - len * 0.85, -w * 0.8, base, w * 0.8, base, w, base - len * 0.85], p.core, 0.95 * flick);
      // Guarda.
      g.fillStyle(p.glow, 0.9).fillRect(-w * 2.6, base, w * 5.2, 6);
      g.fillStyle(p.core, 1).fillRect(-w * 2.2, base + 1, w * 4.4, 3);
      // Motas que suben.
      for (const m of motes) {
        const q = ((t * m.sp + m.off) % 1);
        g.fillStyle(p.glow, 0.5 * (1 - q)).fillCircle(m.x * h, -q * h * 1.6, 5);
        g.fillStyle(p.core, 1 - q).fillRect(m.x * h - 2, -q * h * 1.6 - 2, 4, 4);
      }
    });
  }

  /** Corte del juicio (golpe): la hoja de luz cae a lo largo de `ang` desde (x0, y0),
   *  `len` px de largo y `width` px de ancho, con ondas a lo largo del corte. */
  judgementSlash(x0: number, y0: number, ang: number, len: number, width: number, color: BladeColor): void {
    const p = PAL[color];
    const g = this.gfx(x0, y0).setRotation(ang);
    const w = width / 2;
    this.poly(g, [0, -w * 0.6, len * 0.86, -w * 1.25, len + 14, 0, len * 0.86, w * 1.25, 0, w * 0.6], p.glow, 0.5);
    this.poly(g, [0, -w * 0.25, len * 0.88, -w * 0.6, len, 0, len * 0.88, w * 0.6, 0, w * 0.25], p.core, 1);
    g.setScale(0.05, 1.4);
    this.scene.tweens.add({ targets: g, scaleX: 1, scaleY: 1, duration: 90, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: g, scaleY: 0.04, alpha: 0, delay: 170, duration: 380, ease: 'Cubic.easeIn', onComplete: () => g.destroy() });
    // Ondas y chispas a lo largo del corte.
    for (let i = 1; i <= 4; i++) {
      const d = (len * i) / 4.4;
      const x = x0 + Math.cos(ang) * d, y = y0 + Math.sin(ang) * d;
      this.scene.time.delayedCall(40 + i * 45, () => { this.ring(x, y, width * 0.9, color, 420); this.sparks(x, y, color, 4); });
    }
  }

  /** Cinta de arco de `aFrom` a `aTo` (radianes, en el espacio de la elipse) que engorda
   *  hacia `aTo` (el filo que avanza) y es fina en la cola. */
  private ribbon(g: Gfx, color: BladeColor, r: number, aFrom: number, aTo: number, thick: number, sy: number, oy: number): void {
    const p = PAL[color];
    const n = 24;
    const pts = (rad: number, th: number): number[] => {
      const out: number[] = [];
      for (let i = 0; i <= n; i++) {
        const a = aFrom + ((aTo - aFrom) * i) / n;
        out.push(Math.cos(a) * rad, Math.sin(a) * rad * sy + oy);
      }
      for (let i = n; i >= 0; i--) {
        const a = aFrom + ((aTo - aFrom) * i) / n;
        const rr = rad - th * Math.pow(i / n, 0.8);
        out.push(Math.cos(a) * rr, Math.sin(a) * rr * sy + oy);
      }
      return out;
    };
    this.poly(g, pts(r + 5, thick + 10), p.glow, 0.42);
    this.poly(g, pts(r, thick), p.core, 0.95);
  }

  /** Barrido de espada alrededor del jugador: el filo recorre de `ang - span/2` a
   *  `ang + span/2` (ángulo del mundo; `span` = 2π para el giro completo) en `sweepMs`,
   *  dejando un abanico de luz. `onProgress(0..1)` cada frame (para golpear lo que pasa
   *  el filo). */
  sweep(ang: number, span: number, radiusPx: number, sweepMs: number, color: BladeColor,
        onProgress: (k: number) => void): void {
    const sy = 0.55;
    // Ángulo del mundo → parámetro de la elipse aplastada (para que apunte bien en diagonal).
    const phi = Math.atan2(Math.sin(ang) / sy, Math.cos(ang));
    const a0 = phi - span / 2;
    const p = PAL[color];
    const full = span >= Math.PI * 1.9;
    const tail = 260;
    this.follow(sweepMs + tail, (g, h, _now, t) => {
      const el = t * (sweepMs + tail);
      const k = Math.min(1, el / sweepMs);
      const e = 1 - Math.pow(1 - k, 2.2);                       // arranca rápido, frena al final
      onProgress(e);
      const cur = a0 + span * e;
      const oy = -h * 0.3;
      // Abanico tenue de todo lo barrido (el área de daño).
      g.fillStyle(p.glow, 0.14 * (1 - Math.max(0, (el - sweepMs) / tail))).beginPath().moveTo(0, oy);
      for (let i = 0; i <= 24; i++) {
        const a = a0 + ((cur - a0) * i) / 24;
        g.lineTo(Math.cos(a) * radiusPx, Math.sin(a) * radiusPx * sy + oy);
      }
      g.closePath();
      g.fillPath();
      // Estela + filo.
      const trail = full ? Math.PI * 1.1 : span * 0.75;
      this.ribbon(g, color, radiusPx, Math.max(a0, cur - trail), cur, 20, sy, oy);
      // Destello en la punta del filo.
      const tx = Math.cos(cur) * radiusPx * 0.93, ty = Math.sin(cur) * radiusPx * 0.93 * sy + oy;
      g.fillStyle(p.glow, 0.5).fillCircle(tx, ty, 11);
      g.fillStyle(p.core, 1).fillCircle(tx, ty, 4.5);
    });
  }
}
