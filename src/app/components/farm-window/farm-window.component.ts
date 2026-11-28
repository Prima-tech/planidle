import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription, interval, merge } from 'rxjs';
import { FarmService, PlotView } from 'src/app/services/farm.service';
import { GatheringSkillsService } from 'src/app/services/gathering-skills.service';
import { InventoryService } from 'src/app/services/inventory.service';
import { CropDef, cropIcon, seedIcon } from 'src/app/services/farm-config';

/**
 * Ventana del HUERTO de Asgard (skill de Agricultura), a la izquierda como la fragua.
 * Pestañas flotantes: Parcelas (plantar / regar / cosechar) y Semillas (comprar con oro).
 * Reusa el marco y la cabecera de la mesa de trabajo (workbench-window.component.scss).
 */
@Component({
  selector: 'app-farm-window',
  templateUrl: './farm-window.component.html',
  styleUrls: ['../workbench-window/workbench-window.component.scss', './farm-window.component.scss'],
  standalone: false,
})
export class FarmWindowComponent implements OnInit, OnDestroy {
  readonly farm = inject(FarmService);
  private skills = inject(GatheringSkillsService);
  private inventory = inject(InventoryService);

  /** 'huerto' = parcelas (al tocar una tierra de labranza); 'molino' = tienda de semillas. */
  mode: 'huerto' | 'molino' = 'huerto';
  /** Parcela vacía con el selector de semillas abierto. */
  picking: number | null = null;
  plots: PlotView[] = [];
  readyCount = 0;
  private sub?: Subscription;

  readonly cropIcon = cropIcon;
  readonly seedIcon = seedIcon;

  ngOnInit(): void {
    this.refresh();
    // Temporizadores (1 s) + cualquier cambio de parcelas, nivel o inventario (semillas).
    this.sub = merge(interval(1000), this.farm.plots$, this.skills.skills$, this.inventory.changes$)
      .subscribe(() => this.refresh());
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  private refresh(): void {
    this.plots = this.farm.views();
    this.readyCount = this.plots.filter(p => p.unlocked && p.ready).length;
    this.ownedSeeds = this.farm.crops
      .map(crop => ({ crop, qty: this.farm.seedsOf(crop) }))
      .filter(x => x.qty > 0 && this.farm.canUseCrop(x.crop));
    if (this.picking !== null && this.plots[this.picking]?.state) this.picking = null;
  }

  get level() { return this.skills.progress('farming'); }
  expPct(): number { return Math.round(this.level.ratio * 100); }


  /** Semillas que tienes y puedes plantar (para el selector de una parcela vacía).
   *  Cacheadas en refresh(): un getter crearía objetos nuevos en cada detección de cambios,
   *  el *ngFor reharía los botones y se perdería el clic entre pulsar y soltar. */
  ownedSeeds: { crop: CropDef; qty: number }[] = [];

  togglePick(i: number): void { this.picking = this.picking === i ? null : i; this.refresh(); }

  plant(i: number, crop: CropDef): void {
    if (this.farm.plant(i, crop)) this.picking = null;
    this.refresh();
  }

  plantAll(crop: CropDef): void {
    this.farm.plantAll(crop);
    this.picking = null;
    this.refresh();
  }

  water(i: number): void { this.farm.water(i); this.refresh(); }
  harvest(i: number): void { this.farm.harvest(i); this.refresh(); }
  harvestAll(): void { this.farm.harvestAll(); this.refresh(); }
  buy(crop: CropDef, qty: number): void { this.farm.buySeeds(crop, qty); }

  fmtTime(s: number): string {
    const m = Math.floor(s / 60), r = s % 60;
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(r).padStart(2, '0')}`;
  }

  trackPlot(_: number, p: PlotView): number { return p.index; }
  trackCrop(_: number, c: CropDef): string { return c.id; }
  trackSeed(_: number, x: { crop: CropDef }): string { return x.crop.id; }
}

/** Ventana del MOLINO (construible de Granja): la tienda de semillas del huerto. Misma
 *  plantilla y estilos que el huerto, en modo 'molino'. */
@Component({
  selector: 'app-mill-window',
  templateUrl: './farm-window.component.html',
  styleUrls: ['../workbench-window/workbench-window.component.scss', './farm-window.component.scss'],
  standalone: false,
})
export class MillWindowComponent extends FarmWindowComponent {
  override mode: 'huerto' | 'molino' = 'molino';
}
