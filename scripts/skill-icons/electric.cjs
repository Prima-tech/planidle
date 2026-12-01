// Iconos (64×64) de los ataques eléctricos custom: disco azul noche con aro y un motivo de rayos.
//   node scripts/skill-icons/electric.cjs
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const S = 64, C = 31.5;
const BLUE = { rim: [16, 28, 60], ring: [70, 150, 240], ringD: [40, 100, 200], glow: [63, 160, 255], core: [244, 251, 255] };
const GOLD = { rim: [70, 40, 8], ring: [240, 190, 70], ringD: [215, 150, 30], glow: [255, 185, 46], core: [255, 246, 200] };

function icon(name, pal, draw) {
  const out = new PNG({ width: S, height: S });
  const put = (x, y, c, a = 1) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    if (Math.hypot(x - C, y - C) > 25.5) return;      // solo dentro del disco
    const i = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) out.data[i + k] = Math.round(out.data[i + k] * (1 - a) + c[k] * a);
    out.data[i + 3] = 255;
  };
  const raw = (x, y, c) => { const i = (y * S + x) * 4; out.data[i] = c[0]; out.data[i + 1] = c[1]; out.data[i + 2] = c[2]; out.data[i + 3] = 255; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - C, y - C);
    if (d > 31) continue;
    if (d > 29.5) raw(x, y, pal.rim);
    else if (d > 26.5) raw(x, y, y < C ? pal.ring : pal.ringD);
    else if (d > 25.5) raw(x, y, pal.rim);
    else {
      const k = Math.max(0, 1 - Math.hypot(x - C, y - 22) / 30);
      raw(x, y, pal === GOLD ? [58 + 30 * k, 30 + 18 * k, 12 + 8 * k] : [14 + 14 * k, 24 + 26 * k, 58 + 50 * k]);
    }
  }
  const dot = (x, y, r, c, a = 1) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) put(x + i, y + j, c, a); };
  const line = (x0, y0, x1, y1, r, c, a = 1) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let i = 0; i <= n; i++) dot(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, r, c, a);
  };
  // Rayo en zigzag: halo ancho + núcleo claro.
  const bolt = (pts, w = 1.6) => {
    for (let i = 0; i < pts.length - 1; i++) line(...pts[i], ...pts[i + 1], w + 2.2, pal.glow, 0.5);
    for (let i = 0; i < pts.length - 1; i++) line(...pts[i], ...pts[i + 1], w, pal.core);
  };
  const ring = (cx, cy, rx, ry, w = 1) => {
    for (let a = 0; a < Math.PI * 2; a += 0.02) { dot(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, w + 1.4, pal.glow, 0.35); }
    for (let a = 0; a < Math.PI * 2; a += 0.02) { dot(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, w, pal.core); }
  };
  draw({ bolt, ring, dot, line, pal });
  const dir = path.join(__dirname, '../../src/assets/sprites/skills/electric');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.png'), PNG.sync.write(out));
  console.log('ok', name);
}

const BIG = [[38, 9], [24, 30], [34, 31], [22, 54]];

// G · Sobrecarga: rayo central con aros que suben por el cuerpo.
icon('sobrecarga', BLUE, ({ bolt, ring }) => { ring(31.5, 44, 15, 5); ring(31.5, 31, 18, 6); ring(31.5, 18, 13, 4.5); bolt(BIG, 2); });
// L · Furia dorada: lo mismo en dorado.
icon('furia_dorada', GOLD, ({ bolt, ring }) => { ring(31.5, 44, 15, 5); ring(31.5, 18, 13, 4.5); bolt(BIG, 2.4); });
// H · Cadena de rayos: tres puntos unidos por rayos.
icon('cadena_rayos', BLUE, ({ bolt, dot, pal }) => {
  bolt([[14, 44], [22, 34], [20, 28], [30, 18]]); bolt([[30, 18], [38, 26], [36, 32], [48, 40]]); bolt([[30, 18], [40, 14], [44, 18], [52, 14]], 1.2);
  for (const [x, y] of [[14, 44], [30, 18], [48, 40]]) { dot(x, y, 5, pal.glow, 0.6); dot(x, y, 3, pal.core); }
});
// I · Nova eléctrica: estrella de 8 puntas que estalla.
icon('nova_electrica', BLUE, ({ line, dot, pal }) => {
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * 2 * i / 8, r = i % 2 ? 15 : 22;
    line(31.5, 31.5, 31.5 + Math.cos(a) * r, 31.5 + Math.sin(a) * r, 2.6, pal.glow, 0.5);
    line(31.5, 31.5, 31.5 + Math.cos(a) * r, 31.5 + Math.sin(a) * r, 1.1, pal.core);
  }
  dot(31.5, 31.5, 7, pal.glow, 0.7); dot(31.5, 31.5, 4, pal.core);
});
// K · Descarga cargada: bola de energía con onda alrededor y rayitos.
icon('descarga_cargada', BLUE, ({ bolt, ring, dot, pal }) => {
  ring(31.5, 31.5, 21, 21, 1.2);
  dot(31.5, 31.5, 11, pal.glow, 0.6); dot(31.5, 31.5, 7, pal.core);
  bolt([[31, 20], [28, 14], [33, 11], [30, 7]], 1); bolt([[42, 34], [47, 37], [46, 42], [52, 44]], 1); bolt([[21, 36], [16, 40], [18, 45], [12, 47]], 1);
});
