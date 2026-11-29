// Renderiza capas de un mapa de Tiled (.tmx, CSV, mapas infinitos por chunks) a PNG.
// Uso (desde la raíz del repo): node scripts/interiors/tmx-render.cjs <mapa.tmx> <salida.png> [regexCapasIncluidas] [regexExcluidas]
// Imprime bbox (en celdas) y capas; con DUMP=1 vuelca la ocupación de cada capa en ASCII.
const fs = require('fs'), path = require('path');
const { PNG } = require('pngjs');
const [,, file, out, inc, exc] = process.argv;
const dir = path.dirname(file), xml = fs.readFileSync(file, 'utf8');
const T = 16;
const tilesets = [...xml.matchAll(/<tileset firstgid="(\d+)" name="([^"]+)"[^>]*columns="(\d+)">\s*<image source="([^"]+)"/g)]
  .map(m => ({ first: +m[1], name: m[2], cols: +m[3], png: PNG.sync.read(fs.readFileSync(path.join(dir, m[4]))) }));
const layers = [...xml.matchAll(/<layer id="\d+" name="([^"]+)"[^>]*>([\s\S]*?)<\/layer>/g)].map(m => {
  const cells = new Map();
  for (const c of m[2].matchAll(/<chunk x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)">([\s\S]*?)<\/chunk>/g)) {
    const vals = c[5].trim().split(/[\s,]+/).map(Number), w = +c[3];
    vals.forEach((g, i) => { if (g) cells.set(`${+c[1] + i % w},${+c[2] + Math.floor(i / w)}`, g); });
  }
  return { name: m[1], cells };
});
const use = layers.filter(l => (!inc || new RegExp(inc).test(l.name)) && !(exc && new RegExp(exc).test(l.name)));
let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
for (const l of use) for (const k of l.cells.keys()) { const [x, y] = k.split(',').map(Number); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
const W = (x1 - x0 + 1) * T, H = (y1 - y0 + 1) * T, img = new PNG({ width: W, height: H });
for (const l of use) for (const [k, raw] of l.cells) {
  const g = raw & 0x1fffffff, fh = raw & 0x80000000, fv = raw & 0x40000000;
  const ts = tilesets.filter(t => t.first <= g).pop(); const id = g - ts.first;
  const sx = (id % ts.cols) * T, sy = Math.floor(id / ts.cols) * T;
  const [x, y] = k.split(',').map(Number), dx = (x - x0) * T, dy = (y - y0) * T;
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
    const si = ((sy + (fv ? T - 1 - j : j)) * ts.png.width + sx + (fh ? T - 1 - i : i)) * 4, di = ((dy + j) * W + dx + i) * 4;
    const a = ts.png.data[si + 3] / 255; if (!a) continue;
    for (let c = 0; c < 3; c++) img.data[di + c] = ts.png.data[si + c] * a + img.data[di + c] * (1 - a);
    img.data[di + 3] = Math.max(img.data[di + 3], ts.png.data[si + 3]);
  }
}
fs.writeFileSync(out, PNG.sync.write(img));
console.log(JSON.stringify({ bbox: [x0, y0, x1, y1], size: [W, H], layers: layers.map(l => l.name + ':' + l.cells.size) }));
if (process.env.DUMP) for (const l of use) { const xs=[...l.cells.keys()]; console.log(l.name); for (let y=y0;y<=y1;y++){let s='';for(let x=x0;x<=x1;x++)s+=l.cells.has(`${x},${y}`)?'#':'.';console.log(s);} }
