// Entorno del bioma FUERA del mapa: donde se acaba el dibujo ya no se ve el fondo de
// parallax, sino el propio bioma generado (bosque con árboles, matas y flores; desierto
// con palmeras, cactus, rocas y huesos…).
//
//  - Suelo: un TileSprite con la casilla de suelo dominante del mapa, alineado a la
//    rejilla → continúa el suelo del mapa sin costura y cubre siempre toda la vista.
//  - Decorado: sprites sueltos repartidos con una semilla fija por mapa (siempre sale el
//    mismo bosque) en una franja alrededor del rectángulo del mapa. Solo se pintan los
//    que caen cerca de la vista (cull manual cada pocos frames).
//
// Es puro decorado: no colisiona (fuera del mapa ya no se puede andar) ni toca el estado.

import { mapObjectKey } from './map-layers';

export type BiomeId = 'grasslands' | 'desert' | 'forest' | 'cave';

/** Un grupo de decorado: se reparte en una rejilla con jitter (una celda = `cell` casillas). */
interface ScatterGroup {
  names: string[];
  cellX: number;     // ancho de celda en casillas
  cellY: number;     // alto de celda en casillas
  chance: number;    // probabilidad de que la celda tenga objeto
  tree?: boolean;    // se mece con el viento y suelta hojas
}

interface BiomeDef {
  dir: string;
  groups: ScatterGroup[];
}

const seq = (prefix: string, from: number, to: number, suffix = '') =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}${suffix}`);

const BIOMES = {
  // Bosque: árboles apretados, matas entre ellos y flores/hierba/piedras por el suelo.
  grasslands: {
    dir: 'assets/tilemaps/biomas/grasslands/Objects_separated',
    groups: [
      { names: [...seq('Flower', 1, 11), ...seq('grass_element', 1, 3), ...seq('Rock_grass_element', 11, 14),
                'Stone3_grass_shadow', 'Stone4_grass_shadow', 'Stone5_grass_shadow'],
        cellX: 2.4, cellY: 2.4, chance: 0.4 },
      { names: [...seq('Bush', 1, 8), ...seq('Bush', 10, 15), 'Bush17', 'Bush18', 'Broken_tree1', 'Broken_tree2'],
        cellX: 4.2, cellY: 3.6, chance: 0.5, tree: true },
      { names: ['Tree1', 'Tree2', 'Tree3', 'Tree4', 'Tree1', 'Tree2', 'Tree3', 'Tree4', 'Tree5'],
        cellX: 3.6, cellY: 2.8, chance: 0.8, tree: true },
    ],
  },
  // Bosque (pack Forest, mapas de dradis con bioma «forest»): coníferas y frondosos, sin
  // Tree4/Tree5/Tree11, que se parecen al árbol talable (tree_tier1), ni árboles con fruta, ni setas.
  forest: {
    dir: 'assets/tilemaps/biomas/forest/Objects_separately',
    groups: [
      { names: ['grass_element1', 'grass_element2', 'grass_element3',
                'Beige_stone_grass6', 'Beige_stone_grass9', 'Brown_stone_grass5', 'Light_stone_grass4', 'reeds1', 'reeds2', 'reeds3'],
        cellX: 2.6, cellY: 2.6, chance: 0.3 },
      { names: ['Bush1', 'Bush2', 'Bush3', 'Bush5', 'Bush7', 'Bush9', 'Bush11', 'Bush12', 'Bush13', 'Broken_tree2', 'Broken_tree3'],
        cellX: 4.2, cellY: 3.6, chance: 0.5, tree: true },
      { names: ['Tree1', 'Tree2', 'Tree3', 'Tree6', 'Tree1', 'Tree2', 'Tree7', 'Tree8', 'Tree9', 'Tree10', 'Tree13', 'Tree14'],
        cellX: 3.6, cellY: 2.8, chance: 0.8, tree: true },
    ],
  },
  // Desierto: mucho más ralo. Arena con piedras, huesos y matojos; cactus y alguna palmera.
  desert: {
    dir: 'assets/tilemaps/biomas/desert/Objects_separately',
    groups: [
      { names: [...seq('Sand_element', 1, 11), ...seq('Grass_element2_', 1, 5, '_sand_shadow'),
                ...seq('Grass_element3_', 1, 3, '_sand_shadow')],
        cellX: 2.8, cellY: 2.8, chance: 0.4 },
      { names: [...seq('Rock', 1, 6, '_1'), ...seq('Rock', 8, 14, '_1'), ...seq('Bone_element_sand_shadow', 1, 6),
                ...seq('Bones_sand_shadow', 1, 5), 'Scull_sand_shadow', 'Sculls_sand_shadow', ...seq('Small_bush', 1, 3)],
        cellX: 5, cellY: 4.4, chance: 0.5 },
      { names: [...seq('Cactus1_sand_shadow', 1, 3), ...seq('Cactus2_sand_shadow', 1, 3), ...seq('Cactus3_ground_shadow', 1, 3)],
        cellX: 5, cellY: 4.4, chance: 0.45 },
      { names: [...seq('Tree1_sand_shadow', 1, 3), ...seq('Tree2_sand_shadow', 1, 3), ...seq('Tree4_sand_shadow', 1, 3),
                ...['2', '6', '11', '14', '18', '20'].map(n => `curved_tree_sand_shadow${n}`)],
        cellX: 7, cellY: 5.5, chance: 0.5, tree: true },
    ],
  },
} as Omit<Record<BiomeId, BiomeDef>, 'cave'> as Record<BiomeId, BiomeDef>;

/** Bajo tierra no hay entorno: fuera del mapa se ve el negro de la roca. */
BIOMES.cave = { dir: '', groups: [] };

/** Bioma de un mapa a partir de su tileset de suelo (los de desierto llevan «desert», los de bosque
 *  «forest», las cuevas «cave»). */
export function biomeOf(cfg: { tilesetName?: string; tilesetImage?: string; biome?: BiomeId }): BiomeId {
  if (cfg.biome) return cfg.biome;
  const ts = `${cfg.tilesetName ?? ''} ${cfg.tilesetImage ?? ''}`;
  return /cave/i.test(ts) ? 'cave' : /desert/i.test(ts) ? 'desert' : /forest/i.test(ts) ? 'forest' : 'grasslands';
}

/** Encola (una vez por sesión) las imágenes de decorado del bioma. Llamar en preload(). */
export function preloadBiomeSurround(scene: Phaser.Scene, biome: BiomeId): void {
  const def = BIOMES[biome];
  const seen = new Set<string>();
  for (const g of def.groups) {
    for (const name of g.names) {
      if (seen.has(name)) continue;
      seen.add(name);
      const key = mapObjectKey(`${def.dir}/${name}.png`);
      if (!scene.textures.exists(key)) scene.load.image(key, `${def.dir}/${name}.png`);
    }
  }
}

/** PRNG determinista (mulberry32): el mismo mapa genera siempre el mismo entorno. */
function seeded(seedText: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seedText.length; i++) { a ^= seedText.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Franja de decorado alrededor del mapa, en casillas [mín, máx]. El ancho real sale del
 *  tamaño de la vista al crear la escena (ver marginTiles): lo justo para que nunca se
 *  vea suelo pelado, sin sembrar medio mundo en un móvil. */
const MARGIN_X: [number, number] = [16, 56];
const MARGIN_Y: [number, number] = [10, 34];
/** Cuánto puede meterse el dibujo de un objeto dentro del mapa (px de mundo). */
const MAX_INTRUDE = 40;
/** Profundidad del suelo exterior y de lo que queda por encima del borde superior:
 *  sobre el parallax (-100) y bajo las capas del mapa (0…). */
const D_GROUND = -60;
const D_TOP_BAND = -50;
const CULL_EVERY = 8;        // frames entre repasos de visibilidad
const CULL_PAD = 420;        // margen de la vista (px de mundo): cubre el árbol más alto

export class BiomeSurround {
  /** Árboles y matas (para que el ambiente los meza con el viento y suelten hojas). */
  readonly trees: Phaser.GameObjects.Image[] = [];
  private ground: Phaser.GameObjects.TileSprite | null = null;
  private items: Phaser.GameObjects.Image[] = [];
  private frame = 0;

  /**
   * @param tile  lado de una casilla en px de mundo (48)
   * @param scale escala del mapa (3)
   * @returns null si no se pudo sacar la casilla de suelo (el mapa se queda con su parallax)
   */
  static create(scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap, mapId: string, biome: BiomeId,
                tile: number, scale: number): BiomeSurround | null {
    const groundKey = BiomeSurround.groundTexture(scene, map);
    if (!groundKey) return null;
    return new BiomeSurround(scene, map, mapId, biome, tile, scale, groundKey);
  }

  private constructor(private scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap, mapId: string, biome: BiomeId,
                      private tile: number, scale: number, groundKey: string) {
    this.ground = scene.add.tileSprite(0, 0, tile, tile, groundKey).setOrigin(0).setDepth(D_GROUND);
    this.ground.setTileScale(scale, scale);
    this.scatter(map, mapId, biome, scale);
    this.update(true);
  }

  /** Textura de UNA casilla: la más repetida de la capa base del mapa (su suelo). */
  /** @param at casilla concreta: su suelo en vez del dominante del mapa (p. ej. bajo un edificio
   *            del núcleo de Asgard, que es de hierba aunque el anillo sea de arena). */
  static groundTexture(scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap, at?: { x: number; y: number }): string | null {
    const base = map.layers.find(l => /base/i.test(l.name)) ?? map.layers[0];
    if (!base) return null;
    let gid = at ? (base.data[at.y]?.[at.x]?.index ?? 0) : 0;
    if (gid <= 0) {
      const count = new Map<number, number>();
      for (const row of base.data) for (const t of row) if (t && t.index > 0) count.set(t.index, (count.get(t.index) ?? 0) + 1);
      let best = 0;
      gid = 0;
      count.forEach((n, g) => { if (n > best) { best = n; gid = g; } });
    }
    if (!gid) return null;

    const ts = map.tilesets.find(s => s.containsTileIndex(gid));
    const coords = ts?.getTileTextureCoordinates(gid) as { x: number; y: number } | null;
    const src = ts?.image?.getSourceImage() as CanvasImageSource | undefined;
    if (!ts || !coords || !src) return null;

    const key = `biomeground:${ts.name}:${gid}`;
    if (!scene.textures.exists(key)) {
      const tex = scene.textures.createCanvas(key, ts.tileWidth, ts.tileHeight)!;
      const ctx = tex.getContext();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(src, coords.x, coords.y, ts.tileWidth, ts.tileHeight, 0, 0, ts.tileWidth, ts.tileHeight);
      tex.refresh();
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    return key;
  }

  /** Casillas de franja que hacen falta en un eje. Con los límites de cámara puestos, lo
   *  que sobra de vista respecto al mapa asoma entero por un lado; sin ellos, como mucho
   *  media vista (el jugador en el borde). Se cubre el peor de los dos casos. */
  private static marginTiles(viewPx: number, mapPx: number, tile: number, [min, max]: [number, number]): number {
    const exposed = Math.max(viewPx - mapPx, viewPx / 2);
    return Math.min(max, Math.max(min, Math.ceil(exposed / tile) + 2));
  }

  /** Reparte el decorado en la franja exterior, de atrás (arriba) hacia delante. */
  private scatter(map: Phaser.Tilemaps.Tilemap, mapId: string, biome: BiomeId, scale: number): void {
    const T = this.tile;
    const mapW = map.width * T, mapH = map.height * T;
    const rnd = seeded(`${mapId}:${biome}`);
    const cam = this.scene.cameras.main;
    const mx = BiomeSurround.marginTiles(cam.width / cam.zoom, mapW, T, MARGIN_X);
    const my = BiomeSurround.marginTiles(cam.height / cam.zoom, mapH, T, MARGIN_Y);
    const x0 = -mx * T, x1 = mapW + mx * T;
    const y0 = -my * T, y1 = mapH + my * T;

    for (const g of BIOMES[biome].groups) {
      const keys = g.names.map(n => mapObjectKey(`${BIOMES[biome].dir}/${n}.png`)).filter(k => this.scene.textures.exists(k));
      if (!keys.length) continue;
      const cw = g.cellX * T, ch = g.cellY * T;
      for (let cy = y0; cy < y1; cy += ch) {
        for (let cx = x0; cx < x1; cx += cw) {
          // Todos los sorteos se hacen siempre (aunque la celda se descarte) para que el
          // reparto no cambie al tocar la densidad de otro grupo.
          const roll = rnd(), jx = rnd(), jy = rnd(), pick = rnd(), flip = rnd();
          if (roll > g.chance) continue;
          const key = keys[Math.floor(pick * keys.length)];
          const src = this.scene.textures.get(key).getSourceImage() as { width: number; height: number };
          const w = src.width * scale, h = src.height * scale;
          // Sobre la rejilla de píxel del arte (múltiplos de la escala) → sin temblor.
          const x = Math.round((cx + jx * cw) / scale) * scale;
          const baseY = Math.round((cy + jy * ch) / scale) * scale;
          // El dibujo real ocupa la parte central del PNG (los lados son aire).
          const left = x - w * 0.35, right = x + w * 0.35, top = baseY - h;
          const intrudes = right > MAX_INTRUDE && left < mapW - MAX_INTRUDE
                        && baseY > MAX_INTRUDE && top < mapH - MAX_INTRUDE;
          if (intrudes) continue;

          const img = this.scene.add.image(x, baseY, key).setOrigin(0.5, 1).setScale(scale).setVisible(false);
          if (flip < 0.5) img.setFlipX(true);
          // Por encima del borde superior del mapa: bajo sus capas (nunca lo pisan).
          // A los lados: orden normal por Y, como cualquier árbol del mapa (pueden asomar
          // un poco y el jugador pasa por delante/detrás). Por debajo del borde inferior:
          // justo delante de todo lo del mapa, sin subir hasta las capas de clima/noche.
          const depth = baseY <= 0 ? D_TOP_BAND + baseY * 1e-5
                      : baseY <= mapH ? baseY
                      : mapH + (baseY - mapH) * 0.01;
          img.setDepth(depth);
          this.items.push(img);
          if (g.tree) this.trees.push(img);
        }
      }
    }
  }

  /** Cada frame: el suelo sigue a la vista; cada pocos frames se repasa qué decorado se ve. */
  update(force = false): void {
    const ground = this.ground;
    if (!ground?.active) return;
    const v = this.scene.cameras.main.worldView;
    const T = this.tile;
    // Alineado a la rejilla de casillas: la textura no se desplaza y casa con el mapa.
    const gx = Math.floor(v.x / T - 1) * T, gy = Math.floor(v.y / T - 1) * T;
    const gw = (Math.ceil(v.width / T) + 3) * T, gh = (Math.ceil(v.height / T) + 3) * T;
    if (ground.x !== gx || ground.y !== gy) ground.setPosition(gx, gy);
    if (ground.width !== gw || ground.height !== gh) ground.setSize(gw, gh);

    if (!force && (this.frame++ % CULL_EVERY) !== 0) return;
    const l = v.x - CULL_PAD, r = v.right + CULL_PAD, t = v.y - 60, b = v.bottom + CULL_PAD;
    for (const img of this.items) {
      const on = img.x > l && img.x < r && img.y > t && img.y < b;
      if (img.visible !== on) img.setVisible(on);
    }
  }
}
