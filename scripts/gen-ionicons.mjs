// Genera src/app/ionicons.generated.ts: registra (addIcons) los iconos de Ionicons que usa
// la app, para que vayan DENTRO del bundle en vez de pedirse uno a uno por red
// (en navegador alguna petición fallaba y ionicons dejaba ese icono vacío hasta recargar).
//
// Busca en src/app cualquier cadena que coincida con un nombre de Ionicons (plantillas
// y TS, incluidos los nombres que vienen de datos: misiones, logros…). Algún falso
// positivo solo añade un icono de más. Un icono nuevo que no esté en la lista sigue
// funcionando (se pide por red como antes); para meterlo: `node scripts/gen-ionicons.mjs`.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const svgDir = path.join(root, 'node_modules/ionicons/dist/ionicons/svg');
const all = new Set(fs.readdirSync(svgDir).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4)));

const used = new Set();
const walk = dir => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|html)$/.test(e.name) && !e.name.endsWith('.generated.ts')) {
      const txt = fs.readFileSync(p, 'utf8');
      for (const m of txt.matchAll(/['"`]([a-z0-9]+(?:-[a-z0-9]+)*)['"`]/g)) if (all.has(m[1])) used.add(m[1]);
    }
  }
};
walk(path.join(root, 'src/app'));

const camel = n => n.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const names = [...used].sort();
const out = `// GENERADO por scripts/gen-ionicons.mjs — no editar a mano.
import { addIcons } from 'ionicons';
import {
${names.map(n => `  ${camel(n)},`).join('\n')}
} from 'ionicons/icons';

/** Registra los ${names.length} iconos de Ionicons que usa la app (van en el bundle, sin peticiones). */
export function registerIonicons(): void {
  addIcons({
${names.map(n => `    '${n}': ${camel(n)},`).join('\n')}
  });
}
`;
fs.writeFileSync(path.join(root, 'src/app/ionicons.generated.ts'), out);
console.log(`ionicons.generated.ts: ${names.length} iconos`);
