import { WorldThrowService } from '../../services/world-throw.service';
import { Component, ElementRef, HostListener, inject, OnDestroy, OnInit } from '@angular/core';
import { combineLatest, map } from 'rxjs';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { EquipmentService, EquipmentSlot } from 'src/app/services/equipment.service';
import { GatheringEquipmentService, GatheringSlot } from 'src/app/services/gathering-equipment.service';
import { GatheringSkillsService, GATHERING_SKILLS, GatheringSkillId } from 'src/app/services/gathering-skills.service';
import { ChopEnergyService } from 'src/app/services/chop-energy.service';
import { WOOD_TIERS } from 'src/app/scenes/gamescene/tree-species';
import { InventoryItem, InventoryService } from 'src/app/services/inventory.service';
import { CharacterStatsService, BaseStats, DefenseBreakdown, EvasionBreakdown, CritChanceBreakdown, CritDamageBreakdown, MagicDamageBreakdown, RegenBreakdown, DropRateBreakdown } from 'src/app/services/character-stats.service';
import { PlayerStateService, expNeeded, MAX_LEVEL } from 'src/app/services/player-state.service';
import { TalentService, TalentNodeConfig, TALENT_TREES, TalentTreeConfig, TalentTreeId, TalentBranch } from 'src/app/services/talent.service';
import { SKILL_REGISTRY } from 'src/app/services/skill-config';
import { AdminService } from 'src/app/services/admin.service';
import { PanelStateService } from 'src/app/services/panel-state.service';
import { EquipmentPanelService } from 'src/app/services/equipment-panel.service';
import { NotificationBadgeService } from 'src/app/services/notification-badge.service';
import { AchievementService, AchievementDef, AchievementGroup, ACHIEVEMENTS } from 'src/app/services/achievement.service';
import { QuestService, QuestDef, NPC_PORTRAITS, equipItemsOf } from 'src/app/services/quest.service';
import { DialogueService } from 'src/app/services/dialogue.service';
import { TranslateService } from '@ngx-translate/core';
import { ITEM_CATALOG, hydrateItem } from 'src/app/physics/griddrops';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { AsgardService } from 'src/app/services/asgard';
import { HudSkillSlotsService } from 'src/app/services/hud-skill-slots.service';

/** Árbol de talentos ya colocado para pintarlo (posiciones en px). */
interface TalentLadderLine { from: string; to: string; d: string; }
interface TalentLadder {
  nodes: { id: string; node: TalentNodeConfig; x: number; y: number; ability: boolean }[];
  lines: TalentLadderLine[];
}

/** Origen de un trozo del desglose (color de la barra segmentada). */
type OvKind = 'base' | 'attr' | 'equip' | 'talent' | 'buff' | 'pct';
interface OvStat {
  id: string; label: string; icon: string; color: string; value: string;
  parts: { label: string; text: string; kind: OvKind; w: number }[];
  note?: { label: string; text: string };
}

@Component({
  selector: 'app-equipment',
  templateUrl: './equipment.component.html',
  styleUrls: ['./equipment.component.scss'],
  standalone: false,
})
export class EquipmentComponent implements OnInit, OnDestroy {

  private panelState = inject(PanelStateService);
  worldThrow = inject(WorldThrowService);
  private hudSlots = inject(HudSkillSlotsService);
  private equipPanel = inject(EquipmentPanelService);
  private el = inject(ElementRef);
  badges = inject(NotificationBadgeService);
  achievements = inject(AchievementService);
  quests = inject(QuestService);
  private playerBridge = inject(PlayerBridgeService);
  private asgard = inject(AsgardService);
  admin = inject(AdminService);
  private dialogue = inject(DialogueService);
  private translate = inject(TranslateService);

  // Cooldown de la poción auto-equipada (overlay sobre el slot)
  potionCdActive = false;
  potionCdRatio = 1;
  potionCdSeconds = 0;
  private potionCdInterval: any;

  private _activeTab = 0;
  get activeTab(): number { return this._activeTab; }
  set activeTab(v: number) {
    this._activeTab = v;
    this.panelState.set('equip.tab', v);
    this.equipPanel.tab = v;
    if (v !== 4) this.selectedNodeId = null;
    this.selectedEquippedItem = null;   // al cambiar de pestaña se cierra la ficha
    if (v !== 0) this.showGathering = false;
    // Al abrir Atributos ya has «visto» el punto nuevo: se apaga su aviso.
    if (v === 8) this.badges.clear('equip.stats');
    if (v !== 5) { this.selectedAch = null; this.expandedAchId = null; }
    if (v === 5) { this.badges.clear('equip.achievements'); this.pickDefaultAch(); }
  }

  // ── Skills de recolección (tab 7) ────────────────────────────────────────────

  /** Sub-pestañas: una por skill (minería, tala…). */
  readonly gatheringSkillTabs = GATHERING_SKILLS;
  activeSkillTab: GatheringSkillId = GATHERING_SKILLS[0].id;

  selectSkillTab(id: GatheringSkillId): void {
    this.activeSkillTab = id;
  }

  /** Sprite de cada profesión (placas y casilla de la pestaña Profesiones). */
  private readonly SKILL_IMG: Record<GatheringSkillId, string> = {
    mining:      'assets/sprites/player/equip/tools/picks/icons/pick_01_icon.png',
    woodcutting: 'assets/sprites/player/equip/tools/axes/icons/axe_01_icon.png',
    farming:     'assets/icon/farming/carrot.png',
  };
  skillImg(id: GatheringSkillId): string { return this.SKILL_IMG[id]; }

  // ── Misiones (tab 6) ─────────────────────────────────────────────────────────

  showAvailableQuests = true;
  showCompletedQuests = false;
  expandedQuestId: string | null = null;
  /** Misiones cuyo acordeón ya se abrió: ocultan el icono de novedad. */
  private seenQuests = new Set<string>();

  toggleQuest(q: QuestDef): void {
    const opening = this.expandedQuestId !== q.id;
    this.expandedQuestId = opening ? q.id : null;
    if (opening) this.seenQuests.add(q.id);  // al abrir, deja de ser "novedad"
  }

  /** Muestra el icono de novedad: reclamable y aún no abierta. */
  questIsNew(q: QuestDef): boolean {
    return this.quests.isClaimable(q) && !this.seenQuests.has(q.id);
  }

  /** Estilo (background) para el retrato del NPC que encarga la misión: recorta la CABEZA
   *  de su frame idle en la hoja LPC (región cuadrada arriba-centro del frame 64×64) y la
   *  escala al avatar, para que se vea la cara grande y no el cuerpo entero. `null` si la
   *  misión no tiene `giver` (entonces se pinta el icono de categoría). Ajusta HEAD_* si
   *  algún NPC queda descuadrado. */
  private static readonly GIVER_PX = 31;    // lado del avatar (px)
  private static readonly LPC_FRAME = 64;   // lado del frame LPC (px)
  private static readonly HEAD_X = 16;      // origen X de la cabeza dentro del frame
  private static readonly HEAD_Y = 12;      // origen Y de la cabeza dentro del frame (sube el retrato para llenar el plato)
  private static readonly HEAD_SIZE = 32;   // lado de la región de la cabeza (px de origen)

  giverStyle(q: QuestDef): Record<string, string> | null {
    const p = q.giver ? NPC_PORTRAITS[q.giver] : null;
    if (!p) return null;
    const F = EquipmentComponent.LPC_FRAME;
    const k = EquipmentComponent.GIVER_PX / EquipmentComponent.HEAD_SIZE;   // cabeza → avatar
    const col = p.frame % p.cols;
    const row = Math.floor(p.frame / p.cols);
    const srcX = col * F + EquipmentComponent.HEAD_X;   // esquina de la cabeza en la hoja
    const srcY = row * F + EquipmentComponent.HEAD_Y;
    return {
      'background-image': `url(${p.sheet})`,
      'background-size': `${p.cols * F * k}px auto`,     // hoja entera escalada ×k
      'background-position': `${-srcX * k}px ${-srcY * k}px`,
    };
  }

  /** Entrega una misión desde el botón «Entregar» de su tarjeta: da la recompensa y, si la
   *  misión define un diálogo de cierre (claimDialogue), CIERRA la ventana de equipo y lo
   *  dice el NPC. El diálogo va en modo `manual` para que la escena no lo descarte al no
   *  estar el jugador junto al NPC. claim() además encadena y fija la siguiente misión. */
  claimQuest(q: QuestDef): void {
    if (!this.quests.isClaimable(q)) return;
    this.quests.claim(q);
    this.expandedQuestId = null;
    if (q.claimDialogue) {
      const player = this.asgard.selectedPlayer?.name ?? this.translate.instant('NPC.DEFAULT_PLAYER_NAME');
      const text = this.translate.instant(q.claimDialogue.text, {
        player, prog: this.quests.progressOf(q), goal: this.quests.goalOf(q),
        task: this.translate.instant(q.track ?? q.name),
      });
      this.equipPanel.closeSelf$.next();
      this.dialogue.show(q.claimDialogue.speaker, text, { manual: true });
    }
  }

  /** Materiales a recoger de una misión de recogida (vacío si no es de ese tipo). */
  questCollect(q: QuestDef): { name: string; qty: number }[] {
    return q.objective.type === 'collect' ? q.objective.items : [];
  }

  /** Cuánto llevas de un material (por nombre) en el inventario. */
  questHave(name: string): number {
    return this.inventoryService.countByName(name);
  }

  /** ¿Objetivo `i` de `trackLines` cumplido? (mismo criterio que el rastreador del HUD) */
  questLineDone(q: QuestDef, i: number): boolean {
    if (this.quests.isClaimable(q) || this.quests.isCompleted(q)) return true;
    if (q.objective.type === 'levelTalent') return this.quests.progressOf(q) > i;
    if (q.objective.type !== 'equip') return false;
    const name = equipItemsOf(q.objective)[i];
    return !!name && this.quests.isEquipped(name);
  }
  /** Icono (del catálogo) de un item dado como recompensa de misión. */
  rewardItemIcon(name: string): string {
    return ITEM_CATALOG.find(e => e.name === name)?.icon ?? '';
  }

  /** Guía (misiones de equipar): la casilla brilla mientras falte equipar el item que le
   *  toca (la del hacha por el hacha, la del arma por la daga…). Vale para slots de
   *  recolección y de combate; se apaga al ponerse ese item. */
  isGuideSlot(slot: { accepts: string[] }): boolean {
    return this.quests.pendingEquipItems().some(name => {
      const e = ITEM_CATALOG.find(c => c.name === name);
      return slot.accepts.includes(e?.category ?? name);
    });
  }

  /** Guía de la misión de nivel: la pastilla de stats brilla mientras quede el punto
   *  de stats sin repartir (en vez de su "!"). */
  get statsGuide(): boolean {
    return this.quests.levelGuideActive() && this.charStats.freePoints > 0;
  }

  /** ¿Alguna casilla de la OTRA vista pide brillo? (brilla el interruptor combate ↔ recolección). */
  get toggleGuidePending(): boolean {
    const other = this.showGathering ? this.equipmentService.slots : this.gatheringService.slots;
    return other.some(s => this.isGuideSlot(s));
  }


  // Vista de equipo (tab 0): combate ↔ recolección comparten el mismo preview
  // (no se re-renderiza el sprite); solo cambian los slots equipables.
  showGathering = false;
  readonly damage$       = this.charStats.damage$;
  readonly magicDamage$  = this.charStats.magicDamage$;
  readonly freePoints$   = this.charStats.freePoints$;
  readonly hpRegen$      = this.charStats.hpRegen$;
  readonly mpRegen$      = this.charStats.mpRegen$;
  readonly dropRate$     = this.charStats.dropRate$;
  readonly hp$      = this.charStats.hp$;
  readonly mp$      = this.charStats.mp$;
  readonly defense$ = this.charStats.defense$;
  readonly evasion$    = this.charStats.evasion$;
  readonly critChance$ = this.charStats.critChance$;
  readonly critDamage$ = this.charStats.critDamage$;
  readonly attackSpeed$ = this.charStats.attackSpeed$;
  readonly miningEfficiency$ = this.charStats.miningEfficiency$;
  readonly miningPower$ = this.charStats.miningPower$;
  readonly miningExp$   = this.charStats.miningExp$;
  readonly expNeeded = expNeeded;
  readonly maxLevel  = MAX_LEVEL;

  // Placeholder pixel-art de cada slot vacío.
  //   img   → PNG propio en assets/icon/placeholder|slots/ (si existe)
  //   icon  → ionicon de respaldo mientras el PNG no exista (evita imagen rota)
  readonly slotPlaceholders: Record<string, { img?: string; icon: string }> = {
    // ── Combate ──
    helmet:   { img: 'assets/icon/placeholder/helm.png', icon: 'shield-half-outline' },
    armor:    { img: 'assets/icon/placeholder/torso.png', icon: 'shirt-outline' },
    pants:    { img: 'assets/icon/placeholder/pants.png', icon: 'man-outline' },
    boots:    { img: 'assets/icon/placeholder/feet.png', icon: 'footsteps-outline' },
    weapon:   { img: 'assets/icon/placeholder/sword.png', icon: 'flash-outline' },
    necklace: { img: 'assets/icon/placeholder/neck.png', icon: 'diamond-outline' },
    ring1:    { img: 'assets/icon/placeholder/ring.png', icon: 'ellipse-outline' },
    ring2:    { img: 'assets/icon/placeholder/ring.png', icon: 'ellipse-outline' },
    food:     { img: 'assets/icon/placeholder/meat.png',   icon: 'restaurant-outline' },
    potion:   { img: 'assets/icon/placeholder/potion.png', icon: 'flask-outline' },
    // ── Recolección ──
    // Pico y hacha: silueta del Pico/Hacha de Hierro (las de las primeras misiones).
    // El resto aún sin `img`: referenciar un PNG que no existe dispara un 404 por slot
    // al abrir la pestaña. Cuando se cree el PNG, añadir aquí su `img`.
    pickaxe:     { img: 'assets/icon/placeholder/pick.png', icon: 'hammer-outline' },
    axe:         { img: 'assets/icon/placeholder/axe.png',  icon: 'cut-outline' },
    fishing_rod: { icon: 'fish-outline' },
    shovel:      { icon: 'trail-sign-outline' },
    lantern:     { icon: 'flashlight-outline' },
    backpack:    { icon: 'bag-handle-outline' },
    gloves:      { icon: 'hand-left-outline' },
    belt:        { icon: 'remove-outline' },
    compass:     { icon: 'compass-outline' },
    pet:         { icon: 'paw-outline' },
  };

  /** Slots cuyo PNG aún no existe → caen al ionicon de respaldo. */
  readonly placeholderImgFailed = new Set<string>();
  onPlaceholderImgError(slotId: string): void { this.placeholderImgFailed.add(slotId); }

  /** Pestañas de set visibles: solo los sets desbloqueados (tienda premium).
   *  Con un solo set, la barra de pestañas ni se muestra. */
  get loadoutIndices(): number[] {
    return Array.from({ length: this.equipmentService.unlockedLoadouts }, (_, i) => i);
  }

  switchLoadout(index: number): void {
    this.equipmentService.switchLoadout(index);
    this.gatheringService.switchLoadout(index);
    this.talent.switchLoadout(index);
    this.selectedEquippedItem = null;   // el equipo cambió; cierra la ficha
  }

  // ── Logros (tab 5) ───────────────────────────────────────────────────────────

  /** Logro elegido: su detalle sale en la tira de abajo (siempre hay uno). */
  selectedAch: AchievementGroup | null = null;
  /** Logro con la tarjeta desplegada (formato tarjeta, como misiones). */
  expandedAchId: string | null = null;

  /** Tocar otro medallón cambia el logro de la tira de detalle. */
  selectAch(g: AchievementGroup): void {
    this.selectedAch = g;
  }

  /** Logro elegido al entrar: el 1º con recompensa por recoger; si no, el 1º. */
  private pickDefaultAch(): void {
    const all = this.achievements.groups();
    this.selectedAch = all.find(g => this.achievements.claimableLevel(g)) ?? all[0] ?? null;
  }

  /** Medallones que enseña la vitrina: los logros que existan + huecos vacíos hasta 30. */
  private static readonly ACH_SLOTS = 30;
  readonly achEmptySlots = Array.from({ length: Math.max(0, EquipmentComponent.ACH_SLOTS - this.achievements.groups().length) });

  /** Cabecera: niveles conseguidos sobre el total (6 logros × 7 niveles). */
  readonly achLevelTotal = ACHIEVEMENTS.length;
  get achLevelPct(): number {
    return this.achLevelTotal ? (this.achievements.unlockedLevelCount() / this.achLevelTotal) * 100 : 0;
  }

  /** Nivel que describe la tira: el siguiente por conseguir (o el último si ya están todos). */
  achShownLevel(g: AchievementGroup): AchievementDef {
    return this.achievements.nextLevel(g) ?? g.levels[g.levels.length - 1];
  }

  /** Recoge la recompensa (Marcas del condenado) de un logro conseguido. */
  claimReward(a: AchievementDef): void {
    this.achievements.claim(a);
  }

  // ── Desbloqueos de onboarding de la ventana de equipo ────────────────────────
  // Al empezar una partida SOLO se ve la pestaña de Equipo. El resto se desbloquea:
  //  · Misiones (tab 6): en cuanto hay alguna misión fijada o cobrada.
  //  · Modificación de stats (flyout de tab 0): al tener el 1er punto libre (nivel ≥ 2).
  //  · Logros (tab 5): al completar el 1er logro (hasAnyUnlocked).
  //  · Stats/Talentos/Recolección (tabs 2/4/7): PENDIENTE de condición → de
  //    momento ocultas (solo visibles en modo admin). Cablear su condición cuando se defina.
  // Admin ve todo (mismo criterio que el árbol de talentos / isCharacterUnlocked).

  /** Ya hay alguna misión (fijada o cobrada) → se muestra la pestaña de Misiones. */
  get missionsUnlocked(): boolean {
    if (this.admin.isAdmin) return true;
    return this.quests.activeCount() > 0 || this.quests.completed().length > 0;
  }

  /** Tienes ya el 1er punto libre (nivel ≥ 2) → puedes abrir la modificación de stats. */
  get statsAllocUnlocked(): boolean {
    return this.admin.isAdmin || this.playerState.snapshot().lvl > 1;
  }

  /** Pestañas Stats/Talentos/Recolección: aún sin condición → ocultas (salvo admin). */
  get pendingTabsUnlocked(): boolean {
    return this.admin.isAdmin;
  }

  /** Has completado al menos un logro → se muestra la pestaña de Logros. */
  get achievementsUnlocked(): boolean {
    return this.admin.isAdmin || this.achievements.hasAnyUnlocked();
  }

  /** ¿Debe verse la pestaña `index`? (Equipo siempre; el resto según su desbloqueo). */
  tabVisible(index: number): boolean {
    switch (index) {
      case 0: return true;
      case 5: return this.achievementsUnlocked;
      case 8: return this.statsAllocUnlocked;   // Atributos: con el 1er punto libre (nivel ≥ 2)
      case 6: return this.missionsUnlocked;
      case 4: return true;   // TEMPORAL: talentos siempre visibles para revisar el nuevo árbol
      case 2: case 7: return this.pendingTabsUnlocked;
      default: return false;
    }
  }

  // ── Detalle de ítem equipado (panel a la derecha, reutiliza app-item-detail) ──
  selectedEquippedItem: InventoryItem | null = null;
  equipDetailStyle: { [key: string]: string } = {};

  /** Pincha un slot equipado → muestra/oculta su ficha a la derecha del panel. */
  selectEquippedItem(item: InventoryItem | null, event: MouseEvent): void {
    event.stopPropagation();
    if (!item || this.selectedEquippedItem === item) {
      this.selectedEquippedItem = null;
      return;
    }
    this.selectedEquippedItem = item;
    this.equipPanel.closeRight$.next();   // cierra la ventana de la derecha (inventario, tienda…)
    this.placeItemInfo();
  }

  /** Ficha a la derecha del panel, ARRIBA DEL TODO (alineada con su borde superior). */
  private placeItemInfo(): void {
    const host = (this.el.nativeElement as HTMLElement).getBoundingClientRect();
    this.equipDetailStyle = {
      top:       Math.max(8, host.top) + 'px',
      left:      (host.right + 46) + 'px',   // deja sitio a las pestañas flotantes (34px) + aire
      'z-index': '210',   // por encima del modal de equipo
    };
  }

  /** Misiones: tocar una recompensa que es un objeto muestra su ficha (otro toque la cierra). */
  showRewardInfo(name: string, event: MouseEvent): void {
    event.stopPropagation();
    if (this.selectedEquippedItem?.name === name) { this.selectedEquippedItem = null; return; }
    this.selectedEquippedItem = hydrateItem({ id: 'reward-' + name, name } as InventoryItem);
    this.placeItemInfo();
  }

  clearEquippedSelection(): void {
    this.selectedEquippedItem = null;
  }

  /** Cierra la ficha al pinchar fuera de un slot equipado o del propio panel. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.selectedEquippedItem) return;
    const target = event.target as HTMLElement;
    if (target.closest('.equip-item') || target.closest('.qr-cell--item') || target.closest('.detail-panel')) return;
    this.selectedEquippedItem = null;
  }

  readonly statsList: { key: keyof BaseStats; label: string }[] = [
    { key: 'STR',   label: 'STR' },
    { key: 'CONST', label: 'VIT' },
    { key: 'DEX',   label: 'DEX' },
    { key: 'INT',   label: 'INT' },
    { key: 'MAG',   label: 'MAG' },
    { key: 'CHR',   label: 'CHR' },
  ];

  // ── Pestaña de estadísticas (tab 2) ──
  // Una sola ficha abierta a la vez; su desglose sale bajo su sección.
  ovOpen: string | null = null;
  toggleOv(id: string): void {
    this.ovOpen = this.ovOpen === id ? null : id;
    // El desglose sale bajo la sección: si queda fuera de la vista, se acerca solo.
    if (this.ovOpen) setTimeout(() => (this.el.nativeElement as HTMLElement)
      .querySelector('.ovx-detail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  ovPick(list: OvStat[]): OvStat | null { return list.find(s => s.id === this.ovOpen) ?? null; }
  ovPct(cur: number, max: number): number { return max > 0 ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0; }

  private static readonly OV_ICONS = {
    heart:  'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    mana:   'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
    regen:  'M12 5v14M5 12h14',
    sword:  'M19 5L9 15M19 5h-4M19 5v4M6 14l4 4M5 19l3-3',
    magic:  'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
    target: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
    burst:  'M12 2l2.5 6.5L21 9l-5 4.5 1.5 6.5-5.5-3.500-5.500 3.500L8 13.500 3 9l6.500-.5z',
    bolt:   'M13 3L5 13h6l-1 8 8-10h-6z',
    shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
    wind:   'M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8',
    gem:    'M6 4h12l3 5-9 11L3 9zM3 9h18',
    pick:   'M4 10c5-5 11-5 16 0M12 6.500V20',
    hammer: 'M14 5l5 5M16.5 7.5L6 18l-2 2M12 4l8 8',
    up:     'M12 19V6M6 12l6-6 6 6',
  };

  private ovStat(id: string, label: string, icon: string, color: string, value: string,
                 parts: [string, number, string, OvKind][], note?: { label: string; text: string }): OvStat {
    const shown = parts.filter(p => p[1] > 0);
    const sum = shown.reduce((a, p) => a + p[1], 0) || 1;
    return { id, label, icon, color, value, note,
             parts: shown.map(p => ({ label: p[0], text: p[2], kind: p[3], w: (p[1] / sum) * 100 })) };
  }

  readonly overview$ = combineLatest({
    hp: this.charStats.hp$, mp: this.charStats.mp$,
    hpRegen: this.charStats.hpRegen$, mpRegen: this.charStats.mpRegen$,
    dmg: this.charStats.damage$, mdmg: this.charStats.magicDamage$,
    cc: this.charStats.critChance$, cd: this.charStats.critDamage$, asp: this.charStats.attackSpeed$,
    def: this.charStats.defense$, ev: this.charStats.evasion$, dr: this.charStats.dropRate$,
    me: this.charStats.miningEfficiency$, mpow: this.charStats.miningPower$, mx: this.charStats.miningExp$,
  }).pipe(map(v => {
    const I = EquipmentComponent.OV_ICONS;
    const st = (id: string, label: string, icon: string, color: string, value: string,
                parts: [string, number, string, OvKind][], note?: { label: string; text: string }) =>
      this.ovStat(id, label, icon, color, value, parts, note);
    const plus = (n: number, suf = '') => `+${n}${suf}`;
    // El % de arma/armadura se aplica sobre el subtotal: su trozo de barra es lo que añade.
    const pctGain = (b: { base: number; equipment: number; talents: number; total: number }) =>
      Math.max(0, b.total - (b.base + b.equipment + b.talents));
    const { hp, mp, hpRegen, mpRegen, dmg, mdmg, cc, cd, asp, def, ev, dr, me, mpow, mx } = v;
    return {
      hpMax: hp.total,
      mpMax: mp.total,
      vitals: [
        st('hp', 'STAT.HP', I.heart, '#e0564a', `${hp.total}`, [
          ['STAT.VITALITY', hp.base, `${hp.base}`, 'base'], ['STAT.EQUIPMENT', hp.equipment, plus(hp.equipment), 'equip'],
          ['STAT.TALENTS', hp.talents, plus(hp.talents), 'talent'], ['STAT.ARMOR', hp.percent > 0 ? pctGain(hp) : 0, plus(hp.percent, '%'), 'pct'] ]),
        st('mp', 'STAT.MANA', I.mana, '#5aa9e6', `${mp.total}`, [
          ['STAT.MAGIC', mp.base, `${mp.base}`, 'base'], ['STAT.EQUIPMENT', mp.equipment, plus(mp.equipment), 'equip'],
          ['STAT.TALENTS', mp.talents, plus(mp.talents), 'talent'] ]),
      ],
      sections: [
        { title: 'STAT.SEC_OFFENSE', stats: [
          st('atk', 'STAT.ATTACK', I.sword, '#f08a5d', `${dmg.total}`, [
            ['STAT.STRENGTH', dmg.base, `${dmg.base}`, 'base'], ['STAT.EQUIPMENT', dmg.equipment, plus(dmg.equipment), 'equip'],
            ['STAT.TALENTS', dmg.talents, plus(dmg.talents), 'talent'], ['STAT.WEAPON', dmg.percent > 0 ? pctGain(dmg) : 0, plus(dmg.percent, '%'), 'pct'] ]),
          st('matk', 'STAT.MAGIC_DAMAGE', I.magic, '#d7a6f2', `${mdmg.total}`, [
            ['STAT.INTELLIGENCE', mdmg.base, `${mdmg.base}`, 'base'], ['STAT.EQUIPMENT', mdmg.equipment, plus(mdmg.equipment), 'equip'],
            ['STAT.TALENTS', mdmg.talents, plus(mdmg.talents), 'talent'], ['STAT.WEAPON', mdmg.percent > 0 ? pctGain(mdmg) : 0, plus(mdmg.percent, '%'), 'pct'] ]),
          st('crit', 'STAT.CRIT_CHANCE', I.target, '#ffd45e', `${cc.total}%`, [
            ['STAT.BASE', cc.base, `${cc.base}%`, 'base'], ['STAT.CHARISMA', cc.chr, plus(cc.chr, '%'), 'attr'],
            ['STAT.EQUIPMENT', cc.equipment, plus(cc.equipment, '%'), 'equip'], ['STAT.TALENTS', cc.talents, plus(cc.talents, '%'), 'talent'],
            ['STAT.SKILLS', cc.buffs, plus(cc.buffs, '%'), 'buff'] ]),
          st('critdmg', 'STAT.CRIT_DAMAGE', I.burst, '#ffb347', `${cd.total}%`, [
            ['STAT.BASE', cd.base, `${cd.base}%`, 'base'], ['STAT.STRENGTH', cd.str, plus(cd.str, '%'), 'attr'],
            ['STAT.EQUIPMENT', cd.equipment, plus(cd.equipment, '%'), 'equip'], ['STAT.SKILLS', cd.buffs, plus(cd.buffs, '%'), 'buff'] ]),
          st('aspd', 'STAT.ATTACK_SPEED', I.bolt, '#9fd66a', `+${asp.total}%`, [
            ['STAT.DEXTERITY', asp.dex, plus(asp.dex, '%'), 'attr'], ['STAT.EQUIPMENT', asp.equipment, plus(asp.equipment, '%'), 'equip'],
            ['STAT.TALENTS', asp.talents, plus(asp.talents, '%'), 'talent'], ['STAT.SKILLS', asp.buffs, plus(asp.buffs, '%'), 'buff'] ]),
        ] },
        { title: 'STAT.SEC_SURVIVAL', stats: [
          st('def', 'STAT.DEFENSE', I.shield, '#b9c4cf', `${def.total}`, [
            ['STAT.VITALITY', def.vit, plus(def.vit), 'attr'], ['STAT.EQUIPMENT', def.equipment, plus(def.equipment), 'equip'],
            ['STAT.TALENTS', def.talents, plus(def.talents), 'talent'], ['STAT.SKILLS', def.buffs, plus(def.buffs), 'buff'] ]),
          st('eva', 'STAT.EVASION', I.wind, '#8fd0f5', `${ev.total}%`, [
            ['STAT.CHARISMA', ev.chr, plus(ev.chr, '%'), 'attr'], ['STAT.EQUIPMENT', ev.equipment, plus(ev.equipment, '%'), 'equip'],
            ['STAT.TALENTS', ev.talents, plus(ev.talents, '%'), 'talent'], ['STAT.SKILLS', ev.buffs, plus(ev.buffs, '%'), 'buff'] ]),
          st('hpreg', 'STAT.HP_REGEN', I.regen, '#e0564a', `${hpRegen.min}–${hpRegen.total}`, [
            ['STAT.VITALITY', hpRegen.base, `${hpRegen.base}`, 'attr'], ['STAT.EQUIPMENT', hpRegen.equipment, plus(hpRegen.equipment), 'equip'],
            ['STAT.TALENTS', hpRegen.talents, plus(hpRegen.talents), 'talent'] ]),
          st('mpreg', 'STAT.MP_REGEN', I.regen, '#5aa9e6', `${mpRegen.min}–${mpRegen.total}`, [
            ['STAT.MAGIC', mpRegen.base, `${mpRegen.base}`, 'attr'], ['STAT.EQUIPMENT', mpRegen.equipment, plus(mpRegen.equipment), 'equip'],
            ['STAT.TALENTS', mpRegen.talents, plus(mpRegen.talents), 'talent'] ]),
        ] },
        { title: 'STAT.SEC_FORTUNE', stats: [
          st('drop', 'STAT.DROP_RATE', I.gem, '#f7b3c8', `+${dr.total}%`, [
            ['STAT.CHARISMA', dr.chr, plus(dr.chr, '%'), 'attr'], ['STAT.EQUIPMENT', dr.equipment, plus(dr.equipment, '%'), 'equip'],
            ['STAT.TALENTS', dr.talents, plus(dr.talents, '%'), 'talent'] ],
            dr.total > 0 ? { label: 'STAT.EFFECTIVE_MULT', text: `×${(1 + dr.total / 100).toFixed(2)}` } : undefined),
          st('meff', 'GATHER_SKILLS.MINING_EFFICIENCY', I.pick, '#c9b383', `${me.total}`, [
            ['STAT.STRENGTH', me.str, plus(me.str), 'attr'], ['STAT.EQUIPMENT', me.equipment, plus(me.equipment), 'equip'],
            ['STAT.TALENTS', me.talents, plus(me.talents), 'talent'], ['STAT.ALLOCATED', me.manual, plus(me.manual), 'buff'] ]),
          st('mpow', 'GATHER_SKILLS.MINING_POWER', I.hammer, '#c9b383', `${mpow.total}`, [
            ['STAT.EQUIPMENT', mpow.equipment, plus(mpow.equipment), 'equip'], ['STAT.TALENTS', mpow.talents, plus(mpow.talents), 'talent'],
            ['STAT.ALLOCATED', mpow.manual, plus(mpow.manual), 'buff'] ]),
          st('mexp', 'GATHER_SKILLS.MINING_EXP', I.up, '#c9b383', `+${mx.total}`, [
            ['STAT.CHARISMA', mx.chr, plus(mx.chr), 'attr'], ['STAT.EQUIPMENT', mx.equipment, plus(mx.equipment), 'equip'],
            ['STAT.TALENTS', mx.talents, plus(mx.talents), 'talent'], ['STAT.ALLOCATED', mx.manual, plus(mx.manual), 'buff'] ]),
        ] },
      ],
    };
  }));

  // ── Estandarte del retrato: nivel + EXP ──
  get heroLvl(): number { return this.playerState.snapshot().lvl; }
  get heroMaxLevel(): boolean { return this.heroLvl >= MAX_LEVEL; }
  get heroExpPct(): number {
    if (this.heroMaxLevel) return 100;
    const st = this.playerState.snapshot();
    return Math.max(0, Math.min(100, (st.exp / expNeeded(st.lvl)) * 100));
  }

  // ── Iconos y color por stat base (pestaña Atributos) ──
  private static readonly STAT_BAR_META: Record<keyof BaseStats, { color: string; icon: string }> = {
    STR:   { color: '#f08a5d', icon: 'M19 5L9 15M19 5h-4M19 5v4M6 14l4 4M5 19l3-3' },
    CONST: { color: '#9fd66a', icon: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z' },
    DEX:   { color: '#ffd45e', icon: 'M13 3L5 13h6l-1 8 8-10h-6z' },
    INT:   { color: '#8fd0f5', icon: 'M12 7v13M12 7c-2-2-5-2-8-2v13c3 0 6 0 8 2M12 7c2-2 5-2 8-2v13c-3 0-6 0-8 2' },
    MAG:   { color: '#d7a6f2', icon: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z' },
    CHR:   { color: '#f7b3c8', icon: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM8 14c1 2 7 2 8 0M9 9v1M15 9v1' },
  };

  /** Filas de la pestaña Atributos: nombre completo + para qué sirve cada stat base. */
  readonly attrRows: { key: keyof BaseStats; name: string; desc: string; color: string; icon: string }[] = ([
    ['STR', 'STAT.STRENGTH'], ['CONST', 'STAT.VITALITY'], ['DEX', 'STAT.DEXTERITY'],
    ['INT', 'STAT.INTELLIGENCE'], ['MAG', 'STAT.MAGIC'], ['CHR', 'STAT.CHARISMA'],
  ] as [keyof BaseStats, string][]).map(([key, name]) =>
    ({ key, name, desc: 'STAT.ATTR_DESC.' + key, ...EquipmentComponent.STAT_BAR_META[key] }));

  /** Datos bajo el retrato de la pestaña de equipo: los de combate o, con el interruptor
   *  en recolección, los de minería y botín. Solo totales (el desglose está en Estadísticas). */
  readonly gearFacts$ = combineLatest({
    dmg: this.charStats.damage$, cc: this.charStats.critChance$, cd: this.charStats.critDamage$,
    def: this.charStats.defense$, dr: this.charStats.dropRate$,
    me: this.charStats.miningEfficiency$, mpow: this.charStats.miningPower$, mx: this.charStats.miningExp$,
  }).pipe(map(v => {
    const I = EquipmentComponent.OV_ICONS;
    return {
      combat: [
        { label: 'ITEM_STAT.DAMAGE',  icon: I.sword,  color: '#f08a5d', value: `${v.dmg.total}` },
        { label: 'STAT.CRIT_CHANCE',  icon: I.target, color: '#ffd45e', value: `${v.cc.total}%` },
        { label: 'STAT.CRIT_DAMAGE',  icon: I.burst,  color: '#ffb347', value: `${v.cd.total}%` },
        { label: 'STAT.DEFENSE',      icon: I.shield, color: '#b9c4cf', value: `${v.def.total}` },
      ],
      gather: [
        { label: 'GATHER_SKILLS.MINING_POWER',      icon: I.hammer, color: '#c9b383', value: `${v.mpow.total}` },
        { label: 'GATHER_SKILLS.MINING_EFFICIENCY', icon: I.pick,   color: '#c9b383', value: `${v.me.total}` },
        { label: 'GATHER_SKILLS.MINING_EXP',        icon: I.up,     color: '#c9b383', value: `+${v.mx.total}` },
        { label: 'STAT.DROP_RATE',                  icon: I.gem,    color: '#f7b3c8', value: `+${v.dr.total}%` },
      ],
    };
  }));

  // ── Talentos (tab 4): pestañas Guerrero / Arcano / Técnica, árbol en escalera ──

  readonly talentTrees = TALENT_TREES;

  private _activeTalentTree = 0;
  get activeTalentTree(): number { return this._activeTalentTree; }
  set activeTalentTree(v: number) {
    this._activeTalentTree = v;
    this.panelState.set('talent.tree', v);
    this.clearTalentSelection();
  }

  /** Árboles 2 y 3 (Arcano / Técnica): de momento bloqueados, solo el primero se puede
   *  usar (salvo admin). Cablear aquí su condición cuando se defina. */
  talentTreeLocked(i: number): boolean {
    return i > 0 && !this.admin.isAdmin;
  }

  selectTalentTree(i: number): void {
    if (this.talentTreeLocked(i)) return;
    this.activeTalentTree = i;
  }

  // Geometría de la escalera (px, dentro del tablero de 222px de ancho interior):
  // una fila por tier; ramas izquierda / centro / derecha.
  private static readonly LADDER_TOP = 26;
  private static readonly LADDER_ROW = 50;
  private static readonly LADDER_X: Record<TalentBranch, number> = { C: 111, L: 60, R: 162 };
  private static readonly LADDER_PAIR = 21;   // separación de dos nodos de la misma rama y fila

  readonly ladderHeight = EquipmentComponent.LADDER_TOP * 2 + 5 * EquipmentComponent.LADDER_ROW;

  /** Posiciones y líneas de cada árbol (estáticas: se calculan una vez). */
  private readonly ladderCache = new Map<TalentTreeId, TalentLadder>();

  get ladder(): TalentLadder {
    const tree = this.talentTrees[this._activeTalentTree] ?? this.talentTrees[0];
    let l = this.ladderCache.get(tree.id);
    if (!l) { l = this.buildLadder(tree); this.ladderCache.set(tree.id, l); }
    return l;
  }

  private buildLadder(tree: TalentTreeConfig): TalentLadder {
    const C = EquipmentComponent;
    const pos = new Map<string, { x: number; y: number }>();
    for (const tn of tree.nodes) {
      const same = tree.nodes.filter(o => o.tier === tn.tier && o.branch === tn.branch);
      const k = same.indexOf(tn);
      const x = C.LADDER_X[tn.branch] + (same.length > 1 ? (k === 0 ? -C.LADDER_PAIR : C.LADDER_PAIR) : 0);
      pos.set(tn.id, { x, y: C.LADDER_TOP + (tn.tier - 1) * C.LADDER_ROW });
    }
    const nodes = tree.nodes
      .map(tn => ({ id: tn.id, node: this.talent.nodes.find(n => n.id === tn.id), ...pos.get(tn.id) }))
      .filter(n => !!n.node)
      .map(n => ({ ...n, ability: n.node.effect.type === 'ability' }));
    const lines = tree.nodes.flatMap(tn => tn.requires.map(from => {
      const a = pos.get(from), b = pos.get(tn.id);
      const my = (a.y + b.y) / 2;
      return { from, to: tn.id, d: `M${a.x} ${a.y} C${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}` };
    }));
    return { nodes, lines };
  }

  /** 'on' aprendido · 'avail' se puede aprender ya · 'reach' alcanzable sin puntos · 'locked'. */
  ladderNodeState(id: string): 'on' | 'avail' | 'reach' | 'locked' {
    if (this.talent.isUnlocked(id)) return 'on';
    if (this.talent.canUnlock(id)) return 'avail';
    return this.talent.isReachable(id) ? 'reach' : 'locked';
  }

  /** Línea dorada si los dos extremos están aprendidos DE VERDAD (no por admin). */
  ladderLineOn(l: TalentLadderLine): boolean {
    return this.talent.isReallyUnlocked(l.from) && this.talent.isReallyUnlocked(l.to);
  }

  /** Línea hacia lo que se puede aprender ahora. */
  ladderLineNext(l: TalentLadderLine): boolean {
    return this.talent.isReallyUnlocked(l.from) && this.talent.canUnlock(l.to);
  }

  /** Imagen de la habilidad del nodo (icono del registro de skills), o null si no es habilidad. */
  nodeImage(node: TalentNodeConfig): string | null {
    const ability = node.effect.ability;
    return ability ? (SKILL_REGISTRY[ability]?.iconPath ?? null) : null;
  }

  onNodeClick(id: string): void {
    this.selectedNodeId = this.selectedNodeId === id ? null : id;
  }

  selectedNodeId: string | null = null;

  get selectedNode(): TalentNodeConfig | null {
    return this.talent.nodes.find(n => n.id === this.selectedNodeId) ?? null;
  }

  /** Datos de combate de la habilidad seleccionada (poder, maná, recarga), o null si es atributo. */
  get selectedSkill(): { power: number; mana: number; cooldown: number } | null {
    const node = this.selectedNode;
    const cfg = node?.effect.ability ? SKILL_REGISTRY[node.effect.ability] : null;
    if (!cfg) return null;
    return { power: node.effect.base, mana: cfg.manaCost ?? 0, cooldown: Math.round(cfg.cooldown / 100) / 10 };
  }

  /** ¿La habilidad seleccionada está puesta en una ranura del HUD? */
  get selectedInHud(): boolean {
    return !!this.selectedNodeId && this.hudSlots.slots.includes(this.selectedNodeId);
  }

  clearTalentSelection(): void {
    this.selectedNodeId = null;
  }

  // ── Puntos de talento ──────────────────────────────────────────────────────
  get talentPointsAvailable(): number { return this.talent.pointsAvailable(); }

  /** El nodo seleccionado está sin aprender pero es alcanzable (muestra el botón) */
  selectedIsReachable(): boolean {
    return !!this.selectedNodeId && this.talent.isReachable(this.selectedNodeId);
  }

  /** Hay puntos para aprender el nodo seleccionado (botón activo) */
  canAffordUnlock(): boolean {
    return !!this.selectedNodeId && this.talent.canUnlock(this.selectedNodeId);
  }

  /** El nodo seleccionado ya está aprendido. Usa el estado REAL, no el override de
   *  admin: si no, en admin nunca se mostraría el botón de aprender. */
  selectedIsUnlocked(): boolean {
    return !!this.selectedNodeId && this.talent.isReallyUnlocked(this.selectedNodeId);
  }

  /** Aprende el nodo. Si es una habilidad y la primera ranura del HUD está libre, se
   *  asigna ahí (aprender la primera habilidad abre esa ranura). */
  unlockSelected(): void {
    const node = this.selectedNode;
    if (!node || !this.talent.canUnlock(node.id)) return;
    this.talent.unlock(node.id);
    if (node.effect.type === 'ability') this.hudSlots.assignLearned(node.id);
  }

  canLockSelected(): boolean {
    return !!this.selectedNodeId && this.talent.canLock(this.selectedNodeId);
  }

  lockSelected(): void {
    if (this.selectedNodeId) this.talent.lock(this.selectedNodeId);
    this.clearTalentSelection();
  }

  /** Lo que aporta el nodo (atributos): p.ej. "+5 HP". */
  nodeActiveEffect(node: TalentNodeConfig): string {
    return this.effectLabel(node, node.effect.base);
  }

  private effectLabel(node: TalentNodeConfig, val: number): string {
    switch (node.effect.type) {
      case 'magicAtk':   return `+${val} M.ATK`;
      case 'hp':         return `+${val} HP`;
      case 'mp':         return `+${val} MP`;
      case 'defense':    return `+${val} DEF`;
      case 'evasion':    return `+${val}% EVA`;
      case 'critChance': return `+${val}% CRIT`;
      case 'hpRegen':    return `+${val} HP/regen`;
      case 'mpRegen':    return `+${val} MP/regen`;
      case 'dropRate':   return `+${val}% DROP`;
      case 'miningEfficiency': return `+${val}% MIN`;
      case 'miningDrop':       return `×${1 + val} botín MIN`;
      case 'attackSpeed':      return `+${val}% VEL`;
      case 'exploration':      return `+${val}% EXPLO`;
      case 'alchemy':          return `+${val}% ALQ`;
      default:           return `+${val} ATK`;
    }
  }

  formatNodeLabel(node: TalentNodeConfig): string {
    return node.label.replace(/\n/g, ' ');
  }

  /** Tiempo (m:ss) hasta el siguiente punto de energía de tala. */
  get chopEnergyNext(): string {
    const secs = Math.ceil(this.chopEnergy.msToNext / 1000);
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  }
  /** Tier más alto de árbol que se puede talar con ese nivel de Tala. */
  chopMaxTier(level: number): number {
    return Math.max(1, ...Object.values(WOOD_TIERS).filter(w => w.level <= level).map(w => w.tier));
  }
  /** Nivel de Tala que abre el siguiente tier (0 si ya están todos). */
  chopNextTierLevel(level: number): number {
    return Object.values(WOOD_TIERS).find(w => w.level > level)?.level ?? 0;
  }

  constructor(
    public equipmentService: EquipmentService,
    public gatheringService: GatheringEquipmentService,
    public gatheringSkills: GatheringSkillsService,
    public chopEnergy: ChopEnergyService,
    private inventoryService: InventoryService,
    public charStats: CharacterStatsService,
    public playerState: PlayerStateService,
    public talent: TalentService,
  ) {}

  ngOnInit(): void {
    this._activeTab = this.panelState.get('equip.tab', 0);
    // Tabs ya retiradas (1 recolección fusionada, 3 árbol Phaser) o fuera de rango → al primero
    if (this._activeTab > 8 || this._activeTab === 1 || this._activeTab === 3) this._activeTab = 0;
    // Si la pestaña restaurada aún no está desbloqueada (onboarding), volver a Equipo.
    if (!this.tabVisible(this._activeTab)) this._activeTab = 0;
    const tree = this.panelState.get('talent.tree', 0);
    this._activeTalentTree = tree >= 0 && tree < this.talentTrees.length && !this.talentTreeLocked(tree) ? tree : 0;
    // Publica el estado para el comparador del inventario
    this.equipPanel.open = true;
    this.equipPanel.tab = this._activeTab;
    if (this._activeTab === 5) this.pickDefaultAch();
    // Vista pedida desde fuera (p.ej. la herramienta de la guía en el inventario): al
    // abrirse, y también al vuelo si ya estaba abierta.
    this.applyPendingView();
    this.viewSub = this.equipPanel.openRequest$.subscribe(() => this.applyPendingView());

    // Refresca el overlay de cooldown de poción mientras el panel está abierto
    this.potionCdInterval = setInterval(() => {
      this.potionCdActive  = this.playerBridge.autoPotionOnCooldown && !!this.playerBridge.autoPotionItem;
      this.potionCdRatio   = this.playerBridge.autoPotionReadyRatio;
      this.potionCdSeconds = this.playerBridge.autoPotionCooldownSeconds;
    }, 250);
  }

  private viewSub?: { unsubscribe(): void };

  /** Salta a la vista pedida por EquipmentPanelService.requestView (si hay). */
  private applyPendingView(): void {
    const v = this.equipPanel.takePendingView();
    if (!v) return;
    this.activeTab = v.tab;
    if (v.tab === 0) this.showGathering = !!v.gathering;
  }

  ngOnDestroy(): void {
    this.viewSub?.unsubscribe();
    this.equipPanel.open = false;
    clearInterval(this.potionCdInterval);
  }

  canDropInSlot = (drag: CdkDrag, drop: CdkDropList): boolean => {
    return this.equipmentService.canEquip(drag.data?.item, drop.id);
  };

  canDropInGatheringSlot = (drag: CdkDrag, drop: CdkDropList): boolean => {
    return this.gatheringService.canEquip(drag.data?.item, drop.id);
  };

  onGatheringDrop(event: CdkDragDrop<any>, slot: GatheringSlot): void {
    if (this.worldThrow.wasThrown(event.item)) return;   // tirado al mapa
    const data = event.item.data;
    const item: InventoryItem = data.item;
    if (!this.gatheringService.canEquip(item, `gather-${slot.id}`)) return;

    // Mascota sin vincular: preguntar antes de equipar (se vincula a este personaje)
    if (item.petId && !item.boundCharId) {
      this.pendingPetEquip = { data, slot };
      this.petBindModalOpen = true;
      return;
    }

    this.doGatheringEquip(data, slot, item);
  }

  private doGatheringEquip(data: any, slot: GatheringSlot, item: InventoryItem): void {
    const displaced = this.gatheringService.equip(`gather-${slot.id}`, item);
    if (data.sourceContext === 'inventory') {
      this.inventoryService.removeRequest$.next({ tabIndex: data.tabIndex, row: data.row, col: data.col });
      if (displaced) this.inventoryService.itemDropped$.next(displaced);
    }
  }

  // ── Vínculo de mascota a personaje ───────────────────────────────────────────
  petBindModalOpen = false;
  private pendingPetEquip: { data: any; slot: GatheringSlot } | null = null;

  get pendingPetName(): string {
    return this.pendingPetEquip?.data?.item?.name ?? '';
  }

  get currentCharName(): string {
    return this.asgard.selectedPlayer?.name ?? '';
  }

  confirmPetBind(): void {
    if (!this.pendingPetEquip) return;
    const { data, slot } = this.pendingPetEquip;
    const item: InventoryItem = data.item;
    item.boundCharId   = String(this.asgard.selectedPlayer?.id ?? '');
    item.boundCharName = this.asgard.selectedPlayer?.name ?? '';
    this.doGatheringEquip(data, slot, item);
    this.petBindModalOpen = false;
    this.pendingPetEquip = null;
  }

  cancelPetBind(): void {
    this.petBindModalOpen = false;
    this.pendingPetEquip = null;
  }

  onEquipDrop(event: CdkDragDrop<any>, slot: EquipmentSlot): void {
    if (this.worldThrow.wasThrown(event.item)) return;   // tirado al mapa
    const data = event.item.data;
    const item: InventoryItem = data.item;

    if (!this.equipmentService.canEquip(item, `equip-${slot.id}`)) return;

    const displaced = this.equipmentService.equip(`equip-${slot.id}`, item);

    if (data.sourceContext === 'inventory') {
      // Quitar del inventario
      this.inventoryService.removeRequest$.next({
        tabIndex: data.tabIndex,
        row: data.row,
        col: data.col,
      });
      // Si había un ítem en el slot, devolver al inventario
      if (displaced) {
        this.inventoryService.itemDropped$.next(displaced);
      }
    }
    // Si sourceContext === 'equipment' (mismo componente), no hace nada adicional
    // porque equip() ya reemplazó el slot con el nuevo ítem
  }

  getSheetPos(frame: number = 0, cols: number = 12, frameSize: number = 32, contentSize?: number): string {
    const cs    = contentSize ?? frameSize;
    const scale = 32 / cs;
    const col   = frame % cols;
    const row   = Math.floor(frame / cols);
    return `-${col * frameSize * scale}px -${row * frameSize * scale}px`;
  }

  getSheetBgSize(cols: number = 12, frameSize: number = 32, contentSize?: number): string {
    const cs = contentSize ?? frameSize;
    return `${cols * frameSize * (32 / cs)}px auto`;
  }
}
