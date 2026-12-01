// Genera src/assets/sprites/player/legsplit-mask.png: la máscara de PIERNAS que usa
// LegSplit (src/app/pnj/player/leg-split.ts) para componer «atacar andando».
//
// LPC no trae esa animación. Se compone con la parte de arriba del slash y las piernas
// del walk, píxel a píxel. Para saber qué píxel es pierna se usa una hoja de pantalón
// (legs_01) + botas (foot_01): el dibujante ya recortó en ellas las manos que pasan por
// delante, en cada frame. El cuerpo de referencia (guts) da la silueta.
//
// Atlas 960×256: fila = dirección (up, left, down, right); columnas 0-8 walk, 9-14 slash.
// Canales: R = pierna · G = cuerpo · B = pantalón sin botas (para medir la cintura).
// Alfa siempre 255 (con alfa 0 el navegador pierde el RGB al leerlo).
//
//   node scripts/legsplit/build-mask.cjs
const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'src', 'assets', 'sprites', 'player');
const F = 64, COLS = 13, WALK_ROW = 8, SLASH_ROW = 12, WALK_N = 9, SLASH_N = 6;

const load = rel => PNG.sync.read(fs.readFileSync(path.join(ROOT, rel)));
const body = load('character/body/guts.png');
const legs = load('equip/lets_final/legs_01.png');
const foot = load('equip/foot/foot_01.png');
const opaque = (img, frame, x, y) =>
  img.data[(((Math.floor(frame / COLS) * F + y) * img.width) + (frame % COLS) * F + x) * 4 + 3] > 10;

const out = new PNG({ width: (WALK_N + SLASH_N) * F, height: 4 * F });
for (let dir = 0; dir < 4; dir++) {
  for (let c = 0; c < WALK_N + SLASH_N; c++) {
    const frame = c < WALK_N ? (WALK_ROW + dir) * COLS + c : (SLASH_ROW + dir) * COLS + (c - WALK_N);
    for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
      const pants = opaque(legs, frame, x, y);
      const leg = pants || opaque(foot, frame, x, y);
      const i = ((dir * F + y) * out.width + c * F + x) * 4;
      out.data[i] = leg ? 255 : 0;
      out.data[i + 1] = opaque(body, frame, x, y) ? 255 : 0;
      out.data[i + 2] = pants ? 255 : 0;
      out.data[i + 3] = 255;
    }
  }
}
const dest = path.join(ROOT, 'legsplit-mask.png');
fs.writeFileSync(dest, PNG.sync.write(out));
console.log('ok', dest, fs.statSync(dest).size, 'bytes');
