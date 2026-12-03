// Monedas en más metales (propuesta): recolorea coin.png a cada metal y hace una hoja de muestra.
// Uso: node gentiers.cjs <outDir>  → coin_<metal>.png (80×16) + tiers_preview.png
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');
const out = path.resolve(process.argv[2] || '.');
fs.mkdirSync(out, { recursive: true });
let buf = fs.readFileSync(path.resolve(__dirname, '../../src/assets/sprites/resources/coin.png'));
buf = buf.subarray(0, buf.indexOf(Buffer.from('IEND')) + 8);
const GOLD = { hi: '255,255,255', light: '255,255,0', mid: '255,159,0', dark: '204,127,0' };
const METALS = [
  ['cobre',      [255, 214, 180], [240, 150, 96],  [196, 98, 52],  [132, 58, 30]],
  ['bronce',     [255, 232, 186], [214, 172, 98],  [158, 114, 54], [102, 70, 32]],
  ['hierro',     [232, 232, 236], [158, 160, 168], [108, 110, 120],[68, 70, 80]],
  ['plata',      [255, 255, 255], [226, 234, 242], [168, 178, 192],[112, 120, 136]],
  ['oro',        null],
  ['platino',    [255, 255, 255], [214, 246, 240], [150, 208, 200],[78, 132, 128]],
  ['esmeralda',  [220, 255, 224], [110, 222, 132], [40, 160, 82],  [20, 100, 52]],
  ['zafiro',     [222, 240, 255], [112, 182, 255], [52, 112, 222], [28, 62, 150]],
  ['amatista',   [246, 222, 255], [198, 132, 242], [140, 72, 202], [86, 38, 142]],
  ['rubí',       [255, 222, 222], [250, 104, 104], [202, 42, 54],  [130, 20, 32]],
  ['obsidiana',  [190, 178, 236], [96, 84, 130],   [58, 50, 86],   [34, 28, 54]],
];
const sheets = METALS.map(([name, hi, light, mid, dark]) => {
  const png = PNG.sync.read(buf);
  if (hi) {
    const pal = { hi, light, mid, dark }, d = png.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const role = Object.keys(GOLD).find(r => GOLD[r] === `${d[i]},${d[i + 1]},${d[i + 2]}`);
      if (role) [d[i], d[i + 1], d[i + 2]] = pal[role];
    }
  }
  fs.writeFileSync(path.join(out, `coin_${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.png`), PNG.sync.write(png));
  return png;
});
// muestra: una fila por metal (frames 0,1,2,3) en fondo de madera, ×6
const S = 6, cols = 4, pad = 4, cellW = 16 * S + pad * 2, rowH = 16 * S + pad * 2, half = Math.ceil(sheets.length / 2);
const W = cellW * cols * 2 + 40, H = rowH * half;
const o = new PNG({ width: W, height: H });
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const g = ((y >> 3) % 2) ? 0 : 6; o.data.set([110 + g, 84 + g, 60 + g, 255], i); }
sheets.forEach((p, n) => {
  const ox = n < half ? 0 : cellW * cols + 40, oy = (n % half) * rowH;
  for (let f = 0; f < cols; f++) for (let y = 0; y < 16 * S; y++) for (let x = 0; x < 16 * S; x++) {
    const si = ((y / S | 0) * 80 + f * 16 + (x / S | 0)) * 4; if (!p.data[si + 3]) continue;
    const di = ((oy + pad + y) * W + ox + f * cellW + pad + x) * 4; o.data.set(p.data.subarray(si, si + 4), di);
  }
});
fs.writeFileSync(path.join(out, 'tiers_preview.png'), PNG.sync.write(o));
console.log(path.join(out, 'tiers_preview.png'));
