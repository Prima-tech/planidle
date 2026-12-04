// Capa «Normal» del MAPA PLANO: mapa RPG pintado con territorios por dificultad
// (diseño D del canvas «Mapa del mundo — estilos RPG»).
//
// - buildRpgTex(): textura estática RW×RH (equirectangular, mismo encuadre que las
//   demás texturas planas) con el suelo pintado (relieve sombreado, playas, bosques,
//   desiertos, roca), mar con degradado de profundidad y espuma, acantilados en las
//   costas que miran al sur, atrezo (árboles, palmeras, montañas) y los territorios de
//   cada mapa teñidos de verde (fácil) a rojo (difícil), sin líneas de borde.
// - drawRpgOverlay(): lo que cambia por frame o depende del estado: camino, pueblos,
//   castillo, marcas de actual/seleccionado, cintas con el nombre y escudos de tier.
//
// Todas las medidas del dibujo están en «unidades de diseño» (las del mockup, a 2× de
// CSS); la textura las escala con RQ y el overlay con la escala de la vista.

export interface RpgPin {
  mapId: string; name: string; home: boolean; locked: boolean;
  /** Sin visitar: no se dibuja, queda bajo la niebla. */
  hidden?: boolean;
  lat: number; lon: number;
}
type Sampler = (lat: number, lon: number, out: number[]) => void;

const PI = Math.PI, TAU = PI * 2;
export const RW = 1536, RH = 768;
/** Téxeles de RW por unidad de diseño (la vista estática muestra ~1,59 u/téxel). */
const RQ = 1 / 1.586;
const TINT = ['#ffe08a', '#7fd860', '#9ad84e', '#c8d040', '#e8c040', '#f0a030', '#f07a2a', '#e8502a', '#d02a2a'];
const INK = '#3c3024';

// ── utilidades ──────────────────────────────────────────────────────────────
function h3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vn(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = h3(xi, yi, z), b = h3(xi + 1, yi, z), c = h3(xi, yi + 1, z), d = h3(xi + 1, yi + 1, z);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number, z: number) => vn(x, y, z) * .5 + vn(x * 2.1, y * 2.1, z + 3) * .3 + vn(x * 4.3, y * 4.3, z + 7) * .2;
const hx = (s: string) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mixc = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const texOf = (lat: number, lon: number): [number, number] => [(lon + PI) / TAU * RW, (PI / 2 - lat) / PI * RH];

/** Curva suave (Catmull-Rom) por los puntos; `seg` = tramo de origen de cada punto. */
function catmull(P: [number, number][], steps: number): { x: number; y: number; seg: number }[] {
  const out: { x: number; y: number; seg: number }[] = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => .5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]), seg: i });
    }
  }
  const l = P[P.length - 1]; out.push({ x: l[0], y: l[1], seg: P.length - 2 });
  return out;
}

// ── piezas (en unidades de diseño, plantadas en (x, y)) ────────────────────
function tree(g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string) {
  g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(x + s * .2, y + s * .15, s * .8, s * .3, 0, 0, TAU); g.fill();
  g.fillStyle = '#2c4a22'; g.fillRect(x - s * .12, y - s * .5, s * .24, s * .6);
  g.beginPath(); g.arc(x, y - s * 1.05, s * .78, 0, TAU); g.fillStyle = col; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#2c4a22'; g.stroke();
  g.beginPath(); g.arc(x - s * .25, y - s * 1.3, s * .3, 0, TAU); g.fillStyle = 'rgba(200,255,150,.5)'; g.fill();
}
function palm(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.strokeStyle = '#8a5a2e'; g.lineWidth = s * .22; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + s * .35, y - s * .8, x + s * .1, y - s * 1.6); g.stroke();
  const tx = x + s * .1, ty = y - s * 1.6; g.fillStyle = '#3e9a3e';
  for (const a of [-2.6, -1.9, -1.2, -.5, .2]) { g.beginPath(); g.ellipse(tx + Math.cos(a) * s * .45, ty + Math.sin(a) * s * .3 + s * .1, s * .55, s * .16, a, 0, TAU); g.fill(); }
}
function mountain(g: CanvasRenderingContext2D, x: number, y: number, s: number, snow: boolean) {
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(x + s * .3, y + 2, s * 1.2, s * .25, 0, 0, TAU); g.fill();
  const top = y - s * 1.5;
  g.beginPath(); g.moveTo(x - s * 1.1, y); g.lineTo(x - s * .05, top); g.lineTo(x + s * .15, y); g.closePath(); g.fillStyle = '#c9b89a'; g.fill();
  g.beginPath(); g.moveTo(x - s * .05, top); g.lineTo(x + s * 1.1, y); g.lineTo(x + s * .15, y); g.closePath(); g.fillStyle = '#8f7d64'; g.fill();
  if (snow) { g.beginPath(); g.moveTo(x - s * .05, top); g.lineTo(x - s * .38, top + s * .45); g.lineTo(x - s * .15, top + s * .38); g.lineTo(x, top + s * .5); g.lineTo(x + s * .32, top + s * .45); g.closePath(); g.fillStyle = '#ffffff'; g.fill(); }
  g.beginPath(); g.moveTo(x - s * 1.1, y); g.lineTo(x - s * .05, top); g.lineTo(x + s * 1.1, y); g.lineWidth = 2; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke();
}
function house(g: CanvasRenderingContext2D, x: number, y: number, s: number, roof: string, wall: string) {
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 3, y + 2, s * 1.1, s * .35, 0, 0, TAU); g.fill();
  g.fillStyle = wall; g.fillRect(x - s * .7, y - s * .9, s * 1.4, s * .9); g.lineWidth = 1.8; g.strokeStyle = INK; g.strokeRect(x - s * .7, y - s * .9, s * 1.4, s * .9);
  g.beginPath(); g.moveTo(x - s * .95, y - s * .85); g.lineTo(x, y - s * 1.7); g.lineTo(x + s * .95, y - s * .85); g.closePath(); g.fillStyle = roof; g.fill(); g.stroke();
  g.fillStyle = '#5a3a22'; g.fillRect(x - s * .15, y - s * .5, s * .3, s * .5);
}
function town(g: CanvasRenderingContext2D, x: number, y: number, s: number, roof: string, wall: string) {
  house(g, x - s * 1.05, y - s * .35, s * .75, roof, wall); house(g, x + s * 1.05, y - s * .25, s * .8, roof, wall); house(g, x, y + s * .2, s, roof, wall);
}
function castle(g: CanvasRenderingContext2D, x: number, y: number, s: number, roof: string) {
  const stone = '#d6d0c4', stoneD = '#a8a092';
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 4, y + 3, s * 2.2, s * .5, 0, 0, TAU); g.fill();
  g.lineWidth = 2; g.strokeStyle = INK; g.lineJoin = 'round';
  const tw = (tx: number, th: number, w: number) => {
    g.fillStyle = stone; g.fillRect(tx - w / 2, y - th, w, th); g.fillStyle = stoneD; g.fillRect(tx + w * .15, y - th, w * .35, th); g.strokeRect(tx - w / 2, y - th, w, th);
    g.beginPath(); g.moveTo(tx - w * .65, y - th); g.lineTo(tx, y - th - w * .9); g.lineTo(tx + w * .65, y - th); g.closePath(); g.fillStyle = roof; g.fill(); g.stroke();
  };
  g.fillStyle = stone; g.fillRect(x - s * 1.6, y - s * 1.1, s * 3.2, s * 1.1); g.strokeRect(x - s * 1.6, y - s * 1.1, s * 3.2, s * 1.1);
  for (let k = -1.6; k < 1.6; k += .4) { g.fillStyle = stone; g.fillRect(x + k * s, y - s * 1.3, s * .22, s * .22); g.strokeRect(x + k * s, y - s * 1.3, s * .22, s * .22); }
  tw(x - s * 1.5, s * 1.9, s * .8); tw(x + s * 1.5, s * 1.9, s * .8); tw(x, s * 2.6, s);
  g.fillStyle = '#3a2a1e'; g.beginPath(); g.moveTo(x - s * .3, y); g.lineTo(x - s * .3, y - s * .5); g.arc(x, y - s * .5, s * .3, PI, 0); g.lineTo(x + s * .3, y); g.fill(); g.stroke();
  const fy = y - s * 3.5; g.beginPath(); g.moveTo(x, fy); g.lineTo(x, fy - s * .9); g.stroke();
  g.beginPath(); g.moveTo(x, fy - s * .9); g.lineTo(x + s * .8, fy - s * .7); g.lineTo(x, fy - s * .5); g.closePath(); g.fillStyle = '#e0423a'; g.fill(); g.lineWidth = 1.4; g.stroke();
}
function ribbon(g: CanvasRenderingContext2D, txt: string, x: number, y: number, dim: boolean) {
  g.font = '25px Metamorphous, Georgia, serif';
  const tw = g.measureText(txt).width + 26, th = 36;
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - tw / 2 + 3, y - th / 2 + 4, tw, th);
  const line = '#5a3a1e';
  for (const s of [-1, 1]) {
    g.fillStyle = dim ? '#b8b0a0' : '#d9b97a'; g.beginPath(); const ex = x + s * (tw / 2 + 10);
    g.moveTo(x + s * (tw / 2 - 6), y - th / 2 + 6); g.lineTo(ex, y - th / 2 + 6); g.lineTo(ex - s * 7, y + 3); g.lineTo(ex, y + th / 2 + 4); g.lineTo(x + s * (tw / 2 - 6), y + th / 2 + 4); g.closePath();
    g.fill(); g.strokeStyle = line; g.lineWidth = 2; g.stroke();
  }
  g.fillStyle = dim ? '#d8d2c4' : '#f3e2b4'; g.fillRect(x - tw / 2, y - th / 2, tw, th); g.strokeStyle = line; g.lineWidth = 2.5; g.strokeRect(x - tw / 2, y - th / 2, tw, th);
  g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x - tw / 2 + 3, y - th / 2 + 3, tw - 6, 2);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = dim ? '#6a645c' : '#4a2c14'; g.fillText(txt, x, y + 2);
}
function shield(g: CanvasRenderingContext2D, x: number, y: number, col: string, txt: string) {
  g.beginPath(); g.moveTo(x - 16, y - 17); g.lineTo(x + 16, y - 17); g.lineTo(x + 16, y + 3);
  g.quadraticCurveTo(x + 16, y + 16, x, y + 23); g.quadraticCurveTo(x - 16, y + 16, x - 16, y + 3); g.closePath();
  g.fillStyle = col; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#3c2414'; g.stroke();
  g.font = '17px Metamorphous, Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#2a160a'; g.fillText(txt, x, y + 1);
}

// ── textura estática ────────────────────────────────────────────────────────
let TEX: HTMLCanvasElement | null = null;
/** Cambia la textura cacheada por la de otro mundo (null = se generará) y devuelve la que había.
 *  Lo usa earth-globe al cambiar de planeta: cada mundo tiene su propio mapa pintado. */
export function swapRpgTex(next: HTMLCanvasElement | null): HTMLCanvasElement | null {
  const prev = TEX;
  TEX = next;
  return prev;
}
/** @param greenRoute el suelo por donde pasa la ruta de los mapas se pinta de pradera aunque el
 *                   terreno de debajo sea desierto (Tierra). En un mundo desértico, false. */
export function buildRpgTex(sample: Sampler, pins: RpgPin[], greenRoute = false): HTMLCanvasElement {
  return TEX ??= drain(rpgTexGen(sample, pins, greenRoute));
}
/** ¿Ya está pintada la textura del mundo activo? */
export const hasRpgTex = () => !!TEX;
/** Guarda la textura del mundo activo si nadie la ha generado entretanto (precalentado). */
export function setRpgTex(c: HTMLCanvasElement): void { TEX ??= c; }

/** Generador que cede (yield) cada poco: lo consume entero buildRpgTex, o a trozos entre
 *  frames el precalentado (prewarmGlobe en earth-globe). */
export type Gen<T> = Generator<void, T, void>;
export function drain<T>(g: Gen<T>): T {
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}

export function* rpgTexGen(sample: Sampler, pins: RpgPin[], greenRoute = false): Gen<HTMLCanvasElement> {
  const W = RW, H = RH, N = W * H, HT = new Float32Array(N), MO = new Float32Array(N), o = [0, 0];
  for (let j = 0; j < H; j++, yield) {
    const lat = PI / 2 - (j + .5) / H * PI;
    for (let i = 0; i < W; i++) { sample(lat, (i + .5) / W * TAU - PI, o); HT[j * W + i] = o[0]; MO[j * W + i] = o[1]; }
  }
  const at = (i: number, j: number) => HT[Math.max(0, Math.min(H - 1, j)) * W + ((i % W) + W) % W];
  // Tipo: 0 mar · 2 playa · 3 pradera · 4 bosque · 5 desierto · 6 roca (como classifyT)
  // Pasillo de la ruta: una franja ancha y difuminada a lo largo del camino y de los pueblos.
  // Dentro, el desierto y la roca pasan a pradera (borde irregular con ruido, no una banda recta).
  let ROUTE: Uint8ClampedArray | null = null;
  if (greenRoute && pins.length > 1) {
    const rc = document.createElement('canvas'); rc.width = W; rc.height = H;
    const rg = rc.getContext('2d')!;
    const RP = pins.map(p => texOf(p.lat, p.lon));
    rg.filter = 'blur(' + Math.round(22 * RQ) + 'px)';
    rg.lineWidth = 150 * RQ; rg.lineCap = 'round'; rg.lineJoin = 'round'; rg.beginPath();
    catmull(RP, 30).forEach((p, i) => i ? rg.lineTo(p.x, p.y) : rg.moveTo(p.x, p.y)); rg.stroke();
    ROUTE = rg.getImageData(0, 0, W, H).data;
    yield;
  }
  const onRoute = (k: number) => !!ROUTE && ROUTE[(k << 2) + 3] / 255 + (fbm((k % W) / 21, Math.floor(k / W) / 21, 9) - .5) * .7 > .5;
  const type = (k: number) => {
    const h = HT[k], m = MO[k];
    const t = h < 0 ? 0 : h < .035 ? 2 : h > .5 ? 6 : m < .45 ? 5 : m > .52 ? 4 : 3;
    // (La ruta levanta el terreno bajo ella, así que ahí suele salir ROCA gris, además de desierto.)
    return (t === 5 || t === 6) && onRoute(k) ? 3 : t;
  };

  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H), d = img.data;
  const SEA_D = hx('#2a6fc4'), SEA = hx('#3f95dc'), SHAL = hx('#62c3e0'), FOAM = [255, 255, 255];
  const COL: Record<number, number[]> = { 2: hx('#f0dc9a'), 3: hx('#86c95a'), 4: hx('#55a142'), 5: hx('#e9cf88'), 6: hx('#b9a98c') };
  const EDGE = hx('#4a3424'), CL_D = hx('#9a6436'), CL = hx('#c48a52'), COAST = hx('#3c3024');
  for (let j = 0; j < H; j++, yield) for (let i = 0; i < W; i++) {
    const k = j * W + i, h = HT[k];
    const gx = (at(i + 1, j) - at(i - 1, j)) / 2, gy = (at(i, j + 1) - at(i, j - 1)) / 2, gl = Math.max(1e-7, Math.hypot(gx, gy));
    const dc = h / gl, n = fbm(i / 38, j / 38, 3) - .5;
    let col: number[];
    if (h < 0) {
      if (dc > -1.6) col = FOAM;
      else if (dc > -2.5) col = mixc(SHAL, FOAM, .5);
      else if (dc > -7.3 && dc < -6.2) col = mixc(SHAL, FOAM, .45);
      else { col = mixc(SHAL, SEA, Math.min(1, -dc / 14)); col = mixc(col, SEA_D, Math.max(0, Math.min(1, -dc / 44) - .3)); col = mixc(col, FOAM, n * .08 + .02); }
    } else if (dc < 1.1) col = COAST;
    else if (dc < 7.5 && gy / gl > .3) {
      col = Math.abs(dc - 7) < .8 ? EDGE : ((i + dc) % 4.4 + 4.4) % 4.4 < .9 ? CL_D : CL;
    } else {
      const s = Math.max(-.35, Math.min(.35, (-gx * .7 - gy * .7) * 164));
      col = mixc(COL[type(k)], s > 0 ? [255, 250, 220] : [40, 50, 60], Math.abs(s) * .9);
      col = mixc(col, [0, 0, 0], n * .18);
    }
    const q = k << 2; d[q] = col[0]; d[q + 1] = col[1]; d[q + 2] = col[2]; d[q + 3] = 255;
  }

  // Territorios: cada téxel de tierra cerca de un mapa se tiñe con el color de su dificultad
  const PT = pins.map(p => texOf(p.lat, p.lon));
  // Sin líneas de borde: entre dos territorios el color pasa de uno a otro con un
  // degradado, y el tinte se desvanece hacia fuera del radio de cada mapa.
  const RAD = 125 * RQ, FADE = 14 * RQ, TC = TINT.map(hx);
  const minX = Math.max(0, Math.floor(Math.min(...PT.map(p => p[0])) - 90)), maxX = Math.min(W - 1, Math.ceil(Math.max(...PT.map(p => p[0])) + 90));
  const minY = Math.max(0, Math.floor(Math.min(...PT.map(p => p[1])) - 90)), maxY = Math.min(H - 1, Math.ceil(Math.max(...PT.map(p => p[1])) + 90));
  for (let j = minY; j <= maxY; j++, yield) for (let i = minX; i <= maxX; i++) {
    const k = j * W + i; if (HT[k] < 0) continue;
    let b1 = -1, d1 = 1e9, b2 = -1, d2 = 1e9;
    PT.forEach((p, q) => {
      const dd = Math.hypot(p[0] - i, (p[1] - j) * 1.3);
      if (dd < d1) { b2 = b1; d2 = d1; b1 = q; d1 = dd; } else if (dd < d2) { b2 = q; d2 = dd; }
    });
    // Con la ruta en verde (Tierra) el tinte de dificultad va muy suave: a .22 ensuciaba la pradera.
    const a = (greenRoute ? .13 : .22) * Math.max(0, Math.min(1, (RAD - d1) / (RAD * .25)));
    if (a <= 0) continue;
    const c1 = TC[Math.min(b1, TC.length - 1)], c2 = b2 >= 0 ? TC[Math.min(b2, TC.length - 1)] : c1;
    const w = .5 + .5 * Math.min(1, (d2 - d1) / FADE), t = mixc(c2, c1, w), q = k << 2;
    d[q] += (t[0] - d[q]) * a; d[q + 1] += (t[1] - d[q + 1]) * a; d[q + 2] += (t[2] - d[q + 2]) * a;
  }
  g.putImageData(img, 0, 0);
  yield;
  // Zonas despejadas (camino y pueblos) para que el atrezo no tape nada
  const busy = document.createElement('canvas'); busy.width = W; busy.height = H;
  const bg = busy.getContext('2d')!;
  bg.lineWidth = 26 * RQ; bg.lineCap = 'round'; bg.lineJoin = 'round'; bg.beginPath();
  catmull(PT, 30).forEach((p, i) => i ? bg.lineTo(p.x, p.y) : bg.moveTo(p.x, p.y)); bg.stroke();
  pins.forEach((p, q) => { bg.beginPath(); bg.arc(PT[q][0], PT[q][1] - 6, (p.home ? 70 : 54) * RQ, 0, TAU); bg.fill(); });
  const BUSY = bg.getImageData(0, 0, W, H).data;
  yield;
  function* scatter(step: number, seed: number, accept: (ty: number, h: number, r: number) => string | null): Gen<[number, number, string, number][]> {
    const out: [number, number, string, number][] = [];
    for (let y = step / 2; y < H; y += step, yield) for (let x = step / 2; x < W; x += step) {
      const xx = Math.round(x + (h3(x, y, seed) - .5) * step * .9), yy = Math.round(y + (h3(y, x, seed + 1) - .5) * step * .9);
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const k = yy * W + xx; if (BUSY[(k << 2) + 3] > 0) continue;
      if (seed === 2 && onRoute(k)) continue;   // sin montañas en el pasillo verde de la ruta
      const r = h3(xx, yy, seed + 2), t = accept(type(k), HT[k], r);
      if (t) out.push([xx, yy, t, r]);
    }
    return out.sort((a, b) => a[1] - b[1]);
  }
  const put = (x: number, y: number, fn: () => void) => { g.save(); g.translate(x, y); g.scale(RQ, RQ); fn(); g.restore(); };
  let n = 0;
  for (const [x, y, t, r] of yield* scatter(8, 1, (ty, _h, r) => ty === 4 && r < .85 ? 'tree' : ty === 3 && r < .12 ? 'tree' : (ty === 2 || ty === 5) && r < .05 ? 'palm' : null)) {
    put(x, y, () => t === 'tree' ? tree(g, 0, 0, 7 + r * 3, r < .5 ? '#4f9e3c' : '#5cae46') : palm(g, 0, 0, 10));
    if (++n % 150 === 0) yield;
  }
  for (const [x, y, , r] of yield* scatter(19, 2, (ty, h, r) => (ty === 6 && r < .9) || (ty === 3 && h > .3 && r < .25) ? 'm' : null)) {
    put(x, y, () => mountain(g, 0, 0, 15 + r * 9, r < .6));
    if (++n % 150 === 0) yield;
  }
  return c;
}

// ── overlay por frame ───────────────────────────────────────────────────────
// Diseño «E + cartel de B» (canvas «Mapa del mundo — pueblos y carteles»): solo se
// dibujan los mapas VISITADOS (pin sin `hidden`), cada uno con su edificio en pixel
// art y una placa con el nombre debajo. Lo no visitado queda bajo NIEBLA; donde el camino entra en ella, un
// sendero punteado que se pierde en ella.

const FONT = '"Pixelify Sans", sans-serif';
const SPRITES: Record<string, HTMLImageElement> = {};
/** Edificio del pueblo (assets/sprites/worldmap). null mientras carga. */
function sprite(name: string): HTMLImageElement | null {
  let im = SPRITES[name];
  if (!im) { im = SPRITES[name] = new Image(); im.src = `assets/sprites/worldmap/${name}.png`; }
  return im.complete && im.naturalWidth ? im : null;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** Placa crema con el nombre bajo el pueblo (dorada en el mapa donde estás). Devuelve su ancho. */
function namePlate(g: CanvasRenderingContext2D, txt: string, y: number, cur: boolean): number {
  g.font = `700 21px ${FONT}`;
  const w = g.measureText(txt).width + 20, h = 28;
  g.save();
  roundRect(g, -w / 2, y, w, h, 3);
  if (cur) {
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#ffe08a'); gr.addColorStop(1, '#e2a94a');
    g.fillStyle = gr; g.shadowColor = 'rgba(255,214,80,.9)'; g.shadowBlur = 10;
  } else g.fillStyle = '#fff0c8';
  g.fill(); g.shadowBlur = 0;
  g.lineWidth = 2; g.strokeStyle = cur ? '#6b3e12' : '#53301c'; g.stroke();
  g.fillStyle = '#3b210f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 0, y + h / 2 + 1);
  g.restore();
  return w;
}

/**
 * @param pins  TODOS los mapas del planeta en orden de ruta; los `hidden` (sin
 *              visitar) no se dibujan: quedan bajo la niebla.
 * @param pos   pin → posición en pantalla (px del canvas)
 * @param R     px de pantalla por unidad de diseño (crece con el zoom)
 */
export function drawRpgOverlay(ctx: CanvasRenderingContext2D, pins: RpgPin[], pos: (p: RpgPin) => [number, number],
                               R: number, currentId: string, selectedId: string | null, t: number,
                               view: { w: number; h: number }): Map<string, { label: LabelRect; shield?: LabelRect }> {
  const labels = new Map<string, { label: LabelRect; shield?: LabelRect }>();
  if (pins.length === 0) return labels;
  const P = pins.map(pos);
  const vis = (i: number) => !!pins[i] && !pins[i].hidden;
  const off = (x: number, y: number, m: number) => x < -m * R || x > view.w + m * R || y < -m * R || y > view.h + m * R;

  // Camino de tierra entre mapas visitados consecutivos (gris si uno está bloqueado)
  const route = P.length > 1 ? catmull(P, 30) : [];
  const segPts = (i: number) => route.filter(p => p.seg === i);
  const strokePts = (pts: { x: number; y: number }[], w: number, col: string, dash?: number[]) => {
    if (pts.length < 2) return;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.setLineDash(dash ?? []); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke();
  };
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 0; i < pins.length - 1; i++) {
    const a = vis(i), b = vis(i + 1);
    if (!a && !b) continue;
    let pts = [...segPts(i), { x: P[i + 1][0], y: P[i + 1][1], seg: i }];
    if (a && b) {
      const lk = pins[i].locked || pins[i + 1].locked;
      strokePts(pts, 11 * R, lk ? '#7a746c' : '#5b3a20');
      strokePts(pts, 7 * R, lk ? '#bdb6aa' : '#d8b072');
      if (!lk) strokePts(pts, 2 * R, 'rgba(255,240,200,.55)', [6 * R, 10 * R]);
    } else {
      // Frontera: sendero punteado desde el mapa visitado que se pierde en la niebla
      if (!a) pts = pts.reverse();
      pts = pts.slice(0, Math.max(2, Math.round(pts.length * .8)));
      strokePts(pts, 5 * R, 'rgba(122,84,50,.75)', [2 * R, 9 * R]);
    }
  }
  ctx.restore();

  // Niebla sobre lo no visitado: manchas blandas en cada mapa oculto y entre vecinos ocultos
  ctx.save();
  const fog = (x: number, y: number, r: number) => {
    if (off(x, y, r + 20)) return;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(240,244,248,.95)'); gr.addColorStop(.55, 'rgba(240,244,248,.8)'); gr.addColorStop(1, 'rgba(240,244,248,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  };
  pins.forEach((p, i) => {
    if (!p.hidden) return;
    const dx = Math.sin(t * .5 + i) * 5 * R, [x, y] = P[i];
    fog(x + dx, y - 6 * R, 82 * R);
    if (i + 1 < pins.length && pins[i + 1].hidden) {
      fog((x + P[i + 1][0]) / 2 + dx, (y + P[i + 1][1]) / 2 - 6 * R, 74 * R);
    }
  });
  ctx.restore();

  const at = (x: number, y: number, fn: () => void) => { ctx.save(); ctx.translate(x, y); ctx.scale(R, R); fn(); ctx.restore(); };
  pins.forEach((p, i) => {
    if (p.hidden) return;
    const [x, y] = P[i];
    if (off(x, y, 90)) return;
    const cur = p.mapId === currentId, sel = !cur && p.mapId === selectedId;
    const tier = p.home ? 0 : +p.mapId.split('-')[1] || 0;
    at(x, y, () => {
      if (cur || sel) {
        ctx.save(); ctx.lineWidth = cur ? 4 : 3; ctx.strokeStyle = cur ? 'rgba(255,214,80,.95)' : '#ffffff';
        ctx.setLineDash([10, 7]); ctx.lineDashOffset = -t * 18;
        ctx.beginPath(); ctx.ellipse(0, 8, p.home ? 46 : 32, p.home ? 15 : 11, 0, 0, TAU); ctx.stroke(); ctx.restore();
      }
      ctx.globalAlpha = p.locked ? .6 : 1;
      // Edificio: gremio en Asgard; cabaña / casita alternas en los mapas
      const im = sprite(p.home ? 'guild' : tier % 2 ? 'cabin' : 'cottage');
      const sw = p.home ? 60 : 44;
      let top = p.home ? -44 : -32;
      if (im) {
        const sh = sw * im.naturalHeight / im.naturalWidth; top = 10 - sh;
        ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(im, -sw / 2, top, sw, sh); ctx.restore();
      } else if (p.home) castle(ctx, 0, 6, 11, '#4f78c8');
      else town(ctx, 0, 4, 9, '#d4503c', '#f4ead2');
      // Placa con el nombre debajo
      const pw = namePlate(ctx, p.name, 14, cur);
      ctx.globalAlpha = 1;
      const hit: { label: LabelRect; shield?: LabelRect } = {
        label: { x, y: y + 28 * R, w: pw * R, h: 28 * R },
        shield: { x, y: y + (top + 10) / 2 * R, w: sw * R, h: (10 - top) * R },   // el edificio también es tocable
      };
      labels.set(p.mapId, hit);
    });
  });

  return labels;
}

/** Rectángulo (centro + tamaño, px de pantalla) del nombre de un mapa. */
export interface LabelRect { x: number; y: number; w: number; h: number; }
