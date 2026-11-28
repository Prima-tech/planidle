import { Component, inject } from '@angular/core';
import { MapUpgradesService, MapUpgradeDef, MapMaterial, MAP_UPGRADES } from 'src/app/services/map-upgrades.service';
import { WorldService } from 'src/app/services/world.service';

/**
 * Ventana de MEJORAS DE MAPA (se abre desde el cofre central del mapa). Diseño A:
 * cabecera metálica (título + material del mapa + progreso), lista con icono en casilla
 * de metal y pestañas flotantes "Por completar" / "Completados" (no acumulativas: cada
 * mejora se completa una vez). Se pagan con el material que sueltan los enemigos del mapa.
 */
@Component({
  selector: 'app-map-chest-window',
  templateUrl: './map-chest-window.component.html',
  styleUrls: ['./map-chest-window.component.scss'],
  standalone: false,
})
export class MapChestWindowComponent {
  private up = inject(MapUpgradesService);
  private world = inject(WorldService);

  tab: 'pending' | 'done' = 'pending';
  readonly total = MAP_UPGRADES.length;

  get mapId(): string { return this.world.currentMap$.value?.id ?? ''; }

  get material(): MapMaterial | null { return this.up.materialFor(this.mapId); }
  get materialCount(): number { return this.up.materialCount(this.mapId); }

  get list(): MapUpgradeDef[] {
    return this.tab === 'pending' ? this.up.pending(this.mapId) : this.up.done(this.mapId);
  }

  get doneCount(): number { return this.up.done(this.mapId).length; }
  get progressPct(): number { return this.total ? (this.doneCount / this.total) * 100 : 0; }
  /** Mejoras que ya se pueden pagar (globo de la pestaña Por completar). */
  get affordableCount(): number { return this.up.pending(this.mapId).filter(u => this.canComplete(u.id)).length; }

  cost(id: string): number { return this.up.cost(id, this.mapId); }
  canComplete(id: string): boolean { return this.up.canComplete(this.mapId, id); }
  missing(id: string): MapUpgradeDef | null { return this.up.missingRequirement(this.mapId, id); }
  /** ¿Falta material? (para pintar el coste en rojo). */
  short(id: string): boolean { return this.materialCount < this.cost(id); }
  /** Solo los efectos numéricos (+1, −1s…) van en chapita; los de desbloqueo ya los dice el nombre. */
  numericEffect(u: MapUpgradeDef): boolean { return /^[+\-−]/.test(u.effect); }
  complete(id: string): void { this.up.complete(this.mapId, id); }

  get canReset(): boolean { return this.up.hasAnyCompleted(this.mapId); }
  reset(): void { this.up.reset(this.mapId); }

  trackUp(_: number, u: MapUpgradeDef): string { return u.id; }
}
