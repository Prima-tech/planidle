import { Component, ElementRef, inject, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { InventoryService } from 'src/app/services/inventory.service';
import { ConsumableService, HUD_ITEM_PREFIX } from 'src/app/services/consumable.service';
import { TalentService, TalentNodeConfig, TALENT_NODES_WARRIOR, TALENT_NODES_SMOKE, TALENT_NODES_FLAME, TALENT_NODES_BLOOD, CUSTOM_TAB_NODE_IDS } from 'src/app/services/talent.service';
import { SkillEquipService } from 'src/app/services/skill-equip.service';
import { SKILL_REGISTRY } from 'src/app/services/skill-config';
import { PanelStateService } from 'src/app/services/panel-state.service';
import { HudSkillSlotsService } from 'src/app/services/hud-skill-slots.service';

export type SkillTab = 'custom' | 'warrior' | 'smoker' | 'fire' | 'blood' | 'other' | 'inventory';

/** Objeto del inventario en la pestaña Inventario (agrupado por nombre). */
export interface InvEntry { name: string; icon: string; count: number; rarity?: string; equippable: boolean; }

const WARRIOR_IDS = new Set(TALENT_NODES_WARRIOR.map(n => n.id));
const SMOKER_IDS  = new Set(TALENT_NODES_SMOKE.map(n => n.id));   // pestaña "Humo": solo los 4 assets nuevos
const FIRE_IDS    = new Set(TALENT_NODES_FLAME.map(n => n.id));   // pestaña "Fuego": solo los assets nuevos
const BLOOD_IDS   = new Set(TALENT_NODES_BLOOD.map(n => n.id));   // pestaña "Sangre": solo los assets nuevos

@Component({
  selector: 'app-skill-slots-panel',
  templateUrl: './skill-slots-panel.component.html',
  styleUrls: ['./skill-slots-panel.component.scss'],
  standalone: false
})
export class SkillSlotsPanelComponent implements OnInit, OnDestroy {
  private talentService     = inject(TalentService);
  private skillEquipService = inject(SkillEquipService);
  private panelState        = inject(PanelStateService);
  private hudSlots          = inject(HudSkillSlotsService);
  private el                = inject(ElementRef);
  private inventory         = inject(InventoryService);
  private consumables       = inject(ConsumableService);
  private invSub?: Subscription;

  /** Pestaña Inventario: un hueco por objeto distinto (pilas sumadas). Los que se pueden
   *  equipar en el HUD (hoy solo pociones) van primero; el resto, apagados. */
  invItems: InvEntry[] = [];

  /** Ficha «más info» (bocadillo de objeto) pegada a la izquierda de la ventana. */
  detailStyle: { [key: string]: string } = {};

  activeTab: SkillTab = 'custom';

  readonly tabs: { id: SkillTab; icon: string; label: string }[] = [
    { id: 'custom',  icon: 'star-outline',                label: 'SKILLS.CUSTOM' },
    { id: 'warrior', icon: 'flash-outline',               label: 'SKILLS.WARRIOR' },
    { id: 'smoker',  icon: 'cloud-outline',               label: 'SKILLS.SMOKER' },
    { id: 'fire',    icon: 'flame-outline',               label: 'SKILLS.FIRE' },
    { id: 'blood',   icon: 'water-outline',               label: 'SKILLS.BLOOD' },
    { id: 'other',   icon: 'ellipsis-horizontal-outline', label: 'SKILLS.OTHER' },
    { id: 'inventory', icon: 'bag-handle-outline',          label: 'SKILLS.INVENTORY' },
  ];

  get tabLabelKey(): string {
    return this.tabs.find(t => t.id === this.activeTab)?.label ?? 'SKILLS.WARRIOR';
  }

  ngOnInit(): void {
    const saved = this.panelState.get<SkillTab>('skillSlots.tab', 'custom');
    const valid: SkillTab[] = ['custom', 'warrior', 'smoker', 'fire', 'blood', 'other', 'inventory'];
    this.activeTab = valid.includes(saved) ? saved : 'custom';
    this.refreshInventory();
    this.invSub = this.inventory.changes$.subscribe(() => this.refreshInventory());  // tolera valores antiguos
  }

  ngOnDestroy(): void {
    this.invSub?.unsubscribe();
  }

  private refreshInventory(): void {
    const byName = new Map<string, InvEntry>();
    for (const tab of this.inventory.getSnapshot())
      for (const row of tab)
        for (const it of row) {
          if (!it) continue;
          const e = byName.get(it.name);
          if (e) { e.count += it.sum ?? 1; continue; }
          byName.set(it.name, {
            name: it.name, icon: it.icon ?? '', count: it.sum ?? 1, rarity: it.rarity,
            equippable: this.consumables.isEquippable(it),
          });
        }
    this.invItems = [...byName.values()].sort((a, b) => Number(b.equippable) - Number(a.equippable));
  }

  /** Equipa un objeto (poción) en la ranura del HUD desde la que se abrió la ventana. */
  equipItem(entry: InvEntry): void {
    const slot = this.skillEquipService.activeSlot;
    if (!entry.equippable || !this.isHudSlot || slot == null) return;
    this.skillEquipService.equip(slot, HUD_ITEM_PREFIX + entry.name);
  }

  get abilities(): TalentNodeConfig[] {
    // Juego normal: solo las habilidades desbloqueadas. Admin: todas (isUnlocked lo cubre).
    const all = this.talentService.nodes.filter(n => n.effect.type === 'ability' && this.talentService.isUnlocked(n.id));
    // «Custom» primero: los ataques hechos a medida. No se repiten en las demás pestañas.
    if (this.activeTab === 'custom')  return all.filter(n => CUSTOM_TAB_NODE_IDS.has(n.id));
    if (this.activeTab === 'warrior') return all.filter(n => WARRIOR_IDS.has(n.id) && !CUSTOM_TAB_NODE_IDS.has(n.id));
    if (this.activeTab === 'smoker')  return all.filter(n => SMOKER_IDS.has(n.id));
    if (this.activeTab === 'fire')    return all.filter(n => FIRE_IDS.has(n.id));
    if (this.activeTab === 'blood')   return all.filter(n => BLOOD_IDS.has(n.id));
    // "otras": todo lo que no está en una pestaña propia
    return all.filter(n => !CUSTOM_TAB_NODE_IDS.has(n.id) && !WARRIOR_IDS.has(n.id) && !SMOKER_IDS.has(n.id) && !FIRE_IDS.has(n.id) && !BLOOD_IDS.has(n.id));
  }

  get selectedId(): string | null {
    return this.skillEquipService.selectedAbilityId;
  }

  setTab(tab: SkillTab) {
    this.activeTab = tab;
    this.panelState.set('skillSlots.tab', tab);
  }

  iconOf(ability: TalentNodeConfig): string | null {
    return SKILL_REGISTRY[ability.effect.ability ?? '']?.iconPath ?? null;
  }


  /** Pulsar una habilidad abre su ficha; pulsarla otra vez la cierra (como los objetos). */
  select(ability: TalentNodeConfig) {
    const same = this.skillEquipService.selectedAbilityId === ability.id;
    this.skillEquipService.selectedAbilityId = same ? null : ability.id;
    if (same) return;
    // A la IZQUIERDA de la ventana, por fuera de sus pestañas flotantes (34px + 5px de
    // separación), alineada con su borde superior.
    const host = (this.el.nativeElement as HTMLElement).getBoundingClientRect();
    const right = window.innerWidth - host.left + 34 + 5 + 8;
    const top = Math.max(8, host.top);
    this.detailStyle = { top: top + 'px', right: right + 'px' };
  }

  get isHudSlot(): boolean {
    return (this.skillEquipService.activeSlot ?? 0) < 0;
  }

  get hudSlotFilled(): boolean {
    const slot = this.skillEquipService.activeSlot;
    if (!this.isHudSlot || slot == null) return false;
    const index = Math.abs(slot) - 1;
    return !!this.hudSlots.slots[index];
  }

  clearSlot(): void {
    const slot = this.skillEquipService.activeSlot;
    if (!this.isHudSlot || slot == null) return;
    const index = Math.abs(slot) - 1;
    this.hudSlots.set(index, null);
    this.skillEquipService.closeSkillPanels$.next();
  }
}
