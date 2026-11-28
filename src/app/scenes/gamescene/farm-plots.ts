// Huerto de Asgard en la escena: sobre cada TIERRA DE LABRANZA construida (Construir →
// Granja) pinta la planta en su fase de crecimiento, el temporizador o «¡Lista!» encima,
// el nivel que pide si está bloqueada, y el «+N Tomate» al cosechar. La tierra en sí es el
// sprite del edificio; el estado vive en FarmService (Angular): aquí solo se pinta.

import { Subscription } from 'rxjs';
import type { FarmService, PlotView } from 'src/app/services/farm.service';
import { CROPS, PRODUCTS, cropIcon, cropTexture, productTexture, seedIcon, seedTexture } from 'src/app/services/farm-config';

const SHEET = 'farm_plants';

/** Encola la hoja de plantas, la valla, la tierra y los iconos (para cuando caen al suelo). */
export function preloadFarm(scene: Phaser.Scene): void {
  if (!scene.textures.exists(SHEET)) scene.load.image(SHEET, 'assets/sprites/farm/plants.png');
  if (!scene.textures.exists('farm_fence')) scene.load.spritesheet('farm_fence', 'assets/sprites/farm/fence.png', { frameWidth: 16, frameHeight: 16 });
  if (!scene.textures.exists('farmland')) scene.load.image('farmland', 'assets/sprites/farm/farmland.png');
  if (!scene.textures.exists('farm_windmill')) scene.load.image('farm_windmill', 'assets/sprites/farm/windmill.png');
  if (!scene.textures.exists('farm_windmill_anim')) scene.load.spritesheet('farm_windmill_anim', 'assets/sprites/farm/windmill_anim.png', { frameWidth: 300, frameHeight: 358 });
  if (!scene.textures.exists('farm_stable_anim')) scene.load.spritesheet('farm_stable_anim', 'assets/sprites/farm/stable_anim.png', { frameWidth: 182, frameHeight: 166 });
  if (!scene.textures.exists('farm_stable')) scene.load.image('farm_stable', 'assets/sprites/farm/stable.png');
  for (const c of CROPS) {
    if (!scene.textures.exists(cropTexture(c.id))) scene.load.image(cropTexture(c.id), cropIcon(c.id));
    if (!scene.textures.exists(seedTexture(c.id))) scene.load.image(seedTexture(c.id), seedIcon(c.id));
  }
  for (const p of PRODUCTS) if (!scene.textures.exists(productTexture(p.id))) scene.load.image(productTexture(p.id), p.icon);
}

/** Fotogramas de cada fase dentro de la hoja (una vez por sesión). */
function ensureFrames(scene: Phaser.Scene): void {
  if (!scene.textures.exists(SHEET)) return;
  const tex = scene.textures.get(SHEET);
  for (const c of CROPS) {
    c.stages.forEach(([x, y, w, h], i) => {
      const key = `${c.id}_${i}`;
      if (!tex.has(key)) tex.add(key, 0, x, y, w, h);
    });
  }
}

/** Una tierra de labranza colocada: id del edificio + centro y base en px. */
export interface BedSpot { id: string; cx: number; cy: number; bottom: number; }

interface BedGfx extends BedSpot {
  plant: Phaser.GameObjects.Image | null;
  label: Phaser.GameObjects.Text;
  key: string;
}

const TEXT = { fontFamily: 'Pixelify Sans, Arial', fontStyle: 'bold', stroke: '#2a180c', strokeThickness: 5 };

export class FarmPlots {
  private beds: BedGfx[] = [];
  private sub?: Subscription;
  private harvestSub?: Subscription;
  private timer?: Phaser.Time.TimerEvent;

  /** Plantas pintadas ahora mismo (el viento de ambient-fx las mece). */
  plants(): Phaser.GameObjects.Image[] {
    const out: Phaser.GameObjects.Image[] = [];
    for (const b of this.beds) if (b.plant?.active) out.push(b.plant);
    return out;
  }

  constructor(private scene: Phaser.Scene, private farm: FarmService) {
    ensureFrames(scene);
    this.sub = farm.plots$.subscribe(() => this.refresh());
    this.harvestSub = farm.harvested$.subscribe(h => this.popHarvest(h.bedId, `+${h.qty} ${h.crop.name}`, h.xp));
    // Temporizadores y cambios de fase: 2 veces por segundo basta.
    this.timer = scene.time.addEvent({ delay: 500, loop: true, callback: () => this.refresh() });
    scene.events.once('shutdown', () => this.destroy());
  }

  /** Tierras construidas (la escena las pasa al cargar y al construir/borrar/mover). */
  setBeds(spots: BedSpot[]): void {
    for (const b of this.beds) { b.plant?.destroy(); b.label.destroy(); }
    this.beds = spots.map(s => ({
      ...s, plant: null, key: '',
      label: this.scene.add.text(s.cx, s.cy, '', { ...TEXT, fontSize: '24px', color: '#ffd79a' }).setOrigin(0.5, 1).setDepth(5000),
    }));
    this.farm.setBeds(spots.map(s => s.id));
    this.refresh();
  }

  private refresh(): void {
    const now = Date.now();
    for (const b of this.beds) {
      const v = this.farm.viewOfBed(b.id, now);
      if (v) this.paint(b, v);
    }
  }

  private paint(b: BedGfx, v: PlotView): void {
    // Planta en su fase.
    const stages = v.crop?.stages.length ?? 0;
    const stage = v.crop ? (v.ready ? stages - 1 : Math.min(stages - 2, Math.floor(v.progress * (stages - 1)))) : -1;
    const key = v.crop && v.unlocked ? `${v.crop.id}_${Math.max(0, stage)}` : '';
    if (key !== b.key) {
      b.plant?.destroy();
      b.plant = key
        ? this.scene.add.image(b.cx, b.bottom - 30, SHEET, key).setOrigin(0.5, 1).setScale(3).setDepth(b.bottom - 30)
        : null;
      b.key = key;
    }

    // Etiqueta: bloqueada / «¡Lista!» / temporizador / vacía.
    if (!v.unlocked) p(b.label, `Nv ${v.unlockLevel}`, '#fff0c8');
    else if (v.ready) p(b.label, '¡Lista!', '#bfe86a');
    else if (v.state) p(b.label, fmt(v.remainingS), v.state.watered ? '#9ad7ff' : '#ffd79a');
    else p(b.label, '', '#ffd79a');
    const top = b.plant ? b.plant.y - b.plant.displayHeight + 4 : b.cy + 12;
    b.label.setPosition(b.cx, top);
  }

  /** «+3 Tomate» y «+25 EXP» que suben y se desvanecen sobre la parcela. */
  private popHarvest(bedId: string, text: string, xp: number): void {
    const b = this.beds.find(x => x.id === bedId);
    if (!b) return;
    const a = this.scene.add.text(b.cx, b.cy - 30, text, { ...TEXT, fontSize: '26px', color: '#fff0c8' }).setOrigin(0.5).setDepth(6000);
    const c = this.scene.add.text(b.cx, b.cy, `+${xp} EXP`, { ...TEXT, fontSize: '20px', color: '#bfe86a' }).setOrigin(0.5).setDepth(6000);
    this.scene.tweens.add({ targets: [a, c], y: '-=60', alpha: 0, duration: 1400, ease: 'Cubic.easeOut', onComplete: () => { a.destroy(); c.destroy(); } });
  }

  destroy(): void {
    this.sub?.unsubscribe();
    this.harvestSub?.unsubscribe();
    this.timer?.remove();
    for (const b of this.beds) { b.plant?.destroy(); b.label.destroy(); }
    this.beds = [];
  }
}

function p(t: Phaser.GameObjects.Text, s: string, color: string): void {
  if (t.text !== s) t.setText(s);
  t.setColor(color);
}

function fmt(s: number): string {
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, '0')}`;
}
