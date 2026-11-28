// Capas extra de los mapas pintados en dradis (pestaña Mapas → npm run maps):
//  - «Objetos»: objetos-imagen (árboles, rocas, ruinas…) de un tileset de colección de
//    imágenes. x = izquierda, y = BASE (como Tiled). Su colisión ya va en «Colisiones».
//  - «Zonas»: rectángulos cuyo `type`/`name` es enemigos | minerales | gemas | arboles | inicio
//    | animales (caza) | granja (animales de granja de decorado).
// Cualquier mapa que no tenga estas capas sigue funcionando igual que antes.

export type MapZoneKind = 'enemigos' | 'minerales' | 'gemas' | 'arboles' | 'inicio' | 'animales' | 'granja';
const ZONE_KINDS: MapZoneKind[] = ['enemigos', 'minerales', 'gemas', 'arboles', 'inicio', 'animales', 'granja'];

/** Una mancha conexa de casillas de la misma zona, con su rectángulo envolvente. */
export interface ZoneRegion {
  tiles: { x: number; y: number }[];
  box: { tileX: number; tileY: number; width: number; height: number };
}

export interface MapZones {
  /** Casillas de cada tipo. */
  tiles: Partial<Record<MapZoneKind, { x: number; y: number }[]>>;
  /** Manchas conexas de cada tipo (para el radio de paseo de los enemigos). */
  regions: Partial<Record<MapZoneKind, ZoneRegion[]>>;
}

const baseName = (path: string) => path.split('/').pop()!.replace(/\.png$/i, '');

/** Clave de textura de un objeto a partir de la ruta de su PNG: «mapobj:<bioma>/<nombre>».
 *  Lleva el bioma porque los packs repiten nombres («Tree1» de la pradera ≠ «Tree1» del
 *  bosque) y las texturas de Phaser duran toda la sesión: con solo el nombre, el primero que
 *  se cargaba se usaba en todos los mapas. Sin carpeta «biomas/<x>» en la ruta: solo el nombre. */
export function mapObjectKey(path: string): string {
  const parts = path.split('/');
  const i = parts.indexOf('biomas');
  const biome = i >= 0 ? parts[i + 1] : '';
  return `mapobj:${biome ? biome + '/' : ''}${baseName(path)}`;
}

/**
 * Encola las imágenes de los tilesets de colección (objetos) de un .tmj.
 * Las rutas de imagen del .tmj son relativas al propio .tmj.
 */
export function queueMapObjectImages(scene: Phaser.Scene, tmjPath: string, data: any): void {
  for (const ts of data?.tilesets ?? []) {
    if (ts.image || !Array.isArray(ts.tiles)) continue;   // solo colecciones de imágenes
    for (const t of ts.tiles) {
      if (!t.image) continue;
      const url = new URL(t.image, `http://local/${tmjPath}`).pathname.slice(1);
      const key = mapObjectKey(url);
      if (scene.textures.exists(key)) continue;
      scene.load.image(key, url);
    }
  }
}

/** Crea los sprites de la capa «Objetos» (escala del mapa, profundidad por su base). */
export function createMapObjects(scene: Phaser.Scene, map: Phaser.Tilemaps.Tilemap, scale: number): Phaser.GameObjects.Image[] {
  const layer = map.getObjectLayer('Objetos');
  if (!layer) return [];
  // gid → clave de textura (por la ruta del PNG, que lleva el bioma). Si un objeto no trae
  // gid, se busca por su `name` (el primero con ese nombre).
  const gidKey = new Map<number, string>();
  const nameKey = new Map<string, string>();
  for (const coll of map.imageCollections ?? []) {
    for (const img of coll.images ?? []) {
      const key = mapObjectKey(String(img.image));
      gidKey.set(img.gid, key);
      if (!nameKey.has(baseName(String(img.image)))) nameKey.set(baseName(String(img.image)), key);
    }
  }
  const out: Phaser.GameObjects.Image[] = [];
  for (const o of layer.objects) {
    const key = (o.gid ? gidKey.get(o.gid) : undefined) ?? (o.name ? nameKey.get(o.name) : undefined);
    if (!key || !scene.textures.exists(key)) continue;
    const baseY = o.y * scale;
    const img = scene.add.image((o.x + (o.width ?? 0) / 2) * scale, baseY, key).setOrigin(0.5, 1);
    // Tamaño = el `width`/`height` del objeto en el .tmj (lo fija dradis por edificio, porque no
    // todos los PNG del pack están dibujados a la misma escala). Sin medidas: tamaño del PNG.
    if (o.width && o.height) img.setDisplaySize(o.width * scale, o.height * scale);
    else img.setScale(scale);
    img
      // Igual que árboles/menas: depth = Y de la base → el jugador pasa por delante o por detrás.
      .setDepth(baseY);
    out.push(img);
  }
  return out;
}

/** Lee la capa «Zonas» en casillas (y sus manchas conexas). */
export function readMapZones(map: Phaser.Tilemaps.Tilemap): MapZones {
  const zones: MapZones = { tiles: {}, regions: {} };
  const layer = map.getObjectLayer('Zonas');
  if (!layer) return zones;
  const tw = map.tileWidth;
  const sets: Partial<Record<MapZoneKind, Set<string>>> = {};
  for (const o of layer.objects) {
    const kind = (o.type || o.name) as MapZoneKind;
    if (!ZONE_KINDS.includes(kind)) continue;
    const set = (sets[kind] ??= new Set());
    const x0 = Math.floor(o.x / tw), y0 = Math.floor(o.y / tw);
    const x1 = Math.ceil((o.x + (o.width || tw)) / tw), y1 = Math.ceil((o.y + (o.height || tw)) / tw);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set.add(`${x},${y}`);
  }
  for (const kind of Object.keys(sets) as MapZoneKind[]) {
    const set = sets[kind]!;
    zones.tiles[kind] = [...set].map(k => { const [x, y] = k.split(',').map(Number); return { x, y }; });
    // Manchas conexas (4 vecinos).
    const seen = new Set<string>();
    const regions: ZoneRegion[] = [];
    for (const start of set) {
      if (seen.has(start)) continue;
      const tiles: { x: number; y: number }[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const k = stack.pop()!;
        const [x, y] = k.split(',').map(Number);
        tiles.push({ x, y });
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nk = `${x + dx},${y + dy}`;
          if (set.has(nk) && !seen.has(nk)) { seen.add(nk); stack.push(nk); }
        }
      }
      const xs = tiles.map(t => t.x), ys = tiles.map(t => t.y);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      regions.push({ tiles, box: { tileX: minX, tileY: minY, width: Math.max(...xs) - minX + 1, height: Math.max(...ys) - minY + 1 } });
    }
    zones.regions[kind] = regions;
  }
  return zones;
}
