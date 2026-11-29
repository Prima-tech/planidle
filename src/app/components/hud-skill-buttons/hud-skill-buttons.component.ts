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
  itemCount: number[] = Array(10).fill(0);

  readonly slots = this.hudSlots.slots;
  readonly INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
  /** Arco de dentro (4 ranuras) y arco de fuera (6). */
  static readonly INNER = 4;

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

  // ── Modo auto-ataque: fila abajo a la derecha ─────────────────────────────────

  /** Con el auto-ataque activo el botón de atacar se pliega y las habilidades bajan a dos
   *  filas: el arco de dentro (0-3) abajo y el de fuera (4-9) encima, en el orden del arco. */
  get autoRow(): boolean { return this.autoAttack.isEnabled; }

  /** Distancia al borde derecho de la ranura en su fila: solo cuentan las visibles de esa
   *  fila, pegadas a la derecha (right 73: a la izquierda de los tiradores, que a su vez
   *  quedan a la izquierda del candado y del auto-ataque), 52px de paso. */
  rowRight(index: number): number {
    const inner = index < HudSkillButtonsComponent.INNER;
    const visible = this.INDICES.filter(i => this.visibleSlot[i] && (i < HudSkillButtonsComponent.INNER) === inner);
    const k = visible.indexOf(index as typeof this.INDICES[number]);
    return 73 + (visible.length - 1 - k) * 52;
  }

  /** Fila de arriba (arco de fuera) en modo auto-ataque. */
  isOuter(index: number): boolean {
    return index >= HudSkillButtonsComponent.INNER;
  }

  // ── Tiradores: pliegan cada arco con una animación ───────────────────────────

  /** Posición (right/bottom, px) de cada ranura en su arco; como el SCSS (.hud-btn-slot-N). */
  private static readonly ARC_POS: [number, number][] = [
    [142, 8], [135, 57], [101, 91], [52, 98],
    [204, 8], [200, 57], [180, 101], [145, 136], [101, 156], [52, 160],
  ];
  /** Tirador de cada arco (right/bottom, px; 22×46). Con los arcos: a la altura del
   *  ÚLTIMO botón de su arco (slot 3: bottom 98, slot 9: bottom 160), en la columna del
   *  candado y el auto-ataque (mismo centro, right 25). Con el auto-ataque activo: a la
   *  izquierda de esos dos botones, a la altura de su fila. */
  private static readonly TOGGLE_POS: [number, number][] = [[14, 98], [14, 160]];
  private static readonly TOGGLE_POS_AUTO: [number, number][] = [[45, 8], [45, 62]];

  /** Con el auto-ataque activo y el arco ESCONDIDO, el tirador toma la altura del botón que
   *  tiene a su derecha (28px) y se alinea con él: el de abajo con el auto-ataque
   *  (bottom 18) y el de arriba con el candado (bottom 52). */
  private static readonly TOGGLE_POS_AUTO_FOLDED: [number, number][] = [[45, 18], [45, 52]];
  private static readonly TOGGLE_H = 46;
  private static readonly TOGGLE_H_SMALL = 28;

  private toggleSmall(g: number): boolean { return this.autoRow && this.folded[g]; }

  /** right/bottom del tirador del arco g en el modo actual. */
  togglePos(g: number): [number, number] {
    const C = HudSkillButtonsComponent;
    if (!this.autoRow) return C.TOGGLE_POS[g];
    return (this.folded[g] ? C.TOGGLE_POS_AUTO_FOLDED : C.TOGGLE_POS_AUTO)[g];
  }

  /** Alto del tirador (px). */
  toggleH(g: number): number {
    return this.toggleSmall(g) ? HudSkillButtonsComponent.TOGGLE_H_SMALL : HudSkillButtonsComponent.TOGGLE_H;
  }
  private static readonly FOLD_KEY = 'hud_arcs_folded';

  /** Arco plegado: 0 = el de dentro (0-3), 1 = el de fuera (4-9). Se recuerda. */
  folded: boolean[] = this.loadFolded();

  groupOf(index: number): number { return index < HudSkillButtonsComponent.INNER ? 0 : 1; }

  /** ¿Hay alguna ranura visible en ese arco? (si no, su tirador no aparece). */
  hasGroup(g: number): boolean {
    return this.INDICES.some(i => this.visibleSlot[i] && this.groupOf(i) === g);
  }

  toggleFold(g: number): void {
    this.folded[g] = !this.folded[g];
    try { localStorage.setItem(HudSkillButtonsComponent.FOLD_KEY, JSON.stringify(this.folded)); } catch { /* sin almacenamiento */ }
  }

  private loadFolded(): boolean[] {
    try {
      const v = JSON.parse(localStorage.getItem(HudSkillButtonsComponent.FOLD_KEY) ?? 'null');
      if (Array.isArray(v) && v.length === 2) return v.map(Boolean);
    } catch { /* valor corrupto */ }
    return [false, false];
  }

  /** right/bottom actuales de la ranura (arco, o fila en modo auto-ataque). */
  private slotPos(index: number): [number, number] {
    if (this.autoRow) return [this.rowRight(index), this.isOuter(index) ? 62 : 8];
    return HudSkillButtonsComponent.ARC_POS[index];
  }

  /** Vector (px) desde el centro de la ranura hasta el centro de su tirador: al plegarse,
   *  el botón vuela hasta él encogiéndose y girando (como el hub de abajo a la izquierda). */
  foldX(index: number): string {
    const [r] = this.slotPos(index);
    const [tr] = this.togglePos(this.groupOf(index));
    return ((r + 23) - (tr + 11)) + 'px';
  }
  foldY(index: number): string {
    const [, b] = this.slotPos(index);
    const g = this.groupOf(index);
    const [, tb] = this.togglePos(g);
    return ((b + 23) - (tb + this.toggleH(g) / 2)) + 'px';
  }

  /** Retardo escalonado: primero la ranura más cercana a su tirador. */
  foldDelay(index: number): string {
    const g = this.groupOf(index);
    const [tr, tb] = this.togglePos(g);
    const dist = (i: number) => { const [r, b] = this.slotPos(i); return Math.hypot(r + 23 - tr - 11, b - tb); };
    const order = this.INDICES.filter(i => this.visibleSlot[i] && this.groupOf(i) === g)
      .sort((a, b) => dist(a) - dist(b));
    return (Math.max(0, order.indexOf(index as typeof this.INDICES[number])) * 0.05) + 's';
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
    return nodeId ? this.talentService.nodes.find(n => n.id === nodeId) : null;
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
