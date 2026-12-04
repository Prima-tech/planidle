// El CLARO de Asgard: el personaje empieza en un claro rodeado de bosque. Tres anillos de
// árboles lo cierran (de dentro afuera: tier 1, 2 y 3), salvo por la DERECHA, por donde sale
// el camino de tierra hasta el portal de 1-1. Los árboles se talan como los del mapa (energía,
// nivel de Tala, XP, madera de su tier) pero NO vuelven a crecer: al talarlo, el flag de
// personaje `asgard.grove.<i>` lo quita para siempre y el hueco queda libre para construir.
//
// Los anillos NO están pintados en dradis: los calcula este módulo (siempre igual, sin azar),
// y gamescene los planta al entrar en Asgard. Cada árbol bloquea un tramo seguido del anillo
// (su «tronco»), así el anillo cierra de verdad: solo se sale talando… o por el camino.
// OJO: el índice de cada árbol es su flag. Si se cambia la geometría de aquí, los árboles
// talados de las partidas guardadas pasan a ser otros.

/** Centro y radios del claro, en casillas del mapa completo de Asgard (200×150). Cabe dentro
 *  Mordekai (98,67), el banco de Italien (95,67), el portal del Modo Mundo (100,59), el
 *  capataz (98,80) y el corral (99-108 × 81-87). Por arriba lo cierra el castillo. */
export const GROVE_CLEARING = { cx: 100, cy: 69, rx: 15, ry: 19 };

/** Camino de la derecha (sin árboles): de junto a Mordekai al portal de 1-1 (147,74). */
export const GROVE_PATH = { from: { x: 104, y: 69 }, to: { x: 147, y: 74 }, halfWidth: 3 };

export interface GroveRing {
  tier: number;
  /** Dibujo del árbol (clave de textura sin «mapobj:»; su tier sale de TREE_SPECIES). */
  texture: string;
  /** Casillas que se aleja este anillo del borde del claro. */
  offset: number;
  /** Casillas de anillo que bloquea cada árbol (= separación entre árboles). */
  trunk: number;
  /** Tamaño del dibujo en casillas (el mismo que le da dradis en el mapa). */
  w: number;
  h: number;
}

/** Cada tier es una banda de bosque espeso: varias filas de árboles pegadas, sin claros
 *  entre bandas (el usuario lo quiso «más denso» que una fila por tier). */
const T1 = (offset: number): GroveRing => ({ tier: 1, texture: 'grasslands/Tree5', offset, trunk: 2, w: 4, h: 4 });
const T2 = (offset: number): GroveRing => ({ tier: 2, texture: 'grasslands/Tree2', offset, trunk: 3, w: 8, h: 8 });
const T3 = (offset: number): GroveRing => ({ tier: 3, texture: 'grasslands/Tree1', offset, trunk: 3, w: 8, h: 8 });
export const GROVE_RINGS: GroveRing[] = [
  T1(2), T1(4), T1(6),
  T2(8), T2(11), T2(14),
  T3(17), T3(20), T3(23),
];

/** Interior del núcleo (dentro de su muro), en casillas del mapa completo. */
const CORE_INSIDE = { x0: 51, y0: 38, x1: 148, y1: 108 };
/** Recinto de arriba (colisiones del mapa): muros a los lados (x 87 y 111), arriba (y 38) y
 *  abajo (y 51-53, con dos puertas en x 93-94 y 104-105). Los anillos se cortan SOLO en sus
 *  muros y siguen por dentro, para que arriba no quede un pasillo abierto. */
function onCastleWall(x: number, y: number): boolean {
  if (x < 87 || x > 111 || y < 38 || y > 53) return false;
  if (x === 87 || x === 111 || y === 38) return true;
  return y >= 51 && !(x >= 93 && x <= 94) && !(x >= 104 && x <= 105);
}

export interface GroveTree {
  /** Índice estable (flag `asgard.grove.<idx>`). */
  idx: number;
  ring: GroveRing;
  /** Casillas que bloquea (tramo del anillo). */
  tiles: { x: number; y: number }[];
  /** Centro del dibujo en X y fila de su base (la casilla bajo el tronco), en casillas. */
  x: number;
  baseRow: number;
}

export function groveFlag(idx: number): string {
  return `asgard.grove.${idx}`;
}

/** ¿Cae la casilla en el camino de la derecha? */
function onPath(x: number, y: number): boolean {
  const { from, to, halfWidth } = GROVE_PATH;
  if (x < from.x) return false;
  const t = Math.min(1, (x - from.x) / (to.x - from.x));
  const cy = from.y + (to.y - from.y) * t;
  return Math.abs(y - cy) <= halfWidth;
}

/** Contorno de una elipse como lazo cerrado de casillas unidas por lados (sin saltos en
 *  diagonal, para que no quede ningún paso entre dos árboles). Empieza a la derecha y gira
 *  en el sentido de las agujas del reloj en pantalla. */
function ringLoop(cx: number, cy: number, rx: number, ry: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const steps = Math.ceil(2 * Math.PI * Math.max(rx, ry) * 4);
  const push = (x: number, y: number) => {
    const last = out[out.length - 1];
    if (last && last.x === x && last.y === y) return;
    if (last && last.x !== x && last.y !== y) out.push({ x, y: last.y });   // tapa la diagonal
    out.push({ x, y });
  };
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    push(Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a)));
  }
  // Cierra con el primero (sin repetirlo).
  const first = out[0], last = out[out.length - 1];
  if (last.x !== first.x && last.y !== first.y) out.push({ x: first.x, y: last.y });
  if (out.length > 1 && out[out.length - 1].x === first.x && out[out.length - 1].y === first.y) out.pop();
  return out;
}

let cache: GroveTree[] | null = null;

/** Todos los árboles del claro, en orden estable (anillo por anillo). */
export function groveTrees(): GroveTree[] {
  if (cache) return cache;
  const { cx, cy, rx, ry } = GROVE_CLEARING;
  const trees: GroveTree[] = [];
  for (const ring of GROVE_RINGS) {
    const loop = ringLoop(cx, cy, rx + ring.offset, ry + ring.offset);
    const keep = (t: { x: number; y: number }) =>
      t.x >= CORE_INSIDE.x0 && t.x <= CORE_INSIDE.x1 && t.y >= CORE_INSIDE.y0 && t.y <= CORE_INSIDE.y1 && !onPath(t.x, t.y)
      && !onCastleWall(t.x, t.y);
    // El lazo empieza a la derecha, dentro del camino: así los tramos no quedan partidos.
    let start = loop.findIndex(t => !keep(t));
    if (start < 0) start = 0;
    const runs: { x: number; y: number }[][] = [];
    let run: { x: number; y: number }[] = [];
    for (let i = 0; i < loop.length; i++) {
      const t = loop[(start + i) % loop.length];
      if (keep(t)) run.push(t);
      else if (run.length) { runs.push(run); run = []; }
    }
    if (run.length) runs.push(run);
    for (const r of runs) {
      for (let i = 0; i < r.length; i += ring.trunk) {
        let chunk = r.slice(i, i + ring.trunk);
        // Resto corto al final del tramo: se lo queda el árbol anterior.
        if (chunk.length < Math.ceil(ring.trunk / 2) && trees.length && trees[trees.length - 1].ring === ring && i > 0) {
          const prev = trees[trees.length - 1];
          prev.tiles.push(...chunk);
          prev.baseRow = Math.max(...prev.tiles.map(t => t.y)) + 1;
          continue;
        }
        const xs = chunk.map(t => t.x);
        trees.push({
          idx: trees.length, ring, tiles: chunk,
          x: (Math.min(...xs) + Math.max(...xs) + 1) / 2,
          baseRow: Math.max(...chunk.map(t => t.y)) + 1,
        });
      }
    }
  }
  cache = trees;
  return trees;
}
