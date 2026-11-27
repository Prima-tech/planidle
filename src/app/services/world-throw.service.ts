import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { CdkDrag, CdkDragEnd, CdkDragRelease } from '@angular/cdk/drag-drop';
import { InventoryItem, InventoryService } from './inventory.service';
import { TownChestService } from './town-chest.service';
import { EquipmentService } from './equipment.service';
import { GatheringEquipmentService } from './gathering-equipment.service';
import { ForgeService } from './forge.service';
import { BuildShopService } from './build-shop.service';
import { GameSettingsService } from './game-settings.service';

/**
 * Tirar objetos al suelo arrastrándolos fuera de cualquier menú.
 *
 * Cualquier `cdkDrag` de objeto (inventario, cofre, equipo, recolección, fundición,
 * venta de la tienda) llama a `onReleased`/`onEnded`. Si el puntero se suelta sobre
 * el canvas del mapa (no sobre un panel ni un botón del HUD), el objeto se quita de
 * su origen y se lanza al suelo lejos del jugador (`InventoryService.throwToWorld$`,
 * lo escucha GameScene). Queda en el mapa hasta que se recoge pasando por encima o
 * hasta cambiar de mapa (la escena se reinicia y el suelo se vacía).
 *
 * CDK emite `ended` justo antes de `dropped` (tras animar la vuelta a la celda), así
 * que el drop list de origen recibe un `dropped` sobre sí mismo: sus handlers deben
 * ignorarlo con `wasThrown(event.item)`.
 */
@Injectable({ providedIn: 'root' })
export class WorldThrowService {
  private inventory = inject(InventoryService);
  private townChest = inject(TownChestService);
  private equipment = inject(EquipmentService);
  private gathering = inject(GatheringEquipmentService);
  private forge     = inject(ForgeService);
  private buildShop = inject(BuildShopService);
  private settings  = inject(GameSettingsService);

  private thrownDrag: CdkDrag | null = null;

  /** Objeto a la espera de confirmar en el modal (ThrowConfirmModalComponent). */
  readonly pending$ = new BehaviorSubject<{ data: any; item: InventoryItem } | null>(null);

  /** Al soltar: si cae sobre el mapa y se tira sin preguntar, oculta la vista previa
   *  para que no vuelva volando a la celda. Si hay que preguntar, vuelve a su sitio. */
  onReleased(e: CdkDragRelease): void {
    if (this.settings.throwNoConfirm && this.canThrowAt(e.event)) document.body.classList.add('world-throwing');
  }

  onEnded(e: CdkDragEnd): void {
    document.body.classList.remove('world-throwing');
    this.thrownDrag = null;
    if (!this.canThrowAt(e.event)) return;
    const data = e.source.data;
    const item: InventoryItem | undefined = data?.item;
    if (!item) return;
    this.thrownDrag = e.source;   // el `dropped` que sigue sobre el origen se ignora
    if (this.settings.throwNoConfirm) this.throwNow(data, item);
    else this.pending$.next({ data: { ...data }, item });
  }

  /** Modal: tirar. `dontAsk` = check «No volver a preguntar» (activa el ajuste). */
  confirmPending(dontAsk: boolean): void {
    const p = this.pending$.value;
    this.pending$.next(null);
    if (dontAsk) this.settings.setThrowNoConfirm(true);
    if (p && this.inventory.canThrowToWorld()) this.throwNow(p.data, p.item);
  }

  cancelPending(): void {
    this.pending$.next(null);
  }

  private throwNow(data: any, item: InventoryItem): void {
    if (!this.removeFromSource(data)) return;
    this.inventory.throwToWorld(item);
  }

  /** True si este drag acaba de tirarse al suelo (el `dropped` que le sigue debe ignorarse). */
  wasThrown(drag: CdkDrag): boolean {
    return !!drag && drag === this.thrownDrag;
  }

  private canThrowAt(ev: MouseEvent | TouchEvent | PointerEvent): boolean {
    if (this.pending$.value) return false;                 // ya hay uno esperando confirmación
    if (!this.inventory.canThrowToWorld()) return false;   // sin mapa activo (p.ej. Modo Exploración)
    const p = this.clientPoint(ev);
    if (!p) return false;
    const el = document.elementFromPoint(p.x, p.y) as HTMLElement | null;
    return !!el && el.tagName === 'CANVAS' && !!el.closest('#game');
  }

  private clientPoint(ev: any): { x: number; y: number } | null {
    const t = ev?.changedTouches?.[0] ?? ev?.touches?.[0];
    if (t) return { x: t.clientX, y: t.clientY };
    if (typeof ev?.clientX === 'number') return { x: ev.clientX, y: ev.clientY };
    return null;
  }

  private removeFromSource(data: any): boolean {
    switch (data.sourceContext) {
      case 'inventory':
        this.inventory.removeRequest$.next({ tabIndex: data.tabIndex, row: data.row, col: data.col });
        return true;
      case 'chest':
        this.townChest.removeRequest$.next({ tabIndex: data.tabIndex, row: data.row, col: data.col });
        return true;
      case 'equipment':
        return !!this.equipment.unequip(data.slotId);
      case 'gathering':
        return !!this.gathering.unequip(data.slotId);
      case 'forge':
        this.forge.removeCell(data.grid, data.index);
        return true;
      case 'shop-sell':
        this.buildShop.requestSellRemove(data.row, data.col);
        return true;
      default:
        return false;
    }
  }
}
