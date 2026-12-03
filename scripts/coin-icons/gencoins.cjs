// Genera coin_copper.png y coin_silver.png (tira 80×16, 5 frames) recoloreando la
// moneda de oro (src/assets/sprites/resources/coin.png). Uso: node gencoins.cjs
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const dir = path.resolve(__dirname, '../../src/assets/sprites/resources');
let buf = fs.readFileSync(path.join(dir, 'coin.png'));
buf = buf.subarray(0, buf.indexOf(Buffer.from('IEND')) + 8);   // el PNG trae basura tras IEND

// paleta del oro → paleta de cada metal
const GOLD = { hi: '255,255,255', light: '255,255,0', mid: '255,159,0', dark: '204,127,0' };
const METALS = {
  copper: { hi: [255, 214, 180], light: [240, 150, 96], mid: [196, 98, 52], dark: [132, 58, 30] },
  silver: { hi: [255, 255, 255], light: [226, 234, 242], mid: [168, 178, 192], dark: [112, 120, 136] },
};

for (const [name, pal] of Object.entries(METALS)) {
  const png = PNG.sync.read(buf);
  const d = png.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const k = `${d[i]},${d[i + 1]},${d[i + 2]}`;
    const role = Object.keys(GOLD).find(r => GOLD[r] === k);
    if (!role) continue;   // contorno oscuro: igual
    [d[i], d[i + 1], d[i + 2]] = pal[role];
  }
  fs.writeFileSync(path.join(dir, `coin_${name}.png`), PNG.sync.write(png));
  console.log('ok', name);
}
