#!/usr/bin/env node
/**
 * lpc-head — genera una hoja LPC universal completa (832×3456, 13×54 frames de 64×64)
 * para una pieza de CABEZA (casco, sombrero, corona, capucha…) a partir de solo
 * 4 dibujos: arriba, izquierda, abajo, derecha.
 *
 * En LPC una pieza de cabeza es casi siempre el mismo dibujo desplazado según dónde
 * está la cabeza en cada frame. head-offsets.json guarda, para cada frame, qué vista
 * usar y cuánto desplazarla (dx, dy) respecto al frame de reposo.
 *
 * Uso:
 *   node scripts/lpc-head/lpc-head.cjs build  <vistas.png> <salida.png>
 *       vistas.png = tira de 256×64: [arriba | izquierda | abajo | derecha], cada vista
 *       dibujada en su frame de 64×64 en la MISMA posición que la cabeza en reposo
 *       (filas 22-25, columna 0 de la hoja del cuerpo).
 *   node scripts/lpc-head/lpc-head.cjs views  <hoja.png> <vistas.png>
 *       Extrae las 4 vistas de reposo de una hoja LPC existente (sirve de plantilla).
 *   node scripts/lpc-head/lpc-head.cjs check  <original.png> <generada.png>
 *       Compara dos hojas frame a frame (% de píxeles iguales) en las filas que usa el juego.
 *   node scripts/lpc-head/lpc-head.cjs offsets <hoja1.png> [hoja2.png …]
 *       Recalcula head-offsets.json a partir de cascos LPC existentes (voto por mayoría).
 *   node scripts/lpc-head/lpc-head.cjs preview <cuerpo.png> <pieza.png> <salida.png>
 *       Tira ampliada ×4 con cuerpo+pieza en reposo, andar y tajo (4 direcciones).
 *
 * Frames sin traducción posible (p.ej. hurt tumbado) quedan vacíos: ver "manual" en el JSON.
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require(path.join(__dirname, '../../node_modules/pngjs'));

const F = 64, COLS = 13, ROWS = 54;
const VIEWS = ['up', 'left', 'down', 'right'];
const IDLE_ROW = { up: 22, left: 23, down: 24, right: 25 };
const OFFSETS_FILE = path.join(__dirname, 'head-offsets.json');
// Filas que usan las capas de equipo del juego (equip-layer-registry): andar, tajo, reposo.
const GAME_ROWS = [8, 9, 10, 11, 12, 13, 14, 15, 22, 23, 24, 25];

const load = f => PNG.sync.read(fs.readFileSync(f));
const save = (f, p) => { fs.mkdirSync(path.dirname(path.resolve(f)), { recursive: true }); fs.writeFileSync(f, PNG.sync.write(p)); };

function getFrame(p, r, c) {
  const a = new Uint8Array(F * F * 4);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const s = ((r * F + y) * p.width + c * F + x) * 4, d = (y * F + x) * 4;
    a[d] = p.data[s]; a[d + 1] = p.data[s + 1]; a[d + 2] = p.data[s + 2]; a[d + 3] = p.data[s + 3];
  }
  return a;
}
function isEmpty(a) { for (let i = 3; i < a.length; i += 4) if (a[i]) return false; return true; }
function blit(dst, src, r, c, dx = 0, dy = 0) {
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const sx = x - dx, sy = y - dy;
    if (sx < 0 || sy < 0 || sx >= F || sy >= F) continue;
    const s = (sy * F + sx) * 4; const a = src[s + 3]; if (!a) continue;
    const d = ((r * F + y) * dst.width + c * F + x) * 4;
    const da = dst.data[d + 3] / 255, sa = a / 255, oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) dst.data[d + k] = Math.round((src[s + k] * sa + dst.data[d + k] * da * (1 - sa)) / oa);
    dst.data[d + 3] = Math.round(oa * 255);
  }
}
function match(ref, fr, dx, dy) {
  let uni = 0, ok = 0;
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const sx = x - dx, sy = y - dy; let ra = 0, ri = -1;
    if (sx >= 0 && sy >= 0 && sx < F && sy < F) { ri = (sy * F + sx) * 4; ra = ref[ri + 3]; }
    const fi = (y * F + x) * 4, fa = fr[fi + 3];
    if (!ra && !fa) continue; uni++;
    if (ra && fa && ref[ri] === fr[fi] && ref[ri + 1] === fr[fi + 1] && ref[ri + 2] === fr[fi + 2]) ok++;
  }
  return uni ? ok / uni : 1;
}
function readViews(file) {
  const p = load(file);
  if (p.width !== 4 * F || p.height !== F) throw new Error(`${file}: se esperaba una tira de 256×64, es ${p.width}×${p.height}`);
  const v = {}; VIEWS.forEach((name, i) => { v[name] = getFrame(p, 0, i); }); return v;
}

const cmd = {
  views(sheet, out) {
    const p = load(sheet), o = new PNG({ width: 4 * F, height: F });
    VIEWS.forEach((v, i) => blit(o, getFrame(p, IDLE_ROW[v], 0), 0, i));
    save(out, o); console.log(`vistas → ${out}`);
  },

  offsets(...sheets) {
    const votes = [];
    for (const f of sheets) {
      const p = load(f); const refs = {}; for (const v of VIEWS) refs[v] = getFrame(p, IDLE_ROW[v], 0);
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const fr = getFrame(p, r, c); const k = r * COLS + c; votes[k] ??= [];
        if (isEmpty(fr)) { votes[k].push('empty'); continue; }
        let best = { s: -1 };
        for (const v of VIEWS) for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) {
          const s = match(refs[v], fr, dx, dy); if (s > best.s) best = { s, v, dx, dy };
        }
        votes[k].push(best.s < 0.5 ? 'manual' : `${best.v},${best.dx},${best.dy}`);
      }
      console.log(`analizada ${f}`);
    }
    const table = [];
    for (let r = 0; r < ROWS; r++) { const row = []; for (let c = 0; c < COLS; c++) {
      const vs = votes[r * COLS + c]; const count = {}; vs.forEach(v => count[v] = (count[v] || 0) + 1);
      const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
      if (top === 'empty') row.push(null);
      else if (top === 'manual') row.push('manual');
      else { const [v, dx, dy] = top.split(','); row.push([v, +dx, +dy]); }
    } table.push(row); }
    fs.writeFileSync(OFFSETS_FILE, '[\n' + table.map(r => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n');
    console.log(`→ ${OFFSETS_FILE}`);
  },

  build(viewsFile, out) {
    const views = readViews(viewsFile); const table = JSON.parse(fs.readFileSync(OFFSETS_FILE, 'utf8'));
    const o = new PNG({ width: COLS * F, height: ROWS * F }); let n = 0, manual = 0;
    table.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell) return; if (cell === 'manual') { manual++; return; }
      const [v, dx, dy] = cell; blit(o, views[v], r, c, dx, dy); n++;
    }));
    save(out, o); console.log(`${n} frames generados → ${out}` + (manual ? ` (${manual} frames "manual" vacíos, solo en filas que el juego no usa)` : ''));
  },

  check(a, b) {
    const A = load(a), B = load(b); let worst = 1, sum = 0, n = 0;
    for (const r of GAME_ROWS) for (let c = 0; c < COLS; c++) {
      const fa = getFrame(A, r, c), fb = getFrame(B, r, c); if (isEmpty(fa) && isEmpty(fb)) continue;
      const s = match(fa, fb, 0, 0); worst = Math.min(worst, s); sum += s; n++;
      if (s < 0.9) console.log(`  fila ${r} col ${c}: ${(s * 100).toFixed(0)}%`);
    }
    console.log(`${n} frames del juego · media ${(sum / n * 100).toFixed(1)}% · peor ${(worst * 100).toFixed(1)}%`);
  },

  preview(body, piece, out) {
    const B = load(body), P = load(piece), SC = 4;
    const seq = [[24, 0], [23, 0], [22, 0], [25, 0], ...[10, 9, 8, 11].flatMap(r => [1, 3, 5, 7].map(c => [r, c])), ...[14, 13, 12, 15].flatMap(r => [1, 3, 5].map(c => [r, c]))];
    const PER = 8, CELL = F * SC;
    const o = new PNG({ width: PER * CELL, height: Math.ceil(seq.length / PER) * CELL });
    seq.forEach(([r, c], i) => {
      const t = new PNG({ width: F, height: F }); blit(t, getFrame(B, r, c), 0, 0); blit(t, getFrame(P, r, c), 0, 0);
      const ox = (i % PER) * CELL, oy = Math.floor(i / PER) * CELL;
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const s = ((y / SC | 0) * F + (x / SC | 0)) * 4, d = ((oy + y) * o.width + ox + x) * 4, a = t.data[s + 3] / 255;
        const bg = ((x >> 4) + (y >> 4)) & 1 ? 74 : 86;
        for (let k = 0; k < 3; k++) o.data[d + k] = Math.round(t.data[s + k] * a + bg * (1 - a)); o.data[d + 3] = 255;
      }
    });
    save(out, o); console.log(`preview → ${out}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!cmd[name]) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); process.exit(1); }
cmd[name](...args);
