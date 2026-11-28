// Integra un edificio con el suelo: en vez de acabar en una línea recta «pegada» encima de
// la hierba, su pie queda mordido por briznas del MISMO color que el suelo del mapa y lleva
// una sombra de contacto debajo. No añade objetos sueltos: es una franja pintada a medida
// que sigue la silueta inferior del dibujo (paredes, porche, escalones…), generada una vez
// por edificio a la resolución del suelo.

import { BiomeSurround } from './biome-surround';

/** Altura máxima de las briznas, en píxeles de arte del suelo. */
const MAX_BLADE = 2;
/** Filas extra bajo el dibujo para la sombra de contacto. */
const SHADOW_ROWS = 2;
/** Solo se trabaja el pie: columnas cuya base queda en este tramo inferior del dibujo. */
const FOOT_BAND = 0.24;

interface Rgb { r: number; g: number; b: number }

/** Tres tonos del suelo (oscuro, medio, claro) sacados de su casilla. */
function groundPalette(scene: Phaser.Scene, groundKey: string): [Rgb, Rgb, Rgb] | null {
  const src = scene.textures.get(groundKey)?.getSourceImage() as HTMLCanvasElement | undefined;
  const ctx = src?.getContext?.('2d');
  if (!src || !ctx) return null;
  const d = ctx.getImageData(0, 0, src.width, src.height).data;
  const px: Rgb[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push({ r: d[i], g: d[i + 1], b: d[i + 2] });
  if (!px.length) return null;
  const lum = (c: Rgb) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  px.sort((a, b) => lum(a) - lum(b));
  return [px[Math.floor(px.length * 0.08)], px[Math.floor(px.length * 0.5)], px[Math.floor(px.length * 0.92)]];
}

/** PRNG determinista: el mismo edificio lleva siempre las mismas briznas. */
function seeded(text: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) { a ^= text.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Crea la franja de hierba + sombra al pie de `building` y la devuelve (null si no se pudo).
 * @param scale  escala del suelo (px de mundo por píxel de arte del suelo: 3)
 * @param cols   tramo horizontal del dibujo que toca el suelo, en fracción 0..1 (para
 *               dibujos con aire a los lados, p. ej. las aspas del molino). Por defecto, todo.
 */
export function addGroundBlend(
  scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap, building: Phaser.GameObjects.Image, scale: number,
  cols?: { from: number; to: number },
): Phaser.GameObjects.Image | null {
  // El suelo que hay BAJO el edificio (no el dominante del mapa: el anillo puede ser otro bioma).
  const bb = building.getBounds(), T = map.tileWidth * scale;
  const groundKey = BiomeSurround.groundTexture(scene, map, { x: Math.floor(bb.centerX / T), y: Math.floor((bb.bottom - 1) / T) });
  const pal = groundKey ? groundPalette(scene, groundKey) : null;
  if (!groundKey || !pal) return null;

  const W = Math.round(building.displayWidth / scale), H = Math.round(building.displayHeight / scale);
  if (W < 4 || H < 4) return null;
  const f = building.frame;
  const key = `groundblend:${building.texture.key}:${f.name}:${W}x${H}:${groundKey}:${cols ? `${cols.from}-${cols.to}` : ''}`;

  if (!scene.textures.exists(key)) {
    // Silueta del edificio a la resolución del suelo.
    const sil = document.createElement('canvas');
    sil.width = W; sil.height = H;
    const sctx = sil.getContext('2d')!;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(f.source.image as CanvasImageSource, f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, W, H);
    const alpha = sctx.getImageData(0, 0, W, H).data;

    // Base (píxel opaco más bajo) de cada columna.
    const bottom = new Int32Array(W).fill(-1);
    let lowest = -1;
    const x0 = cols ? Math.floor(cols.from * W) : 0, x1 = cols ? Math.ceil(cols.to * W) : W;
    for (let x = x0; x < x1; x++) {
      for (let y = H - 1; y >= 0; y--) {
        if (alpha[(y * W + x) * 4 + 3] > 180) { bottom[x] = y; break; }
      }
      if (bottom[x] > lowest) lowest = bottom[x];
    }
    if (lowest < 0) return null;
    const footTop = lowest - H * FOOT_BAND;

    const tex = scene.textures.createCanvas(key, W, H + SHADOW_ROWS)!;
    const ctx = tex.getContext();
    const img = ctx.createImageData(W, H + SHADOW_ROWS);
    const put = (x: number, y: number, c: Rgb, a: number) => {
      if (x < 0 || x >= W || y < 0 || y >= H + SHADOW_ROWS) return;
      const i = (y * W + x) * 4;
      img.data[i] = c.r; img.data[i + 1] = c.g; img.data[i + 2] = c.b; img.data[i + 3] = a;
    };
    const [, mid, light] = pal;
    const black: Rgb = { r: 20, g: 24, b: 12 };
    const rnd = seeded(key);

    // POCO: no se recorre todo el borde. Solo unas matitas sueltas (3-6 columnas de ancho, bajas
    // en los extremos) separadas por tramos largos de pie intacto. Sin sombra corrida: solo
    // un toque bajo cada matita.
    let gap = Math.floor(rnd() * 6);          // columnas hasta la próxima matita
    let clump: number[] = [];                 // alturas pendientes de la matita en curso
    for (let x = x0; x < x1; x++) {
      const b = bottom[x];
      if (b < 0 || b < footTop) { clump = []; continue; }
      if (!clump.length) {
        if (gap-- > 0) continue;
        const w = 3 + Math.floor(rnd() * 4);
        clump = Array.from({ length: w }, (_, i) => (i === 0 || i === w - 1) ? 1 : 1 + Math.floor(rnd() * MAX_BLADE));
        gap = 12 + Math.floor(rnd() * 16);
      }
      const h = clump.shift()!;
      for (let i = 0; i < h; i++) put(x, b - i, i === h - 1 ? light : mid, 255);
      put(x, b + 1, black, 34);
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  // Misma caja que el edificio (más las filas de sombra por debajo).
  const b = building.getBounds();
  return scene.add.image(b.left, b.top, key)
    .setOrigin(0, 0)
    .setScale(scale)
    // Justo por delante del edificio; el jugador (más abajo) sigue pasando por delante.
    .setDepth(building.depth + 0.5);
}
