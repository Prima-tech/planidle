// Camino del auto-ataque alrededor de obstáculos.
//
// El auto-ataque andaba en línea recta hacia el enemigo: con un árbol, una roca o un
// edificio en medio se quedaba empujando contra él. Aquí va lo necesario para rodearlo:
// una búsqueda en anchura por casillas (BFS) y una comprobación de «línea despejada»
// para ir recto siempre que se pueda (y recortar las esquinas del camino por casillas).

export interface TilePoint { x: number; y: number; }

/** ¿Está bloqueada la casilla (tx, ty)? */
export type TileBlocked = (tx: number, ty: number) => boolean;

// Vecinos: primero los 4 rectos, luego las 4 diagonales.
const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];

/** Camino más corto por casillas libres desde (sx, sy) hasta quedar a `reach` casillas o
 *  menos de (gx, gy) (el enemigo puede estar sobre una casilla no pisable, y de todas
 *  formas se le pega desde lejos). Incluye la casilla de salida. En diagonal no se cuela
 *  entre dos esquinas. `null` si no hay camino dentro de `maxNodes` casillas exploradas. */
export function findTilePath(
  blocked: TileBlocked, sx: number, sy: number, gx: number, gy: number,
  reach = 1, maxNodes = 4000,
): TilePoint[] | null {
  const key = (x: number, y: number) => (y + 32768) * 65536 + (x + 32768);
  const free = new Map<number, boolean>();
  const isFree = (x: number, y: number): boolean => {
    const k = key(x, y);
    let f = free.get(k);
    if (f === undefined) { f = !blocked(x, y); free.set(k, f); }
    return f;
  };

  const qx: number[] = [sx], qy: number[] = [sy], parent: number[] = [-1];
  const seen = new Set<number>([key(sx, sy)]);
  for (let head = 0; head < qx.length && head < maxNodes; head++) {
    const x = qx[head], y = qy[head];
    if (Math.abs(x - gx) <= reach && Math.abs(y - gy) <= reach) {
      const path: TilePoint[] = [];
      for (let i = head; i >= 0; i = parent[i]) path.push({ x: qx[i], y: qy[i] });
      return path.reverse();
    }
    for (let n = 0; n < 8; n++) {
      const tx = x + NX[n], ty = y + NY[n];
      const k = key(tx, ty);
      if (seen.has(k) || !isFree(tx, ty)) continue;
      if (n >= 4 && (!isFree(x + NX[n], y) || !isFree(x, y + NY[n]))) continue;
      seen.add(k);
      qx.push(tx); qy.push(ty); parent.push(head);
    }
  }
  return null;
}

/** ¿Se puede ir recto de (x0, y0) a (x1, y1), en píxeles? Mira tres líneas paralelas
 *  (la central y una a cada lado, a `margin` px) para no rozar esquinas: el personaje
 *  anda en 8 direcciones y se desvía un poco de la recta. */
export function lineClear(
  blockedPx: (px: number, py: number) => boolean,
  x0: number, y0: number, x1: number, y1: number, step: number, margin: number,
): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 1) return true;
  const ox = (-dy / len) * margin, oy = (dx / len) * margin;
  const n = Math.ceil(len / step);
  // Desde el segundo punto: la casilla de salida es donde ya está el personaje.
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = x0 + dx * t, y = y0 + dy * t;
    if (blockedPx(x, y) || blockedPx(x + ox, y + oy) || blockedPx(x - ox, y - oy)) return false;
  }
  return true;
}
