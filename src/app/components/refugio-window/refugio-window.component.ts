import { Component, inject } from '@angular/core';
import { RefugioService, RefugioUpgradeDef } from 'src/app/services/refugio.service';
import { MapUpgradesService, MapUpgradeDef, MapMaterial, REFUGIO_MAP_ID } from 'src/app/services/map-upgrades.service';

/**
 * Ventana del REFUGIO de 1-1 (capítulo 2): mejoras que se compran una vez con materiales
 * y valen para todos los personajes. Además lleva las MEJORAS DE MAPA de 1-1 (allí no hay
 * cofre central; cuestan 1 Ojo de Slime cada una). Dos pestañas: "Por hacer" y
 * "Completadas". Reusa el marco y los estilos de la ventana del cofre del mapa.
 */
@Component({
  selector: 'app-refugio-window',
  templateUrl: './refugio-window.component.html',
  styleUrls: ['../map-chest-window/map-chest-window.component.scss', './refugio-window.component.scss'],
  standalone: false,
})
export class RefugioWindowComponent {
  readonly refugio = inject(RefugioService);
  readonly mapUp = inject(MapUpgradesService);
  readonly mapId = REFUGIO_MAP_ID;
  tab: 'pending' | 'done' = 'pending';

  get list(): RefugioUpgradeDef[] { return this.tab === 'pending' ? this.refugio.pending() : this.refugio.done(); }
  get mapList(): MapUpgradeDef[] {
    return this.tab === 'pending' ? this.mapUp.pending(this.mapId) : this.mapUp.done(this.mapId);
  }
  get material(): MapMaterial | null { return this.mapUp.materialFor(this.mapId); }
  get materialCount(): number { return this.mapUp.materialCount(this.mapId); }

  buy(u: RefugioUpgradeDef): void { this.refugio.buy(u); }
  mapCost(id: string): number { return this.mapUp.cost(id, this.mapId); }
  canCompleteMap(id: string): boolean { return this.mapUp.canComplete(this.mapId, id); }
  completeMap(id: string): void { this.mapUp.complete(this.mapId, id); }
}
