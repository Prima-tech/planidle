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
import { ModalContainerComponent } from '../modal-container/modal-container.component';
import { SkillSlotsPanelComponent } from '../skill-slots-panel/skill-slots-panel.component';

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

  readonly slots = this.hudSlots.slots;
  readonly INDICES = [0, 1, 2, 3] as const;

  /** Ranuras del HUD visibles: cada una la desbloquea su nodo de Ataque (talentos
   *  globales). Si el nodo no está activo, la ranura no aparece. Se recalcula al cambiar
   *  los talentos globales (changes$). */
  visibleSlot: boolean[] = [false, false, false, false];

  private currentMp = 0;

  cdAngles:  number[] = [0, 0, 0, 0];
  cdSeconds: string[] = ['', '', '', ''];

  private cdInterval: ReturnType<typeof setInterval> | null = null;
  private longPressTimer: any = null;
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.subs.push(
      this.skillEquip.hudEquip$.subscribe(({ index, nodeId }) => {
        this.hudSlots.set(index, nodeId);
      })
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
    this.startCdLoop();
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
    const node = this.nodeAt(index);
    return SKILL_REGISTRY[node?.effect?.ability ?? '']?.iconPath ?? null;
  }

  ionIconOf(index: number): string | null {
    return this.nodeAt(index)?.icon ?? null;
  }

  /** Clase de color del orbe según el elemento de la habilidad (derivado del id /
   *  iconPath de la familia). Vacío → azul por defecto (ranura vacía, dash, etc.). */
  elemClass(index: number): string {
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
    const node = this.nodeAt(index);
    if (!node?.effect?.ability) return;
    if (this.noMana(index)) return;   // sin maná suficiente → no se lanza
    this.skillActivation.request(node.effect.ability, node.effect.base);
    this.startCdLoop();
  }

  noTarget(index: number): boolean {
    const ability = this.nodeAt(index)?.effect?.ability;
    return !!ability && this.cdAngles[index] === 0 && !this.skillActivation.hasTarget(ability);
  }

  /** true si la habilidad del slot tiene un coste de maná mayor que el maná actual. */
  noMana(index: number): boolean {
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
