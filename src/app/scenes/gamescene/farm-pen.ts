// Corral de Asgard: los animales de granja que el jugador saca desde el menú Granja de la
// botonera (FarmService.animals). Pasean por la zona «granja» pintada en dradis o, si
// Asgard no la tiene, por el rectángulo por defecto (FARM_PEN_DEFAULT). Se sincroniza en
// vivo: al pulsar + en el menú aparece el animal; al pulsar −, desaparece uno.

import { Subscription } from 'rxjs';
import type { FarmService } from 'src/app/services/farm.service';
import { FarmAnimal, createFarmAnimal } from 'src/app/pnj/farm/farm-animals';

/** Corral por defecto en Asgard (casillas): libre en el mapa de dradis, bajo el huerto. */
export const FARM_PEN_DEFAULT = { x: 24, y: 44, w: 10, h: 7 };

export class FarmPen {
  private animals: FarmAnimal[] = [];
  private sub?: Subscription;
  private area: Set<string>;
  private tiles: { x: number; y: number }[];

  constructor(
    private scene: Phaser.Scene,
    farm: FarmService,
    zoneTiles: { x: number; y: number }[] | null,
    private blocked: Set<string>,
  ) {
    if (zoneTiles?.length) {
      this.tiles = zoneTiles;
    } else {
      const d = FARM_PEN_DEFAULT;
      this.tiles = [];
      for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) this.tiles.push({ x, y });
    }
    this.area = new Set(this.tiles.map(t => `${t.x},${t.y}`));
    this.sub = farm.animals$.subscribe(counts => this.sync(counts));
    scene.events.once('shutdown', () => this.destroy());
  }

  /** Ajusta los sprites a las cantidades pedidas (crea o quita los que sobren/falten). */
  private sync(counts: Record<string, number>): void {
    const have: Record<string, FarmAnimal[]> = {};
    for (const a of this.animals) (have[a.id] ??= []).push(a);
    const ids = new Set([...Object.keys(counts), ...Object.keys(have)]);
    for (const id of ids) {
      const want = counts[id] ?? 0;
      const list = have[id] ?? [];
      for (let i = list.length; i < want; i++) {
        const a = createFarmAnimal(this.scene, id, this.freeTile(), this.area, this.blocked);
        if (a) this.animals.push(a);
      }
      for (let i = want; i < list.length; i++) {
        list[i].destroy();
        this.animals.splice(this.animals.indexOf(list[i]), 1);
      }
    }
  }

  private freeTile(): { x: number; y: number } {
    const free = this.tiles.filter(t => !this.blocked.has(`${t.x},${t.y}`));
    const pool = free.length ? free : this.tiles;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** Animales vivos (sólidos para el jugador). */
  get list(): readonly FarmAnimal[] { return this.animals; }

  update(delta: number, player?: { x: number; y: number }): void {
    for (const a of this.animals) a.update(delta, player);
  }

  destroy(): void {
    this.sub?.unsubscribe();
    for (const a of this.animals) a.destroy();
    this.animals = [];
  }
}
