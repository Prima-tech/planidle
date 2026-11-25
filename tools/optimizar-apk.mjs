// Aligera las imágenes de la COPIA que va al APK (www/), nunca los originales de src/assets.
// Uso (tras `npx ng build --configuration android`, antes de `npx cap sync android`):
//   node tools/optimizar-apk.mjs [www] [--muestra carpeta]
// 1) Iconos de habilidad (icon_*.png) de más de 256 px → 256 px (en el juego se ven a 72 px CSS como mucho:
//    ~216 px reales en un móvil de alta densidad). Reducción por promedio de área con alfa (sin bordes sucios).
// 2) Todos los PNG: recompresión SIN PÉRDIDA (mismos píxeles, zlib 9 + filtro adaptativo); solo si queda más pequeño.
// --muestra: guarda antes/después de algunos iconos para compararlos.
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createRequire } from 'node:module';

const { PNG } = createRequire(import.meta.url)('pngjs');
const root = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'www';
const mi = process.argv.indexOf('--muestra');
const muestra = mi > 0 ? process.argv[mi + 1] : null;
if (muestra) mkdirSync(muestra, { recursive: true });
const MAX_ICON = 256;

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : p.toLowerCase().endsWith('.png') ? [p] : [];
});

/** Reduce a la mitad (o a 1/k) por promedio de área, ponderando el color por el alfa. */
function shrink(png, k) {
  const w = Math.floor(png.width / k), h = Math.floor(png.height / k), out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const o = ((y * k + j) * png.width + (x * k + i)) * 4, al = png.data[o + 3];
      r += png.data[o] * al; g += png.data[o + 1] * al; b += png.data[o + 2] * al; a += al;
    }
    const o = (y * w + x) * 4, n = k * k;
    out.data[o] = a ? Math.round(r / a) : 0; out.data[o + 1] = a ? Math.round(g / a) : 0;
    out.data[o + 2] = a ? Math.round(b / a) : 0; out.data[o + 3] = Math.round(a / n);
  }
  return out;
}

let antes = 0, despues = 0, iconos = 0, recomp = 0, nm = 0;
for (const f of walk(join(root, 'assets'))) {
  const buf = readFileSync(f);
  antes += buf.length;
  let png;
  try { png = PNG.sync.read(buf); } catch { despues += buf.length; continue; }
  let cambiado = false;
  if (/^icon_.*\.png$/i.test(basename(f)) && Math.max(png.width, png.height) > MAX_ICON) {
    let k = 2;
    while (Math.max(png.width, png.height) / (k * 2) >= MAX_ICON) k *= 2;
    if (muestra && nm < 4) copyFileSync(f, join(muestra, `antes_${basename(f)}`));
    png = shrink(png, k);
    cambiado = true; iconos++;
  }
  const nuevo = PNG.sync.write(png, { deflateLevel: 9, filterType: -1 });
  if (cambiado || nuevo.length < buf.length * 0.98) {
    writeFileSync(f, nuevo); despues += nuevo.length;
    if (!cambiado) recomp++;
    if (cambiado && muestra && nm < 4) { writeFileSync(join(muestra, `despues_${basename(f)}`), nuevo); nm++; }
  } else despues += buf.length;
}
const mb = (n) => (n / 1048576).toFixed(1);
console.log(`PNG: ${mb(antes)} MB → ${mb(despues)} MB · ${iconos} iconos a ${MAX_ICON} px · ${recomp} recomprimidos sin pérdida`);
