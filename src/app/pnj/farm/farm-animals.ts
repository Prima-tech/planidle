// Animales de granja: decorado vivo que pasea por la zona «granja» pintada en dradis
// (pestaña Mapas → Áreas de respawn → Granja). No se pueden atacar, pero son sólidos: el
// jugador choca con ellos (GridPhysics.solidsProvider) y ellos esperan si les cortas el paso.
//
// Hojas del pack (assets/sprites/animals/farm_animals/<Nombre>_animation_with_shadow.png):
// filas 0-3 = andar (abajo, arriba, izquierda, derecha), filas 4-7 = quieto en las mismas
// direcciones. Los patos tienen además filas de nado (8+) que no se usan.

import { GameScene } from 'src/app/scenes/gamescene/gamescene';
import type { SolidBody } from 'src/app/physics/gridphisics';

/** Caja de choque por tamaño de hoja, en casillas (semiejes, ya con el ancho del jugador). */
const HIT_BOX: Record<16 | 32 | 64, { hw: number; hh: number }> = {
  16: { hw: 0.65, hh: 0.55 },
  32: { hw: 0.8,  hh: 0.65 },
  64: { hw: 1.25, hh: 0.85 },
};

export interface FarmAnimalConfig {
  id: string;
  /** Nombre del PNG sin `_animation_with_shadow`. */
  file: string;
  size: 16 | 32 | 64;
  cols: number;
  walkFrames: number;
  /** 0 = la hoja no tiene filas de quieto (usa el 1.er fotograma de andar). */
  idleFrames: number;
  speed: number;   // px/s
  /** 'cols' = hoja con la dirección por COLUMNA y el fotograma por fila (gallina y vaca
   *  del pack de granja): columnas 0-3 andar (abajo, arriba, izq., dcha.), 4-7 quieto. */
  layout?: 'rows' | 'cols';
}

const A = (id: string, file: string, size: 16 | 32 | 64, cols: number, walkFrames: number, idleFrames: number, speed: number): FarmAnimalConfig =>
  ({ id, file, size, cols, walkFrames, idleFrames, speed });

export const FARM_ANIMALS: FarmAnimalConfig[] = [
  A('sheep',       'Sheep',       32, 6, 6, 4, 40),
  A('lamb',        'Lamb',        32, 6, 6, 4, 45),
  A('piglet',      'Piglet',      32, 6, 6, 4, 45),
  A('rooster',     'Rooster',     32, 6, 6, 4, 50),
  A('chick',       'Chick',       16, 6, 6, 4, 45),
  A('turkey',      'Turkey',      32, 6, 6, 4, 40),
  A('duck',        'Duck',        32, 6, 6, 4, 40),
  A('drake',       'Drake',       32, 6, 6, 4, 40),
  A('duckling',    'Duckling',    32, 6, 6, 4, 40),
  A('dog',         'Dog',         32, 6, 6, 4, 60),
  A('cat',         'Cat',         32, 8, 6, 8, 50),
  A('donkey',      'Donkey',      64, 6, 6, 4, 35),
  A('bull',        'Bull',        64, 6, 6, 4, 30),
  A('calf',        'Calf',        64, 6, 6, 4, 35),
  A('buffalo',     'Buffalo',     64, 6, 6, 4, 30),
  A('buffalo_cub', 'Buffalo_cub', 64, 6, 6, 4, 35),
  // Gallina y vaca (pack de granja, hoja en columnas): ponen huevos y dan leche.
  { ...A('hen', 'Hen', 32, 8, 6, 6, 45), layout: 'cols' },
  { ...A('cow', 'Cow', 64, 8, 6, 4, 30), layout: 'cols' },
];

const DIRS = ['down', 'up', 'left', 'right'] as const;
type Dir = typeof DIRS[number];

const texKey = (c: FarmAnimalConfig) => `farm_${c.id}`;

/** Ruta de la hoja de un animal (la usa también la ventana Granja para su retrato). */
export const farmAnimalSheet = (c: FarmAnimalConfig) => `assets/sprites/animals/farm_animals/${c.file}_animation_with_shadow.png`;

/** Encola las hojas (una vez por sesión). Llamar en preload() solo si el mapa tiene granja. */
export function preloadFarmAnimals(scene: Phaser.Scene): void {
  for (const c of FARM_ANIMALS) {
    if (scene.textures.exists(texKey(c))) continue;
    scene.load.spritesheet(texKey(c), farmAnimalSheet(c),
      { frameWidth: c.size, frameHeight: c.size });
  }
}

/** Crea las animaciones walk/idle por dirección (si la textura está cargada). */
function ensureAnims(scene: Phaser.Scene, c: FarmAnimalConfig): boolean {
  const key = texKey(c);
  if (!scene.textures.exists(key)) return false;
  DIRS.forEach((d, row) => {
    const walk = `${key}_walk_${d}`;
    if (c.layout === 'cols') {
      // Columna = dirección (0-3 andar, 4-7 quieto); fila = fotograma.
      const col = (base: number, n: number) => Array.from({ length: n }, (_, f) => ({ key, frame: f * c.cols + base + row }));
      if (!scene.anims.exists(walk)) scene.anims.create({ key: walk, frameRate: 8, repeat: -1, frames: col(0, c.walkFrames) });
      const idleKey = `${key}_idle_${d}`;
      if (!scene.anims.exists(idleKey)) scene.anims.create({ key: idleKey, frameRate: 4, repeat: -1, frames: col(4, c.idleFrames || 1) });
      return;
    }
    if (!scene.anims.exists(walk)) {
      scene.anims.create({ key: walk, frameRate: 8, repeat: -1,
        frames: scene.anims.generateFrameNumbers(key, { start: row * c.cols, end: row * c.cols + c.walkFrames - 1 }) });
    }
    const idle = `${key}_idle_${d}`;
    if (!scene.anims.exists(idle)) {
      const start = c.idleFrames ? (row + 4) * c.cols : row * c.cols;
      const n = c.idleFrames || 1;
      scene.anims.create({ key: idle, frameRate: 4, repeat: -1,
        frames: scene.anims.generateFrameNumbers(key, { start, end: start + n - 1 }) });
    }
  });
  return true;
}

/** Un animal que pasea casilla a casilla por su mancha de zona, con pausas. */
export class FarmAnimal implements SolidBody {
  get id(): string { return this.cfg.id; }

  readonly solidHW: number;
  readonly solidHH: number;
  /** Centro de la huella en el suelo (el sprite tiene origen abajo, con sombra). */
  solidX(): number { return this.sprite.x; }
  solidY(): number { return this.sprite.y - GameScene.TILE_SIZE * 0.3; }

  private dir: Dir = 'down';
  private waitMs = 0;
  private target: { x: number; y: number } | null = null;
  private tile: { x: number; y: number };

  constructor(
    private scene: Phaser.Scene,
    private cfg: FarmAnimalConfig,
    private sprite: Phaser.GameObjects.Sprite,
    start: { x: number; y: number },
    private area: Set<string>,
    private blocked: Set<string>,
  ) {
    const box = HIT_BOX[cfg.size];
    this.solidHW = box.hw * GameScene.TILE_SIZE;
    this.solidHH = box.hh * GameScene.TILE_SIZE;
    this.tile = { ...start };
    this.placeAt(start);
    this.dir = DIRS[Phaser.Math.Between(0, 3)];
    this.play('idle');
    this.waitMs = Phaser.Math.Between(0, 4000);
  }

  private placeAt(t: { x: number; y: number }): void {
    const TS = GameScene.TILE_SIZE;
    this.sprite.setPosition(t.x * TS + TS / 2, t.y * TS + TS * 0.8);
    this.sprite.setDepth(this.sprite.y);
  }

  private play(kind: 'walk' | 'idle'): void {
    this.sprite.play(`${texKey(this.cfg)}_${kind}_${this.dir}`, true);
  }

  /** ¿La caja del animal, con el sprite en (x, y), pisa al jugador? */
  private hitsPlayer(x: number, y: number, player?: { x: number; y: number }): boolean {
    if (!player) return false;
    const cy = y - GameScene.TILE_SIZE * 0.3;
    return Math.abs(x - player.x) < this.solidHW && Math.abs(cy - player.y) < this.solidHH;
  }

  update(delta: number, player?: { x: number; y: number }): void {
    if (!this.target) {
      this.waitMs -= delta;
      if (this.waitMs > 0) return;
      this.pickTarget(player);
      if (!this.target) { this.waitMs = 1500; return; }
      this.play('walk');
    }
    const TS = GameScene.TILE_SIZE;
    const tx = this.target.x * TS + TS / 2, ty = this.target.y * TS + TS * 0.8;
    const step = this.cfg.speed * delta / 1000;
    const dx = tx - this.sprite.x, dy = ty - this.sprite.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= step) {
      this.sprite.setPosition(tx, ty);
      this.tile = this.target;
      this.target = null;
      // A veces sigue andando; casi siempre se para un rato a pastar.
      if (Math.random() < 0.35) { this.waitMs = 0; }
      else { this.waitMs = Phaser.Math.Between(2000, 7000); this.play('idle'); }
    } else {
      const nx = this.sprite.x + dx / dist * step, ny = this.sprite.y + dy / dist * step;
      // El jugador le corta el paso (y no estaba ya encima): se para y espera.
      if (this.hitsPlayer(nx, ny, player) && !this.hitsPlayer(this.sprite.x, this.sprite.y, player)) {
        this.waitMs = Phaser.Math.Between(600, 1500);
        this.play('idle');
        return;
      }
      this.sprite.x = nx;
      this.sprite.y = ny;
    }
    this.sprite.setDepth(this.sprite.y);
  }

  destroy(): void { this.sprite.destroy(); }

  /** Casilla vecina (1-3 pasos en línea recta) dentro de la zona y libre. */
  private pickTarget(player?: { x: number; y: number }): void {
    const TS = GameScene.TILE_SIZE;
    const opts: { x: number; y: number; d: Dir }[] = [];
    const steps: [number, number, Dir][] = [[0, 1, 'down'], [0, -1, 'up'], [-1, 0, 'left'], [1, 0, 'right']];
    for (const [dx, dy, d] of steps) {
      const n = Phaser.Math.Between(1, 3);
      let last: { x: number; y: number } | null = null;
      for (let i = 1; i <= n; i++) {
        const x = this.tile.x + dx * i, y = this.tile.y + dy * i;
        const k = `${x},${y}`;
        if (!this.area.has(k) || this.blocked.has(k)) break;
        if (this.hitsPlayer(x * TS + TS / 2, y * TS + TS * 0.8, player)) break;
        last = { x, y };
      }
      if (last) opts.push({ ...last, d });
    }
    if (!opts.length) { this.target = null; return; }
    const o = opts[Phaser.Math.Between(0, opts.length - 1)];
    this.dir = o.d;
    this.target = { x: o.x, y: o.y };
  }
}

/**
 * Puebla las manchas de la zona «granja»: ~1 animal cada 10 casillas (mín. 2, máx. 6 por
 * mancha, 16 en total). Cada mancha es un rebaño de 1-2 especies.
 */
export function spawnFarmAnimals(
  scene: Phaser.Scene,
  regions: { tiles: { x: number; y: number }[] }[],
  blocked: Set<string>,
): FarmAnimal[] {
  const out: FarmAnimal[] = [];
  const ready = FARM_ANIMALS.filter(c => ensureAnims(scene, c));
  if (!ready.length) return out;
  for (const r of regions) {
    const free = r.tiles.filter(t => !blocked.has(`${t.x},${t.y}`));
    if (!free.length) continue;
    const area = new Set(r.tiles.map(t => `${t.x},${t.y}`));
    const species = Phaser.Utils.Array.Shuffle([...ready]).slice(0, free.length >= 20 ? 2 : 1);
    const n = Math.min(6, Math.max(2, Math.round(free.length / 10)), free.length);
    Phaser.Utils.Array.Shuffle(free);
    for (let i = 0; i < n && out.length < 16; i++) {
      const cfg = species[i % species.length];
      const sprite = scene.add.sprite(0, 0, texKey(cfg)).setOrigin(0.5, 1).setScale(3);
      out.push(new FarmAnimal(scene, cfg, sprite, free[i], area, blocked));
    }
  }
  return out;
}

/** Crea UN animal del tipo `id` en la casilla `start`, paseando por `area` (corral de Asgard). */
export function createFarmAnimal(
  scene: Phaser.Scene, id: string, start: { x: number; y: number },
  area: Set<string>, blocked: Set<string>,
): FarmAnimal | null {
  const cfg = FARM_ANIMALS.find(c => c.id === id);
  if (!cfg || !ensureAnims(scene, cfg)) return null;
  const sprite = scene.add.sprite(0, 0, texKey(cfg)).setOrigin(0.5, 1).setScale(3);
  return new FarmAnimal(scene, cfg, sprite, start, area, blocked);
}
