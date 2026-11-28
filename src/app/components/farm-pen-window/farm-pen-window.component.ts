import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription, interval, merge } from 'rxjs';
import { FarmService, MAX_FARM_ANIMALS } from 'src/app/services/farm.service';
import { ProductDef } from 'src/app/services/farm-config';
import { FARM_ANIMALS, FarmAnimalConfig, farmAnimalSheet } from 'src/app/pnj/farm/farm-animals';

/** Tamaño (px) del retrato de cada animal en la lista. */
const PORTRAIT = 56;

interface AnimalRow {
  cfg: FarmAnimalConfig;
  nameKey: string;
  /** Estilo del retrato: 1.er fotograma «quieto mirando abajo» de su hoja. */
  portrait: Record<string, string>;
  /** Lo que produce (huevo, leche), si produce algo. */
  product: ProductDef | null;
}

interface ProductRow { def: ProductDef; ready: number; producers: number; }

/**
 * Ventana del ESTABLO (construible de Granja, izquierda): compra animales de granja con oro
 * (+), los vende por la mitad (−) y recoge lo que producen (huevos, leche). Los animales
 * pasean por el corral de Asgard. Reusa el marco y la cabecera de la mesa de trabajo.
 */
@Component({
  selector: 'app-farm-pen-window',
  templateUrl: './farm-pen-window.component.html',
  styleUrls: ['../workbench-window/workbench-window.component.scss', './farm-pen-window.component.scss'],
  standalone: false,
})
export class FarmPenWindowComponent implements OnInit, OnDestroy {
  readonly farm = inject(FarmService);
  readonly max = MAX_FARM_ANIMALS;
  counts: Record<string, number> = {};
  total = 0;
  products: ProductRow[] = [];
  coins = 0;
  readyTotal = 0;
  private sub?: Subscription;

  readonly rows: AnimalRow[] = FARM_ANIMALS.map(cfg => {
    const k = PORTRAIT / cfg.size;               // escala del fotograma al retrato
    // Fotograma «quieto, abajo»: hoja en columnas → columna 4, fila 0; en filas → fila 4
    // (o 0 si no tiene filas de quieto).
    const [cx, cy] = cfg.layout === 'cols' ? [4, 0] : [0, cfg.idleFrames ? 4 : 0];
    return {
      cfg,
      nameKey: `FARM_PEN.ANIMAL.${cfg.id.toUpperCase()}`,
      portrait: {
        'background-image': `url(${farmAnimalSheet(cfg)})`,
        'background-size': `${cfg.cols * cfg.size * k}px auto`,
        'background-position': `-${cx * cfg.size * k}px -${cy * cfg.size * k}px`,
      },
      product: this.farm.products.find(p => p.animals.includes(cfg.id)) ?? null,
    };
  }).sort((a, b) => (b.product ? 1 : 0) - (a.product ? 1 : 0));   // primero los que producen

  ngOnInit(): void {
    this.refresh();
    this.sub = merge(this.farm.animals$, interval(1000)).subscribe(() => this.refresh());
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  private refresh(): void {
    this.counts = this.farm.animals$.value;
    this.coins = this.farm.coins;
    this.total = Object.values(this.counts).reduce((a, b) => a + b, 0);
    const now = Date.now();
    this.products = this.farm.products.map(def => ({ def, ready: this.farm.ready(def, now), producers: this.farm.producers(def) }));
    this.readyTotal = this.products.reduce((n, p) => n + p.ready, 0);
  }

  buy(id: string): void { this.farm.buyAnimal(id); }
  sell(id: string): void { this.farm.sellAnimal(id); }
  collect(): void { this.farm.collect(); this.refresh(); }
  trackRow(_: number, r: AnimalRow): string { return r.cfg.id; }
  trackProduct(_: number, p: ProductRow): string { return p.def.id; }
}
