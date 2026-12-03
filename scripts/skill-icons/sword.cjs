// Iconos (64×64) de los ataques de espada custom: disco oscuro con aro y un motivo de hojas.
//   node scripts/skill-icons/sword.cjs
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const S = 64, C = 31.5;
const STEEL   = { rim: [18, 26, 44], ring: [170, 200, 230], ringD: [110, 140, 180], bg: [22, 34, 60], bgK: [26, 40, 60], glow: [127, 196, 255], core: [255, 255, 255] };
const CRIMSON = { rim: [48, 10, 10], ring: [235, 90, 70], ringD: [180, 45, 35], bg: [50, 14, 16], bgK: [50, 16, 14], glow: [255, 74, 58], core: [255, 230, 216] };
const GOLD    = { rim: [70, 40, 8], ring: [240, 190, 70], ringD: [215, 150, 30], bg: [58, 30, 12], bgK: [30, 18, 8], glow: [255, 185, 46], core: [255, 246, 200] };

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
      raw(x, y, [pal.bg[0] + pal.bgK[0] * k, pal.bg[1] + pal.bgK[1] * k, pal.bg[2] + pal.bgK[2] * k]);
    }
  }
  const dot = (x, y, r, c, a = 1) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) put(x + i, y + j, c, a); };
  const line = (x0, y0, x1, y1, r, c, a = 1) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (let i = 0; i <= n; i++) dot(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, r, c, a);
  };
  // Corte afilado: línea que engorda en el centro (halo + núcleo).
  const slash = (x0, y0, x1, y1, w = 2) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
    for (const [k, c, a] of [[2.2, pal.glow, 0.45], [1, pal.core, 1]]) {
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, Math.round(w * k * Math.sin(Math.PI * t)), c, a);
      }
    }
  };
  // Media luna: arco que engorda en el centro.
  const crescent = (cx, cy, r, a0, a1, w = 3) => {
    for (const [k, c, a] of [[1.9, pal.glow, 0.45], [1, pal.core, 1]]) {
      for (let t = 0; t <= 1; t += 0.004) {
        const ang = a0 + (a1 - a0) * t;
        dot(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, Math.round(w * k * Math.sin(Math.PI * t)), c, a);
      }
    }
  };
  // Espada recta de (x0,y0) pomo a (x1,y1) punta, con guarda.
  const sword = (x0, y0, x1, y1, w = 1.6) => {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const gx = x0 + ux * len * 0.24, gy = y0 + uy * len * 0.24;          // cruce de la guarda
    line(gx, gy, x1, y1, Math.round(w + 2), pal.glow, 0.45);
    line(x0, y0, gx, gy, 1, pal.ringD);
    line(gx, gy, x1 - ux * 3, y1 - uy * 3, Math.round(w), pal.core);
    line(x1 - ux * 3, y1 - uy * 3, x1, y1, 1, pal.core);
    line(gx - uy * 5, gy + ux * 5, gx + uy * 5, gy - ux * 5, 1, pal.ring);
    dot(x0, y0, 2, pal.ring);
  };
  draw({ dot, line, slash, crescent, sword, pal });
  const dir = path.join(__dirname, '../../src/assets/sprites/skills/sword');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.png'), PNG.sync.write(out));
  console.log('ok', name);
}

// Tajo creciente: media luna grande con dos estelas detrás.
icon('tajo_creciente', STEEL, ({ crescent, pal, line }) => {
  line(12, 26, 24, 26, 1, pal.glow, 0.6); line(10, 34, 22, 34, 1, pal.glow, 0.6); line(14, 42, 24, 42, 1, pal.glow, 0.6);
  crescent(22, 31.5, 22, -1.15, 1.15, 4);
});
// Torbellino de acero: tres medias lunas girando alrededor del centro.
icon('torbellino_acero', STEEL, ({ crescent, dot, pal }) => {
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3 - 0.5; crescent(31.5, 31.5, 17, a, a + 1.7, 3); }
  dot(31.5, 31.5, 3, pal.core);
});
// Lluvia de espadas: tres espadas cayendo.
icon('lluvia_espadas', STEEL, ({ sword }) => {
  sword(18, 10, 18, 40, 1.4); sword(31.5, 14, 31.5, 52, 1.8); sword(45, 10, 45, 40, 1.4);
});
// Mil cortes: abanico de cortes cruzados.
icon('mil_cortes', CRIMSON, ({ slash }) => {
  slash(10, 20, 52, 28, 1.6); slash(12, 44, 50, 16, 1.6); slash(14, 32, 52, 44, 1.6);
  slash(13, 13, 50, 50, 2.6); slash(50, 13, 13, 50, 2.6);
});
// Corte del juicio: espada de luz vertical con resplandor.
icon('corte_juicio', GOLD, ({ sword, dot, line, pal }) => {
  dot(31.5, 28, 15, pal.glow, 0.25); dot(31.5, 28, 9, pal.glow, 0.3);
  for (const x of [16, 47]) line(x, 20, x, 34, 1, pal.glow, 0.6);
  sword(31.5, 54, 31.5, 8, 2.4);
});
// Barrido: abanico de cortes por delante (arco ancho con estela hacia el centro).
icon('barrido_frontal', STEEL, ({ crescent, line, pal }) => {
  for (const a of [-1.0, -0.5, 0, 0.5, 1.0]) line(14, 31.5, 14 + Math.cos(a) * 30, 31.5 + Math.sin(a) * 30, 1, pal.glow, 0.35);
  crescent(14, 31.5, 32, -1.25, 1.25, 4);
  crescent(14, 31.5, 22, -0.9, 0.9, 2);
});
// Tajo circular: un aro de corte completo con la punta brillante.
icon('tajo_circular', STEEL, ({ crescent, dot, pal }) => {
  crescent(31.5, 31.5, 19, -Math.PI * 0.95, Math.PI * 0.95, 4);
  crescent(31.5, 31.5, 12, Math.PI * 0.2, Math.PI * 1.6, 2);
  dot(31.5 - 19, 31.5 - 2, 3, pal.core); dot(31.5, 31.5, 2, pal.glow);
});
