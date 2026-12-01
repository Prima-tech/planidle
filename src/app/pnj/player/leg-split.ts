import { Direction } from '../interfaces/Direction';

// ── «Atacar andando» ─────────────────────────────────────────────────────────
// LPC no trae esa animación: se COMPONE con la parte de arriba del slash y las piernas
// del walk. Aquí se hace píxel a píxel y una sola vez por textura: sale una textura
// con los 216 frames (4 direcciones × 6 de slash × 9 de paso) ya montados, y el Player
// solo tiene que enseñar el frame que toca.
//
// Qué píxel es pierna lo dice `legsplit-mask.png` (scripts/legsplit/build-mask.cjs): una
// hoja de pantalón + botas, donde el dibujante ya recortó las manos que pasan por delante
// en cada frame. Con eso, para cada pareja (slash, paso):
//   1. la parte de arriba del slash se queda donde está (el arma va sincronizada con ella);
//   2. las piernas del walk se colocan bajo SU cadera (dx) y nunca más arriba de la cintura
//      del slash: si el torso se agacha, tapa el principio del pantalón (no hunde los pies);
//   3. donde el brazo de andar tapaba la cadera se rellena con la pierna del frame de pie.
// Vale para cualquier hoja universal LPC 64×64 de 13 columnas (cuerpos, torso, grebas,
// botas): todas comparten esqueleto. Los píxeles que sobresalen del cuerpo de referencia
// (armadura ancha) toman la etiqueta del píxel de cuerpo más cercano.

export const LEGSPLIT_MASK_KEY = 'legsplit_mask';
export const LEGSPLIT_MASK_URL = 'assets/sprites/player/legsplit-mask.png';

const F = 64;
const PX = F * F;
const COLS = 13;            // columnas de la hoja universal
const WALK_ROW = 8;         // filas 8-11: walk (up, left, down, right)
const SLASH_ROW = 12;       // filas 12-15: slash
const WALK_N = 9;
const SLASH_N = 6;
const OUT_COLS = 18;
const PER_DIR = SLASH_N * WALK_N;
const DIRS: Direction[] = [Direction.UP, Direction.LEFT, Direction.DOWN, Direction.RIGHT];

/** Máscaras de un frame del cuerpo de referencia. */
interface RefFrame {
  leg: Uint8Array;       // pierna (pantalón + bota + su contorno)
  upper: Uint8Array;     // cuerpo que no es pierna (torso, brazos, manos)
  zoneLeg: Uint8Array;   // pierna y lo que queda pegado a ella (armaduras anchas)
  hole: Uint8Array;      // mano por delante de la pierna
  top: number;           // fila de la cintura
  cx: number;            // centro de la cadera
}

interface Built { img: unknown; key: string | null; }

export class LegSplit {

  /** [dirección][0-8 walk, 9-14 slash] */
  private static ref: RefFrame[][] | null = null;
  private static built = new Map<string, Built>();

  /** Frame del compuesto para (dirección, frame de slash, frame de paso). */
  static frame(dir: Direction, slash: number, walk: number): number {
    return DIRS.indexOf(dir) * PER_DIR + slash * WALK_N + walk;
  }

  /** Índice 0-5 si `frameName` es un frame de slash de esa dirección; si no, -1. */
  static slashIndex(dir: Direction, frameName: string | number): number {
    const i = Number(frameName) - (SLASH_ROW + DIRS.indexOf(dir)) * COLS;
    return Number.isInteger(i) && i >= 0 && i < SLASH_N ? i : -1;
  }

  /** Índice 0-8 si `frameName` es un frame de walk de esa dirección; si no, -1. */
  static walkIndex(dir: Direction, frameName: string | number): number {
    const i = Number(frameName) - (WALK_ROW + DIRS.indexOf(dir)) * COLS;
    return Number.isInteger(i) && i >= 0 && i < WALK_N ? i : -1;
  }

  /** Clave de la textura compuesta de `texKey` (la crea la primera vez). `null` si esa
   *  textura no tiene nada en las piernas (cascos) o no es una hoja universal. */
  static get(scene: Phaser.Scene, texKey: string): string | null {
    const tm = scene.textures;
    if (!tm.exists(texKey)) return null;
    const img = tm.get(texKey).getSourceImage();
    const hit = LegSplit.built.get(texKey);
    if (hit && hit.img === img && (hit.key === null || tm.exists(hit.key))) return hit.key;

    const outKey = `legsplit:${texKey}`;
    if (tm.exists(outKey)) tm.remove(outKey);
    let key: string | null = null;
    try {
      key = LegSplit.build(scene, texKey, outKey) ? outKey : null;
    } catch {
      key = null;   // sin lectura de píxeles: el slash normal, sin split
    }
    LegSplit.built.set(texKey, { img, key });
    return key;
  }

/** Deja encargado el compuesto de `texKey` para montarlo sin prisa (uno cada rato), y que
   *  ni el arranque ni equiparse den tirón: cada textura cuesta ~0,1 s. Si el jugador ataca
   *  andando antes de que le toque, get() lo monta en el momento. */
  static warm(scene: Phaser.Scene, texKey: string): void {
    if (!LegSplit.queue.some(q => q.scene === scene && q.texKey === texKey)) LegSplit.queue.push({ scene, texKey });
    if (LegSplit.timer === null) LegSplit.timer = window.setTimeout(LegSplit.drain, 400);
  }

  private static queue: { scene: Phaser.Scene; texKey: string }[] = [];
  private static timer: number | null = null;
  private static drain = (): void => {
    LegSplit.timer = null;
    const job = LegSplit.queue.shift();
    if (!job) return;
    if (job.scene.sys?.isActive()) LegSplit.get(job.scene, job.texKey);
    if (LegSplit.queue.length) LegSplit.timer = window.setTimeout(LegSplit.drain, 150);
  };

  private static pixels(img: CanvasImageSource, sx: number, sy: number, w: number, h: number): Uint32Array {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
    return new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer);
  }

  private static loadRef(scene: Phaser.Scene): RefFrame[][] | null {
    if (LegSplit.ref) return LegSplit.ref;
    if (!scene.textures.exists(LEGSPLIT_MASK_KEY)) return null;
    const W = (WALK_N + SLASH_N) * F;
    const img = scene.textures.get(LEGSPLIT_MASK_KEY).getSourceImage() as CanvasImageSource;
    const d = LegSplit.pixels(img, 0, 0, W, 4 * F);
    const ref: RefFrame[][] = [];
    for (let dir = 0; dir < 4; dir++) {
      ref.push([]);
      for (let c = 0; c < WALK_N + SLASH_N; c++) {
        const leg = new Uint8Array(PX), body = new Uint8Array(PX), pants = new Uint8Array(PX);
        for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
          const v = d[(dir * F + y) * W + c * F + x];        // ABGR (little-endian)
          const i = y * F + x;
          leg[i] = (v & 0xff) > 127 ? 1 : 0;
          body[i] = ((v >>> 8) & 0xff) > 127 ? 1 : 0;
          pants[i] = ((v >>> 16) & 0xff) > 127 ? 1 : 0;
        }
        ref[dir].push(LegSplit.refFrame(leg, body, pants));
      }
    }
    LegSplit.ref = ref;
    return ref;
  }

  private static refFrame(leg: Uint8Array, body: Uint8Array, pants: Uint8Array): RefFrame {
    // Cintura: primera fila con pantalón.
    let top = F;
    for (let y = 0; y < F && top === F; y++) {
      let n = 0;
      for (let x = 0; x < F; x++) n += pants[y * F + x];
      if (n >= 3) top = y;
    }
    // El contorno de la pierna del cuerpo sobresale 1 px del pantalón de referencia.
    const grown = leg.slice();
    for (let y = top; y < F; y++) for (let x = 0; x < F; x++) {
      const i = y * F + x;
      if (leg[i] || !body[i]) continue;
      let near = false;
      for (let ay = -1; ay <= 1 && !near; ay++) for (let ax = -1; ax <= 1; ax++) {
        const X = x + ax, Y = y + ay;
        if (X >= 0 && X < F && Y >= 0 && Y < F && leg[Y * F + X]) { near = true; break; }
      }
      if (near) grown[i] = 1;
    }
    leg = grown;

    // Centro de la cadera: las 4 primeras filas del pantalón.
    let sum = 0, rows = 0;
    for (let y = top; y < Math.min(top + 4, F); y++) {
      let a = F, z = -1;
      for (let x = 0; x < F; x++) if (leg[y * F + x]) { if (x < a) a = x; z = x; }
      if (z >= 0) { sum += (a + z) / 2; rows++; }
    }

    // Zona: cada píxel suelto cerca del cuerpo toma la etiqueta del vecino (3 px).
    let zone = new Uint8Array(PX);                       // 1 pierna · 2 arriba · 0 nada
    for (let i = 0; i < PX; i++) zone[i] = leg[i] ? 1 : body[i] ? 2 : 0;
    for (let it = 0; it < 3; it++) {
      const next = zone.slice();
      for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
        const i = y * F + x;
        if (zone[i]) continue;
        let l = 0, u = 0;
        if (x > 0)     { const v = zone[i - 1]; if (v === 1) l++; else if (v === 2) u++; }
        if (x < F - 1) { const v = zone[i + 1]; if (v === 1) l++; else if (v === 2) u++; }
        if (y > 0)     { const v = zone[i - F]; if (v === 1) l++; else if (v === 2) u++; }
        if (y < F - 1) { const v = zone[i + F]; if (v === 1) l++; else if (v === 2) u++; }
        if (l || u) next[i] = u && u >= l ? 2 : 1;
      }
      zone = next;
    }

    const zoneLeg = new Uint8Array(PX), upper = new Uint8Array(PX), hole = new Uint8Array(PX);
    for (let i = 0; i < PX; i++) {
      zoneLeg[i] = zone[i] === 1 ? 1 : 0;
      upper[i] = body[i] && !leg[i] ? 1 : 0;
    }
    for (let y = top; y < F; y++) {
      let a = F, z = -1;
      for (let x = 0; x < F; x++) if (leg[y * F + x]) { if (x < a) a = x; z = x; }
      for (let x = a; x <= z; x++) if (upper[y * F + x]) hole[y * F + x] = 1;
    }
    return { leg, upper, zoneLeg, hole, top, cx: rows ? sum / rows : F / 2 };
  }

  /** Monta la textura compuesta. `false` si no hay nada que componer. */
  private static build(scene: Phaser.Scene, texKey: string, outKey: string): boolean {
    const ref = LegSplit.loadRef(scene);
    if (!ref) return false;
    const tex = scene.textures.get(texKey);
    const img = tex.getSourceImage() as HTMLImageElement;
    const f0 = tex.get(0);
    const SW = COLS * F, SH = 8 * F;
    if (!f0 || f0.cutWidth !== F || f0.cutHeight !== F) return false;
    if (img.width < SW || img.height < (SLASH_ROW + 4) * F) return false;

    // Filas 8-15 de la hoja (walk y slash), de una vez.
    const src = LegSplit.pixels(img, 0, WALK_ROW * F, SW, SH);
    const OW = OUT_COLS * F, OH = Math.ceil((4 * PER_DIR) / OUT_COLS) * F;
    const out = new Uint32Array(OW * OH);
    const A = 10 << 24;                                  // umbral de alfa (>10)
    let legPixels = 0;

    for (let dir = 0; dir < 4; dir++) {
      const r0 = ref[dir][0];
      const wRow = dir * F, sRow = (4 + dir) * F;        // fila en `src`
      for (let s = 0; s < SLASH_N; s++) {
        const rs = ref[dir][WALK_N + s];
        const sCol = s * F;
        for (let w = 0; w < WALK_N; w++) {
          const rw = ref[dir][w];
          const wCol = w * F;
          const dx = Math.round(rs.cx - rw.cx);
          const dy = Math.min(rs.top - rw.top, 0);
          const idx = dir * PER_DIR + s * WALK_N + w;
          const ox = (idx % OUT_COLS) * F, oy = Math.floor(idx / OUT_COLS) * F;

          for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
            const i = y * F + x;
            const up = src[(sRow + y) * SW + sCol + x];
            const o = (oy + y) * OW + ox + x;
            if ((up >>> 0) > A) {
              if (!rs.zoneLeg[i]) { out[o] = up; continue; }   // parte de arriba del golpe
              legPixels++;                                     // pierna del slash: fuera
            }
            if (rs.upper[i] || y < rs.top) continue;           // la tapa el cuerpo de arriba
            const wx = x - dx, wy = y - dy;
            if (wx < 0 || wx >= F || wy < 0 || wy >= F) continue;
            const j = wy * F + wx;
            const base = (wRow + wy) * SW;
            let p = 0;
            if (rw.zoneLeg[j]) p = src[base + wCol + wx];
            // Brazo de andar por delante de la cadera: la pierna del frame de pie.
            if ((p >>> 0) <= A && rw.upper[j] && r0.leg[j]) p = src[base + wx];
            // Mano por delante de la pierna que se mueve: se estira el píxel de al lado.
            if ((p >>> 0) <= A && rw.hole[j]) {
              for (let k = 1; k < 6 && (p >>> 0) <= A; k++) {
                for (const X of [wx - k, wx + k]) {
                  if (X >= 0 && X < F && rw.leg[wy * F + X]) {
                    const q = src[base + wCol + X];
                    if ((q >>> 0) > A) { p = q; break; }
                  }
                }
              }
            }
            if ((p >>> 0) > A) { out[o] = p; legPixels++; }
          }
        }
      }
    }
    if (!legPixels) return false;      // casco y similares: nada en las piernas

    const ct = scene.textures.createCanvas(outKey, OW, OH);
    if (!ct) return false;
    const data = new ImageData(new Uint8ClampedArray(out.buffer), OW, OH);
    ct.context.putImageData(data, 0, 0);
    for (let idx = 0; idx < 4 * PER_DIR; idx++) {
      ct.add(idx, 0, (idx % OUT_COLS) * F, Math.floor(idx / OUT_COLS) * F, F, F);
    }
    ct.refresh();
    return true;
  }
}
