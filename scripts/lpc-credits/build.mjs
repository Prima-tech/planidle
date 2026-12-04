// Genera src/assets/credits/lpc-credits.json a partir del CREDITS.csv del
// Universal LPC Spritesheet Character Generator (copia local en dradis/scripts/.lpc-gen).
// Uso: node scripts/lpc-credits/build.mjs [ruta/CREDITS.csv]
import fs from 'node:fs';
import path from 'node:path';

const csvPath = process.argv[2] ?? 'C:/Users/vlodo/apps/dradis/scripts/.lpc-gen/CREDITS.csv';
const out = path.resolve('src/assets/credits/lpc-credits.json');

// Partes LPC que usa el juego (cuerpos, equipo, armas, herramientas, sombras).
const GROUPS = [
  { key: 'BODIES',  prefixes: ['body/bodies/male', 'body/bodies/muscular'] },
  { key: 'HEADS',   prefixes: ['head/heads/human', 'head/heads/orc', 'eyes/', 'beards/'] },
  { key: 'HAIR',    prefixes: ['hair/'] },
  { key: 'TORSO',   prefixes: ['torso/armour/'] },
  { key: 'LEGS',    prefixes: ['legs/armour/plate', 'legs/pants/'] },
  { key: 'FEET',    prefixes: ['feet/armour/plate', 'feet/boots/'] },
  { key: 'HELMETS', prefixes: ['hat/helmet/'] },
  { key: 'SWORDS',  prefixes: ['weapon/sword/arming', 'weapon/sword/longsword'] },
  { key: 'STAVES',  prefixes: ['weapon/magic/'] },
  { key: 'TOOLS',   prefixes: ['tools/axe', 'tools/pickaxe'] },
  { key: 'SHADOW',  prefixes: ['shadow/'] },
];

function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur.trim()); cur = ''; }
    else if (c === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows;
}

const rows = parseCsv(fs.readFileSync(csvPath, 'utf8')).slice(1).filter(r => r.length >= 5);
const split = s => s.split(',').map(x => x.trim()).filter(x => x && !/^[?]+$/.test(x));
// Mismo autor escrito distinto (mayúsculas, alias): una sola grafía.
const ALIAS = { 'elizawy': 'Eliza Wyatt (ElizaWy)' };
const canon = new Map();
const norm = a => { const k = a.toLowerCase(); if (ALIAS[k]) return ALIAS[k]; if (!canon.has(k)) canon.set(k, a); return canon.get(k); };
const allAuthors = new Map();
const allLicenses = new Set();
const groups = GROUPS.map(g => {
  const authors = new Map(), licenses = new Set(), urls = new Set();
  for (const [file, , a, l, u] of rows) {
    if (!g.prefixes.some(p => file.startsWith(p))) continue;
    split(a).map(norm).forEach(x => { authors.set(x, (authors.get(x) ?? 0) + 1); allAuthors.set(x, (allAuthors.get(x) ?? 0) + 1); });
    split(l).forEach(x => { licenses.add(x); allLicenses.add(x); });
    split(u).filter(x => x.startsWith('http')).forEach(x => urls.add(x));
  }
  return {
    key: g.key,
    authors: [...authors.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]),
    licenses: [...licenses].sort(),
    urls: [...urls].sort(),
  };
});

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({
  generator: 'https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator',
  authors: [...allAuthors.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]),
  licenses: [...allLicenses].sort(),
  groups,
}, null, 1));
console.log(out, groups.map(g => `${g.key}:${g.authors.length}a/${g.urls.length}u`).join(' '), 'total', allAuthors.size);
