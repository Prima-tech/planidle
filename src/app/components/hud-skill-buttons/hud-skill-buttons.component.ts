import { Component, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { AdminService } from 'src/app/services/admin.service';
import { Subscription } from 'rxjs';
import { HudSkillSlotsService } from 'src/app/services/hud-skill-slots.service';
import { TalentService } from 'src/app/services/talent.service';
import { SkillActivationService } from 'src/app/services/skill-activation.service';
import { SkillEquipService } from 'src/app/services/skill-equip.service';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { GlobalTalentsService } from 'src/app/services/global-talents.service';
import { SKILL_REGISTRY } from 'src/app/services/skill-config';
import { AutoAttackService } from 'src/app/services/auto-attack.service';
import { ModalContainerComponent } from '../modal-container/modal-container.component';
import { SkillSlotsPanelComponent } from '../skill-slots-panel/skill-slots-panel.component';
import { ConsumableService } from 'src/app/services/consumable.service';
import { InventoryService } from 'src/app/services/inventory.service';

@Component({
  selector: 'app-hud-skill-buttons',
  templateUrl: './hud-skill-buttons.component.html',
  styleUrls: ['./hud-skill-buttons.component.scss'],
  standalone: false,
})
export class HudSkillButtonsComponent implements OnInit, OnDestroy {
  @ViewChild('hudModal') hudModal!: ModalContainerComponent;

  private hudSlots        = inject(HudSkillSlotsService);
  private talentService   = inject(TalentService);
  private skillActivation = inject(SkillActivationService);
  private skillEquip      = inject(SkillEquipService);
  private playerState     = inject(PlayerStateService);
  private globalTalents   = inject(GlobalTalentsService);
  private admin           = inject(AdminService);
  private autoAttack      = inject(AutoAttackService);
  private consumables     = inject(ConsumableService);
  private inventory       = inject(InventoryService);

  /** Existencias de la poción de cada ranura (0 en ranuras de habilidad). */
  itemCount: number[] = this.hudSlots.slots.map(() => 0);

  readonly slots = this.hudSlots.slots;
  readonly INDICES: number[] = this.hudSlots.slots.map((_, i) => i);

  /** Ranuras del HUD visibles: cada una la desbloquea su nodo de Ataque (talentos
   *  globales). Si el nodo no está activo, la ranura no aparece. Se recalcula al cambiar
   *  los talentos globales (changes$). */
  visibleSlot: boolean[] = this.INDICES.map(() => false);

  private currentMp = 0;

  cdAngles:  number[] = this.INDICES.map(() => 0);
  cdSeconds: string[] = this.INDICES.map(() => '');

  private cdInterval: ReturnType<typeof setInterval> | null = null;
  private longPressTimer: any = null;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.subs.push(
      this.skillEquip.hudEquip$.subscribe(({ index, nodeId }) => {
        this.hudSlots.set(index, nodeId);
        this.refreshItemCounts();
      }),
      this.inventory.changes$.subscribe(() => this.refreshItemCounts())
    );
    this.subs.push(
      this.skillEquip.closeSkillPanels$.subscribe(() => {
        if (this.hudModal?.isOpenModal()) this.hudModal.close();
      })
    );
    this.subs.push(
      this.skillActivation.activate$.subscribe(() => this.startCdLoop())
    );
    this.subs.push(
      this.playerState.state$.subscribe(s => this.currentMp = s.mp)
    );
    // Visibilidad de las ranuras según los talentos globales de Ataque.
    this.subs.push(
      this.globalTalents.changes$.subscribe(() => this.refreshVisibleSlots()),
      this.talentService.changes$.subscribe(() => this.refreshVisibleSlots()),
      this.admin.isAdmin$.subscribe(() => this.refreshVisibleSlots())
    );
    this.refreshVisibleSlots();
    this.refreshItemCounts();
    this.startCdLoop();
  }

  // ── Pociones en ranuras ──────────────────────────────────────────────────────

  /** Nombre del objeto de la ranura (poción), o null si es una habilidad o está vacía. */
  itemName(index: number): string | null {
    return this.consumables.itemNameOf(this.slots[index]);
  }

  private refreshItemCounts(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const name = this.itemName(i);
      this.itemCount[i] = name ? this.consumables.count(name) : 0;
    }
  }

  // ── Páginas: un solo arco de 4, se cambia de página con el botón ─────────────

  /** Páginas disponibles (con alguna ranura abierta) y la que está a la vista. */
  get pages(): number[] { return this.hudSlots.pages(); }
  get page(): number { return this.hudSlots.page; }
  /** Posición (1…n) de la página a la vista, para la etiqueta del botón. */
  get pageNumber(): number { return this.pages.indexOf(this.page) + 1; }

  /** Ranuras a la vista: las abiertas de la página actual, de la última a la primera
   *  (mismo orden de pintado que antes: la primera queda encima). */
  get shownSlots(): number[] { return this.hudSlots.pageIndices().reverse(); }

  /** Puesto de la ranura en el arco (0 = abajo, junto al pulgar … 3 = arriba). */
  posOf(index: number): number { return index % HudSkillSlotsService.PAGE_SIZE; }

  nextPage(): void {
    this.hudSlots.nextPage();
    this.startCdLoop();   // la página nueva puede tener recargas en marcha
  }

  trackSlot(_: number, index: number): number { return index; }

  // ── Modo auto-ataque: fila abajo a la derecha ─────────────────────────────────

  /** Con el auto-ataque activo el botón de atacar se pliega y las habilidades de la página
   *  bajan a una fila, en el orden del arco. */
  get autoRow(): boolean { return this.autoAttack.isEnabled; }

  /** Distancia al borde derecho de la ranura en la fila: las de la página, pegadas a la
   *  derecha (a la izquierda del candado y del auto-ataque y, si hay más de una página,
   *  del botón de página), 56px de paso. */
  rowRight(index: number): number {
    const shown = this.hudSlots.pageIndices();
    const k = shown.indexOf(index);
    const start = this.pages.length > 1 ? 79 : 48;
    return start + (shown.length - 1 - k) * 56;
  }

  private refreshVisibleSlots(): void {
    for (let i = 0; i < this.slots.length; i++) {
      this.visibleSlot[i] = this.hudSlots.isOpen(i);
    }
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    if (this.cdInterval) clearInterval(this.cdInterval);
    if (this.longPressTimer) clearTimeout(this.longPressTimer);
  }

  // ── Iconos ───────────────────────────────────────────────────────────────────

  iconOf(index: number): string | null {
    const item = this.itemName(index);
    if (item) return this.consumables.catalogEntry(item)?.icon ?? null;
    const node = this.nodeAt(index);
    return SKILL_REGISTRY[node?.effect?.ability ?? '']?.iconPath ?? null;
  }

  ionIconOf(index: number): string | null {
    return this.nodeAt(index)?.icon ?? null;
  }

  /** Clase de color del orbe según el elemento de la habilidad (derivado del id /
   *  iconPath de la familia). Vacío → azul por defecto (ranura vacía, dash, etc.). */
  elemClass(index: number): string {
    // Pociones: aro rojo (vida) o azul (maná).
    const item = this.itemName(index);
    if (item) return this.consumables.catalogEntry(item)?.stats?.['mana'] ? 'elem-water' : 'elem-blood';
    const ability = this.nodeAt(index)?.effect?.ability ?? '';
    if (!ability) return '';
    const s = (ability + ' ' + (this.iconOf(index) ?? '')).toLowerCase();
    if (/blood/.test(s)) return 'elem-blood';
    if (/fire|lava|magma|phoenix|fenix|flower|pillar|hurricane|explos/.test(s)) return 'elem-fire';
    if (/water|ice|snow|kraken|geyser/.test(s)) return 'elem-water';
    if (/smoke|smoker|ghost/.test(s)) return 'elem-shadow';
    if (/slash|attack|warrior/.test(s)) return 'elem-physical';
    return '';
  }

  private nodeAt(index: number) {
    const nodeId = this.slots[index];
    // Una habilidad que el personaje aún no tiene (p. ej. Custom por debajo de su nivel)
    // no se pinta ni se lanza aunque se quedara puesta en el botón.
    if (!nodeId || !this.talentService.isUnlocked(nodeId)) return null;
    return this.talentService.nodes.find(n => n.id === nodeId);
  }

  // ── Touch ────────────────────────────────────────────────────────────────────

  onTouchStart(index: number): void {
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      this.openPicker(index);
    }, 450);
  }

  get editMode(): boolean { return this.skillEquip.hudEditMode; }

  onTouchEnd(index: number): void {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
      if (this.editMode || !this.slots[index]) {
        this.openPicker(index);
      } else {
        this.activate(index);
      }
    }
  }

  onTouchCancel(): void {
    if (this.longPressTimer) { clearTimeout(this.longPressTimer); this.longPressTimer = null; }
  }

  // ── Picker ───────────────────────────────────────────────────────────────────

  openPicker(index: number): void {
    // Cerrar ANTES de fijar la ranura: el cierre (onPanelClosed) la limpia.
    if (this.hudModal.isOpenModal()) this.hudModal.close();
    this.skillEquip.activeSlot = -(index + 1);
    this.hudModal.open(SkillSlotsPanelComponent, 'skill-slots');
  }

  /** Ventana de habilidades cerrada (X, tocar el mapa o al equipar): cierra también su
   *  ficha «más info» y olvida la ranura/habilidad elegidas. */
  onPanelClosed(): void {
    this.skillEquip.closeSkillPanels$.next();
  }

  // ── Activación ───────────────────────────────────────────────────────────────

  private activate(index: number): void {
    const item = this.itemName(index);
    if (item) {
      if (this.consumables.useFromHud(item)) this.startCdLoop();
      return;
    }
    const node = this.nodeAt(index);
    if (!node?.effect?.ability) return;
    if (this.noMana(index)) return;   // sin maná suficiente → no se lanza
    this.skillActivation.request(node.effect.ability, node.effect.base);
    this.startCdLoop();
  }

  /** true si la habilidad del slot tiene un coste de maná mayor que el maná actual. */
  noMana(index: number): boolean {
    // Poción sin existencias: mismo aspecto apagado (no se puede usar).
    if (this.itemName(index)) return this.itemCount[index] <= 0;
    const ability = this.nodeAt(index)?.effect?.ability;
    const cost = ability ? SKILL_REGISTRY[ability]?.manaCost ?? 0 : 0;
    return cost > 0 && this.currentMp < cost;
  }

  // ── Cooldown ─────────────────────────────────────────────────────────────────

  private startCdLoop(): void {
    if (this.cdInterval) return;
    this.cdInterval = setInterval(() => {
      let anyActive = false;
      for (let i = 0; i < this.slots.length; i++) {
        const item = this.itemName(i);
        if (item) {
          const r = this.consumables.cooldownRatio(item), sec = this.consumables.cooldownRemaining(item);
          this.cdAngles[i]  = r * 360;
          this.cdSeconds[i] = sec > 0 ? (sec >= 1 ? String(Math.ceil(sec)) : sec.toFixed(1)) : '';
          if (r > 0) anyActive = true;
          continue;
        }
        const ability = this.nodeAt(i)?.effect?.ability ?? null;
        if (!ability) { this.cdAngles[i] = 0; this.cdSeconds[i] = ''; continue; }
        const ratio = this.skillActivation.cooldownRatio(ability);
        const secs  = this.skillActivation.cooldownRemaining(ability);
        this.cdAngles[i]  = ratio * 360;
        this.cdSeconds[i] = secs > 0 ? (secs >= 1 ? String(Math.ceil(secs)) : secs.toFixed(1)) : '';
        if (ratio > 0) anyActive = true;
      }
      if (!anyActive) { clearInterval(this.cdInterval!); this.cdInterval = null; }
    }, 50);
  }
}
