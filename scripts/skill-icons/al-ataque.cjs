// Icono de la habilidad «¡Al ataque!» (64×64): dos espadas doradas cruzadas sobre el
// mismo disco morado con aro dorado de «Bendición de reyes».
//   node scripts/skill-icons/al-ataque.cjs
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const S = 64, C = 31.5;
const out = new PNG({ width: S, height: S });
const put = (x, y, c) => {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= S || y >= S) return;
  const i = (y * S + x) * 4;
  out.data[i] = c[0]; out.data[i + 1] = c[1]; out.data[i + 2] = c[2]; out.data[i + 3] = 255;
};

const RIM = [90, 50, 10], GOLD = [230, 180, 60], GOLD_D = [220, 150, 30], GOLD_L = [255, 232, 150];
const STEEL = [226, 230, 238], STEEL_D = [150, 158, 176], DARK = [38, 16, 58];

// Disco: aro oscuro, aro dorado y fondo morado con un punto de luz arriba.
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const d = Math.hypot(x - C, y - C);
  if (d > 31) continue;
  if (d > 29.5) put(x, y, RIM);
  else if (d > 26.5) put(x, y, y < C ? GOLD : GOLD_D);
  else if (d > 25.5) put(x, y, RIM);
  else {
    const k = Math.max(0, 1 - Math.hypot(x - C, y - 20) / 30);
    put(x, y, [70 + 26 * k, 30 + 16 * k, 106 + 28 * k]);
  }
}

// Una espada de (x0, y0) [pomo] a (x1, y1) [punta]: contorno, hoja con filo claro,
// guarda y empuñadura.
function sword(x0, y0, x1, y1) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len, nx = -uy, ny = ux;
  const pts = [];
  for (let t = 0; t <= len; t += 0.5) {
    const blade = t > len * 0.30;
    const half = blade ? Math.max(0.6, 2.2 * Math.min(1, (len - t) / 5)) : 1.2;
    for (let w = -half - 1; w <= half + 1; w += 0.5) {
      const edge = Math.abs(w) > half;
      const col = edge ? DARK : blade ? (w < 0 ? STEEL : STEEL_D) : GOLD_D;
      pts.push([x0 + ux * t + nx * w, y0 + uy * t + ny * w, col, edge]);
    }
  }
  // Guarda (perpendicular) y pomo.
  const gx = x0 + ux * len * 0.30, gy = y0 + uy * len * 0.30;
  for (let w = -6.5; w <= 6.5; w += 0.5) for (let t = -1.8; t <= 1.8; t += 0.5) {
    const edge = Math.abs(w) > 5.5 || Math.abs(t) > 1;
    pts.push([gx + nx * w + ux * t, gy + ny * w + uy * t, edge ? DARK : (t < 0 ? GOLD_L : GOLD), edge]);
  }
  for (let a = 0; a < Math.PI * 2; a += 0.2) for (let r = 0; r <= 2.6; r += 0.5) {
    pts.push([x0 + Math.cos(a) * r, y0 + Math.sin(a) * r, r > 1.7 ? DARK : GOLD, r > 1.7]);
  }
  for (const p of pts) if (p[3]) put(p[0], p[1], p[2]);     // primero el contorno
  for (const p of pts) if (!p[3]) put(p[0], p[1], p[2]);    // luego el relleno
}
sword(15, 49, 46, 14);
sword(48, 49, 17, 14);

// Destellos.
for (const [x, y] of [[32, 9], [10, 30], [53, 30]]) {
  put(x, y, GOLD_L); put(x - 1, y, GOLD_L); put(x + 1, y, GOLD_L); put(x, y - 1, GOLD_L); put(x, y + 1, GOLD_L);
}

const dir = path.join(__dirname, '..', '..', 'src', 'assets', 'sprites', 'skills', 'al_ataque');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'icon.png'), PNG.sync.write(out));
console.log('ok', path.join(dir, 'icon.png'));
