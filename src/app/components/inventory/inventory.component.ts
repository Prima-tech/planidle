import { WorldThrowService } from '../../services/world-throw.service';
import { Component, ElementRef, HostListener, inject, OnDestroy, OnInit } from '@angular/core';
import { CdkDragDrop, CdkDragMove } from '@angular/cdk/drag-drop';
import { InventoryItem, InventoryService } from 'src/app/services/inventory.service';
import { InventoryUnlockService } from 'src/app/services/inventory-unlock.service';
import { EquipmentService } from 'src/app/services/equipment.service';
import { GatheringEquipmentService } from 'src/app/services/gathering-equipment.service';
import { TownChestService } from 'src/app/services/town-chest.service';
import { BuildShopService } from 'src/app/services/build-shop.service';
import { ForgeService } from 'src/app/services/forge.service';
import { CityBuildService } from 'src/app/services/city-build.service';
import { PanelStateService } from 'src/app/services/panel-state.service';
import { EquipmentPanelService } from 'src/app/services/equipment-panel.service';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { QuestService } from 'src/app/services/quest.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-inventory',
  templateUrl: './inventory.component.html',
  styleUrls: ['./inventory.component.scss'],
  standalone: false
})
export class InventoryComponent implements OnInit, OnDestroy {
  readonly NUMBER_OF_TABS = 4;
  readonly ROWS = 4;
  readonly COLUMNS = 5;
  activeTabIndex: number = 0;
  tabs: string[] = [];
  inventories: ((InventoryItem | null)[][])[] = [];
  selectedItem: { tabIndex: number; row: number; col: number } | null = null;

  splitMenuOpen: boolean = false;
  splitValue: number = 1;
  deleteModalOpen: boolean = false;

  equipmentSlotIds: string[] = [];
  /** IDs CDK a los que puede arrastrarse desde el inventario: slots de equipo + celdas del cofre. */
  connectedDropIds: string[] = [];
  detailPanelStyle: { [key: string]: string } = {};
  /** Comparador: panel gemelo, pegado a la izquierda del de info, con el equipo equipado equivalente. */
  comparePanelStyle: { [key: string]: string } = {};
  /** Altura (px desde arriba de la ficha) a la que apunta su flechita: el centro de la casilla. */
  detailArrowY = 22;
  detailArrowSide: 'right' | null = 'right';

  private saveTimer: any;
  private dropSub: Subscription;
  private removeSub: Subscription;
  private unlockSub: Subscription;
  private forgeWithdrawSub: Subscription;
  private reloadSub: Subscription;
  private prevUnlocked = 0;

  private panelState = inject(PanelStateService);
  worldThrow = inject(WorldThrowService);
  private equipPanel = inject(EquipmentPanelService);
  private playerState = inject(PlayerStateService);
  private playerBridge = inject(PlayerBridgeService);
  private quests = inject(QuestService);
  unlock = inject(InventoryUnlockService);

  coins$ = this.playerState.coins$;
  specialCoins$ = this.playerState.specialCoins$;

  constructor(
    private inventoryService: InventoryService,
    public equipmentService: EquipmentService,
    private gatheringService: GatheringEquipmentService,
    private townChest: TownChestService,
    private buildShop: BuildShopService,
    private forge: ForgeService,
    private cityBuild: CityBuildService,
    private el: ElementRef,
  ) {}

  get selectedItemData(): InventoryItem | null {
    if (!this.selectedItem) return null;
    return this.inventories[this.selectedItem.tabIndex]?.[this.selectedItem.row]?.[this.selectedItem.col] ?? null;
  }

  /**
   * Slot equipable equivalente a un ítem: el primero ocupado que lo acepte (combate
   * o recolección), o el primero libre si ninguno está ocupado. null si no es equipable.
   */
  private targetSlotFor(item: InventoryItem): { kind: 'equip' | 'gather'; id: string; item: InventoryItem | null } | null {
    const key = item.category ?? item.name;
    const eq = this.equipmentService.slots.filter(s => s.accepts.includes(key));
    if (eq.length) { const s = eq.find(x => x.item) ?? eq[0]; return { kind: 'equip', id: s.id, item: s.item }; }
    const ga = this.gatheringService.slots.filter(s => s.accepts.includes(key));
    if (ga.length) { const s = ga.find(x => x.item) ?? ga[0]; return { kind: 'gather', id: s.id, item: s.item }; }
    return null;
  }

  /**
   * Ítem equipado equivalente al seleccionado, para el comparador. Devuelve null
   * (panel oculto) si: el equipo no está abierto en la pestaña de personaje, el
   * ítem no es equipable, o no hay nada equipado en su slot.
   */
  get compareItemData(): InventoryItem | null {
    if (!this.equipPanel.onCharacterEquipTab) return null;
    const sel = this.selectedItemData;
    if (!sel) return null;
    return this.targetSlotFor(sel)?.item ?? null;   // no equipable / sin nada equipado → nada
  }

  /** Lo equipado en el hueco del seleccionado (para las diferencias del bocadillo), esté
   *  o no abierta la ventana de equipo. */
  get equippedForSelected(): InventoryItem | null {
    const sel = this.selectedItemData;
    return sel ? (this.targetSlotFor(sel)?.item ?? null) : null;
  }

  /** Equipa el ítem seleccionado en su slot equivalente; el desplazado vuelve a su celda. */
  equipSelected(): void {
    if (!this.selectedItem) return;
    const sel = this.selectedItemData;
    if (!sel) return;
    const target = this.targetSlotFor(sel);
    if (!target) return;
    const cdkId = (target.kind === 'equip' ? 'equip-' : 'gather-') + target.id;
    const displaced = target.kind === 'equip'
      ? this.equipmentService.equip(cdkId, sel)
      : this.gatheringService.equip(cdkId, sel);
    // El nuevo deja su celda; el equipado anterior ocupa ese hueco (o se vacía)
    const { tabIndex, row, col } = this.selectedItem;
    this.inventories[tabIndex][row][col] = displaced ?? null;
    this.selectedItem = null;
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  /** Plano aún sin aprender (se aprende manteniéndolo pulsado). */
  isPendingBlueprint(item: InventoryItem | null): boolean {
    return !!item?.teachesBuild && !this.cityBuild.isLearned(item.teachesBuild);
  }

  /** Guía: plano sin aprender que pide construir la misión en curso. Solo ESE brilla;
   *  el resto de planos sin aprender (p.ej. la fragua) no. */
  isGuideBlueprint(item: InventoryItem | null): boolean {
    return this.isPendingBlueprint(item) && item.teachesBuild === this.quests.pendingBuildType();
  }

  /** Guía: herramienta que pide equipar la misión en curso (p.ej. el hacha). */
  isGuideEquip(item: InventoryItem | null): boolean {
    return !!item && this.quests.pendingEquipItems().includes(item.name);
  }

  /** Celda resaltada por la guía: plano que pide la misión o herramienta por equipar. */
  isGuideCell(item: InventoryItem | null): boolean {
    return this.isGuideBlueprint(item) || this.isGuideEquip(item);
  }

  /** ¿Hay algo resaltado en esa pestaña? (brilla la pestaña si no es la activa). */
  tabHasGuide(tabIndex: number): boolean {
    return !!this.inventories[tabIndex]?.some(row => row.some(it => this.isGuideCell(it)));
  }

  /** Botón Equipar directo en el bocadillo (sin abrir la ventana de equipo ni arrastrar):
   *  cualquier equipable. Si el duelo está visible, ya trae el suyo. */
  get canEquipDirect(): boolean {
    const sel = this.selectedItemData;
    return !!sel && !this.compareItemData && !!this.targetSlotFor(sel);
  }

  /** Usa el consumible seleccionado (poción): cura al jugador y gasta una unidad. */
  /** "Aprender" una receta de construcción: desbloquea su construible para siempre
   *  (global a la cuenta) y gasta el item. Si ya estaba aprendida no gasta nada. */
  async learnSelected(): Promise<void> {
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    await this.learnAt(tabIndex, row, col);
  }

  private async learnAt(tabIndex: number, row: number, col: number): Promise<void> {
    const item = this.inventories[tabIndex][row][col];
    if (!item?.teachesBuild) return;
    if (!await this.cityBuild.learn(item.teachesBuild)) return;   // ya la sabía

    if (item.mergeable && (item.sum ?? 1) > 1) {
      item.sum! -= 1;                       // gasta una del stack
    } else {
      this.inventories[tabIndex][row][col] = null;   // última: vacía la celda
      if (this.selectedItem?.tabIndex === tabIndex && this.selectedItem.row === row && this.selectedItem.col === col) {
        this.selectedItem = null;
      }
    }
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  // --- Mantener pulsado 3s sobre una receta sin aprender → la aprende ---

  static readonly HOLD_LEARN_MS = 3000;
  /** Celda que se está manteniendo pulsada (pinta el relleno de progreso). */
  holding: { tabIndex: number; row: number; col: number } | null = null;
  private holdTimer: any;
  /** Tras aprender por pulsación, el click que llega al soltar no debe (des)seleccionar. */
  private swallowClick = false;

  isHolding(tabIndex: number, row: number, col: number): boolean {
    const h = this.holding;
    return !!h && h.tabIndex === tabIndex && h.row === row && h.col === col;
  }

  onHoldStart(tabIndex: number, row: number, col: number, event: PointerEvent): void {
    this.swallowClick = false;   // por si el click de la pulsación anterior nunca llegó
    if (event.button !== 0) return;
    if (!this.isPendingBlueprint(this.inventories[tabIndex][row][col])) return;
    this.cancelHold();
    this.holding = { tabIndex, row, col };
    this.holdTimer = setTimeout(() => {
      this.holding = null;
      this.holdTimer = null;
      this.swallowClick = true;
      this.learnAt(tabIndex, row, col);
    }, InventoryComponent.HOLD_LEARN_MS);
  }

  /** Soltar, salir de la celda o empezar a arrastrar cancela la pulsación. */
  cancelHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holding = null;
  }

  useSelected(): void {
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    const item = this.inventories[tabIndex][row][col];
    const heal = item?.stats?.['healing'] ?? 0;
    if (!item || heal <= 0) return;

    this.playerBridge.healPlayer(heal, true);

    if (item.mergeable && (item.sum ?? 1) > 1) {
      item.sum! -= 1;                       // gasta una del stack
    } else {
      this.inventories[tabIndex][row][col] = null;   // última: vacía la celda
      this.selectedItem = null;
    }
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.el.nativeElement.contains(event.target as Node)) {
      this.selectedItem = null;
    }
  }

  ngOnInit() {
    this.activeTabIndex = this.panelState.get('inv.tab', 0);
    // Si la pestaña guardada ya no está desbloqueada (p.ej. sin mochila), vuelve a la 1ª
    if (!this.unlock.isTabVisible(this.activeTabIndex)) this.activeTabIndex = 0;
    this.tabs = ['I', 'II', 'III', 'IV', 'V'].slice(0, this.NUMBER_OF_TABS);
    this.equipmentSlotIds = this.equipmentService.getEquipmentSlotIds();
    this.connectedDropIds = [...this.equipmentSlotIds, ...this.gatheringService.getSlotIds(), ...this.townChest.cellIds, ...this.buildShop.sellCellIds, ...this.forge.cellIds];

    // Grid vacío síncrono para que CDK registre los drop lists antes de cargar datos
    this.inventories = this.inventoryService.buildGrid();

    // Cargar el grid vivo del servicio (persistido vía SaveService en el snapshot)
    this.inventoryService.load().then(grid => {
      this.inventories = grid;
      // Por si se equipó una mochila menor con el inventario cerrado
      this.reconcileLockedItems();
    });

    // Recibir items recogidos del suelo en tiempo real
    this.dropSub = this.inventoryService.itemDropped$.subscribe(item => {
      this.addItemToInventory(item);
    });

    // Recargar el grid vivo tras un consumo externo (p.ej. pagar una mejora de mapa
    // con materiales): el descuento se hizo en el grid del servicio; re-sincronizamos para no pisarlo.
    this.reloadSub = this.inventoryService.reload$.subscribe(() => {
      this.inventories = this.inventoryService.getSnapshot();
    });

    // Recibir solicitudes de borrado desde otros sistemas (p.ej. equipamiento)
    this.removeSub = this.inventoryService.removeRequest$.subscribe(({ tabIndex, row, col }) => {
      this.inventories[tabIndex][row][col] = null;
      this.triggerSave();
    });

    // Retirada rápida desde la forja (doble clic en una celda): la metemos en el
    // inventario solo si hay sitio; si cabe, le decimos a la forja que vacíe la celda.
    this.forgeWithdrawSub = this.forge.withdraw$.subscribe(({ grid, index, item }) => {
      if (this.tryAddItem(item)) {
        this.forge.removeCell(grid, index);
        this.triggerSave();
      }
    });

    // Al cambiar la mochila equipada cambian las celdas/pestañas disponibles
    this.prevUnlocked = this.unlock.unlocked;
    this.unlockSub = this.unlock.unlocked$.subscribe(n => {
      // La mochila nueva tiene menos huecos → reubicar/soltar lo que se queda fuera
      if (n < this.prevUnlocked) this.reconcileLockedItems();
      this.prevUnlocked = n;
      if (!this.unlock.isTabVisible(this.activeTabIndex)) this.selectTab(0);
    });
  }

  ngOnDestroy() {
    clearTimeout(this.saveTimer);
    this.cancelHold();
    this.inventoryService.save(this.inventories);
    this.dropSub?.unsubscribe();
    this.removeSub?.unsubscribe();
    this.unlockSub?.unsubscribe();
    this.forgeWithdrawSub?.unsubscribe();
    this.reloadSub?.unsubscribe();
  }

  // --- Desbloqueo por mochilas ---

  isCellUnlocked(tabIndex: number, row: number, col: number): boolean {
    return this.unlock.isUnlocked(tabIndex, row, col);
  }

  /** Items que quedaron en celdas ahora bloqueadas: se reubican; si no caben, al suelo. */
  private reconcileLockedItems(): void {
    const orphans: InventoryItem[] = [];
    for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
      for (let i = 0; i < this.ROWS; i++) {
        for (let j = 0; j < this.COLUMNS; j++) {
          if (!this.unlock.isUnlocked(t, i, j) && this.inventories[t][i][j]) {
            orphans.push(this.inventories[t][i][j]!);
            this.inventories[t][i][j] = null;
          }
        }
      }
    }
    if (!orphans.length) return;
    for (const item of orphans) this.placeOrDropToWorld(item);
    this.triggerSave();
  }

  /** Coloca el item en un hueco desbloqueado (fusionando si aplica) o lo suelta al suelo. */
  private placeOrDropToWorld(item: InventoryItem): void {
    if (item.mergeable) {
      for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
        for (let i = 0; i < this.ROWS; i++) {
          for (let j = 0; j < this.COLUMNS; j++) {
            if (!this.unlock.isUnlocked(t, i, j)) continue;
            const existing = this.inventories[t][i][j];
            if (existing?.mergeable && existing.name === item.name) {
              existing.sum = (existing.sum ?? 0) + (item.sum ?? 1);
              return;
            }
          }
        }
      }
    }
    const cell = this.findFirstEmptyCell();
    if (cell) {
      this.inventories[cell.tabIndex][cell.row][cell.col] = item;
      return;
    }
    this.inventoryService.dropToWorld(item);
  }

  isTabVisible(tabIndex: number): boolean {
    return this.unlock.isTabVisible(tabIndex);
  }

  /** Nº de pestañas visibles (desbloqueadas). Si solo hay 1, la fila de pestañas
   *  no se muestra (no tiene sentido una única pestaña "I"). */
  get visibleTabCount(): number {
    let n = 0;
    for (let t = 0; t < this.NUMBER_OF_TABS; t++) if (this.unlock.isTabVisible(t)) n++;
    return n;
  }

  ngAfterViewInit() {
    document.addEventListener('dragover', (event) => event.preventDefault());
  }

  // --- Drag moved: activa tab si el puntero pasa por encima ---

  onDragMoved(event: CdkDragMove): void {
    const { x, y } = event.pointerPosition;
    const el = document.elementFromPoint(x, y) as HTMLElement;
    const tabEl = el?.closest('[data-tab-index]') as HTMLElement;
    if (!tabEl) return;
    const index = parseInt(tabEl.dataset['tabIndex']);
    if (!isNaN(index) && index !== this.activeTabIndex) {
      this.selectTab(index);
    }
  }

  // --- Tabs ---

  selectTab(index: number): void {
    this.activeTabIndex = index;
    this.panelState.set('inv.tab', index);
    this.selectedItem = null;
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
  }

  // --- Selección ---

  /** Último clic en una celda, para detectar doble clic sin depender del evento
   *  nativo (cdkDrag se lo traga a veces). */
  private lastItemClick: { tabIndex: number; row: number; col: number; time: number } | null = null;

  selectItem(tabIndex: number, row: number, col: number, event: MouseEvent): void {
    event.stopPropagation();
    if (this.swallowClick) { this.swallowClick = false; return; }
    if (!this.inventories[tabIndex][row][col]) return;

    // Doble clic con la forja abierta → transferencia rápida a la forja.
    if (this.forge.isOpen) {
      const now = Date.now();
      const lc = this.lastItemClick;
      if (lc && lc.tabIndex === tabIndex && lc.row === row && lc.col === col && now - lc.time < 350) {
        this.lastItemClick = null;
        this.onItemDblClick(tabIndex, row, col);
        return;
      }
      this.lastItemClick = { tabIndex, row, col, time: now };
    }

    const isSame =
      this.selectedItem?.tabIndex === tabIndex &&
      this.selectedItem?.row === row &&
      this.selectedItem?.col === col;

    this.selectedItem = isSame ? null : { tabIndex, row, col };

    // Guía: pulsar la herramienta/arma que pide la misión abre la ventana de equipo justo
    // donde se equipa (herramientas → vista de recolección; armas → equipo de combate).
    const picked = this.inventories[tabIndex][row][col];
    if (this.selectedItem && this.isGuideEquip(picked)) {
      this.equipPanel.requestView({ tab: 0, gathering: this.targetSlotFor(picked)?.kind === 'gather' });
    }

    if (this.selectedItem) {
      // Bocadillo / duelo a la IZQUIERDA del inventario, ARRIBA DEL TODO (alineado con el
      // borde superior). La flechita apunta a la casilla solo si queda a la altura de la ficha.
      const host = (this.el.nativeElement as HTMLElement).getBoundingClientRect();
      const cell = ((event.currentTarget as HTMLElement)?.closest('.inventory-cell') as HTMLElement ?? event.currentTarget as HTMLElement)
        .getBoundingClientRect();
      const right = window.innerWidth - host.left + 14;
      const cellMid = cell.top + cell.height / 2;
      const top = Math.max(8, host.top);
      this.detailArrowY = cellMid - top;
      this.detailArrowSide = this.detailArrowY <= 120 ? 'right' : null;
      this.detailPanelStyle = { top: top + 'px', right: right + 'px' };
      // Duelo por encima del modal de equipo (200) para que salga sobre él, no detrás.
      this.comparePanelStyle = { top: top + 'px', right: right + 'px', 'z-index': '210' };
    }

    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
  }

  closeOverlays() {
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
  }

  // --- Drag & Drop ---

  onDrop(event: CdkDragDrop<any>, targetTabIndex: number, targetRow: number, targetCol: number): void {
    if (this.worldThrow.wasThrown(event.item)) return;   // tirado al mapa
    const data = event.item.data;

    // Drop desde un slot de equipamiento → inventario
    if (data.sourceContext === 'equipment') {
      const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];
      if (targetItem !== null) return; // celda ocupada: rechazar
      this.inventories[targetTabIndex][targetRow][targetCol] = data.item;
      this.equipmentService.unequip(data.slotId);
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
      return;
    }

    // Drop desde un slot de recolección → inventario
    if (data.sourceContext === 'gathering') {
      const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];
      if (targetItem !== null) return;
      this.inventories[targetTabIndex][targetRow][targetCol] = data.item;
      this.gatheringService.unequip(data.slotId);
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
      return;
    }

    // Drop desde el cofre de ciudad → inventario (retirar)
    if (data.sourceContext === 'chest') {
      const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];
      const incoming: InventoryItem = data.item;

      if (targetItem?.mergeable && incoming.mergeable && targetItem.name === incoming.name) {
        targetItem.sum! += incoming.sum!;
      } else if (targetItem !== null) {
        return; // celda ocupada: rechazar
      } else {
        this.inventories[targetTabIndex][targetRow][targetCol] = incoming;
      }

      this.townChest.removeRequest$.next({
        tabIndex: data.tabIndex,
        row: data.row,
        col: data.col,
      });
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
      return;
    }

    // Drop desde el inventario de venta de la tienda → inventario (retirar)
    if (data.sourceContext === 'shop-sell') {
      const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];
      const incoming: InventoryItem = data.item;

      if (targetItem?.mergeable && incoming.mergeable && targetItem.name === incoming.name) {
        targetItem.sum! += incoming.sum!;
      } else if (targetItem !== null) {
        return; // celda ocupada: rechazar
      } else {
        this.inventories[targetTabIndex][targetRow][targetCol] = incoming;
      }

      this.buildShop.requestSellRemove(data.row, data.col);
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
      return;
    }

    // Drop desde la fundición (material/combustible/salida) → inventario (retirar)
    if (data.sourceContext === 'forge') {
      const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];
      const incoming: InventoryItem = data.item;

      if (targetItem?.mergeable && incoming.mergeable && targetItem.name === incoming.name) {
        targetItem.sum! += incoming.sum!;
      } else if (targetItem !== null) {
        return; // celda ocupada: rechazar
      } else {
        this.inventories[targetTabIndex][targetRow][targetCol] = incoming;
      }

      this.forge.removeCell(data.grid, data.index);
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
      return;
    }

    // Drop interno inventario → inventario
    const { tabIndex: srcTab, row: srcRow, col: srcCol, item: draggedItem } = data;
    if (srcTab === targetTabIndex && srcRow === targetRow && srcCol === targetCol) return;

    const targetItem = this.inventories[targetTabIndex][targetRow][targetCol];

    if (targetItem?.mergeable && draggedItem.mergeable && targetItem.name === draggedItem.name) {
      targetItem.sum! += draggedItem.sum!;
      this.inventories[srcTab][srcRow][srcCol] = null;
      if (this.selectedItem?.tabIndex === srcTab && this.selectedItem?.row === srcRow && this.selectedItem?.col === srcCol) {
        this.selectedItem = { tabIndex: targetTabIndex, row: targetRow, col: targetCol };
      }
    } else if (targetItem) {
      this.inventories[targetTabIndex][targetRow][targetCol] = draggedItem;
      this.inventories[srcTab][srcRow][srcCol] = targetItem;
      if (this.selectedItem?.tabIndex === srcTab && this.selectedItem?.row === srcRow && this.selectedItem?.col === srcCol) {
        this.selectedItem = { tabIndex: targetTabIndex, row: targetRow, col: targetCol };
      } else if (this.selectedItem?.tabIndex === targetTabIndex && this.selectedItem?.row === targetRow && this.selectedItem?.col === targetCol) {
        this.selectedItem = { tabIndex: srcTab, row: srcRow, col: srcCol };
      }
    } else {
      this.inventories[targetTabIndex][targetRow][targetCol] = draggedItem;
      this.inventories[srcTab][srcRow][srcCol] = null;
      if (this.selectedItem?.tabIndex === srcTab && this.selectedItem?.row === srcRow && this.selectedItem?.col === srcCol) {
        this.selectedItem = { tabIndex: targetTabIndex, row: targetRow, col: targetCol };
      }
    }

    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  // --- Split ---

  openSplitMenu(event: MouseEvent) {
    event.stopPropagation();
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    const item = this.inventories[tabIndex][row][col];
    if (item?.mergeable && item.sum! > 1) {
      this.splitValue = 1;
      this.splitMenuOpen = true;
    } else {
      this.splitMenuOpen = false;
    }
  }

  increaseSplitValue() {
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    const item = this.inventories[tabIndex][row][col];
    if (item && this.splitValue < item.sum! - 1) this.splitValue++;
  }

  decreaseSplitValue() {
    if (this.splitValue > 1) this.splitValue--;
  }

  executeSplit(event: MouseEvent) {
    event.stopPropagation();
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    const item = this.inventories[tabIndex][row][col];
    if (!item?.mergeable || item.sum! <= 1 || this.splitValue >= item.sum!) return;

    const emptyCell = this.findFirstEmptyCell();
    if (!emptyCell) return;

    item.sum! -= this.splitValue;
    this.inventories[emptyCell.tabIndex][emptyCell.row][emptyCell.col] = {
      id: this.inventoryService.generateId(),
      name: item.name,
      icon: item.icon,
      mergeable: item.mergeable,
      sum: this.splitValue,
      order: item.order
    };
    this.splitMenuOpen = false;
    this.triggerSave();
  }

  // --- Borrar ---

  openDeleteModal(event: MouseEvent) {
    event.stopPropagation();
    if (this.selectedItem) {
      this.deleteModalOpen = true;
      this.splitMenuOpen = false;
    }
  }

  confirmDelete(event: MouseEvent) {
    event.stopPropagation();
    if (!this.selectedItem) return;
    const { tabIndex, row, col } = this.selectedItem;
    this.inventories[tabIndex][row][col] = null;
    this.selectedItem = null;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  cancelDelete(event: MouseEvent) {
    event.stopPropagation();
    this.deleteModalOpen = false;
  }

  // --- Ordenar ---

  sortInventory() {
    // Solo se reordenan las celdas desbloqueadas; las bloqueadas no se tocan
    const items: InventoryItem[] = [];
    for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
      for (let i = 0; i < this.ROWS; i++) {
        for (let j = 0; j < this.COLUMNS; j++) {
          if (this.unlock.isUnlocked(t, i, j) && this.inventories[t][i][j]) items.push(this.inventories[t][i][j]!);
        }
      }
    }
    items.sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });

    let index = 0;
    for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
      for (let i = 0; i < this.ROWS; i++) {
        for (let j = 0; j < this.COLUMNS; j++) {
          if (!this.unlock.isUnlocked(t, i, j)) continue;
          this.inventories[t][i][j] = index < items.length ? items[index++] : null;
        }
      }
    }
    this.selectedItem = null;
    this.splitMenuOpen = false;
    this.deleteModalOpen = false;
    this.triggerSave();
  }

  // --- Añadir item desde fuera ---

  public addItemToInventory(newItem: InventoryItem): void {
    if (newItem.mergeable) {
      for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
        for (let i = 0; i < this.ROWS; i++) {
          for (let j = 0; j < this.COLUMNS; j++) {
            if (!this.unlock.isUnlocked(t, i, j)) continue;
            const existing = this.inventories[t][i][j];
            if (existing?.mergeable && existing.name === newItem.name) {
              existing.sum! += newItem.sum!;
              this.triggerSave();
              return;
            }
          }
        }
      }
    }
    const emptyCell = this.findFirstEmptyCell();
    if (emptyCell) {
      this.inventories[emptyCell.tabIndex][emptyCell.row][emptyCell.col] = newItem;
      this.triggerSave();
    } else {
      console.error('[Inventory] No hay espacio disponible');
    }
  }

  // --- Transferencia rápida con la forja (doble clic) ---

  /**
   * Doble clic en un item del inventario: si la forja está abierta y el item es
   * combustible (madera) o mineral de una barra, lo mete en su celda de la forja
   * y lo saca del inventario. Si no, no hace nada.
   */
  onItemDblClick(tabIndex: number, row: number, col: number): void {
    if (!this.forge.isOpen) return;
    const item = this.inventories[tabIndex][row][col];
    if (!item) return;
    if (this.forge.quickAdd(item)) {
      this.inventories[tabIndex][row][col] = null;
      this.selectedItem = null;
      this.splitMenuOpen = false;
      this.deleteModalOpen = false;
      this.triggerSave();
    }
  }

  /** Mete el item en el inventario (apila o primer hueco). Devuelve false si no cabe. */
  private tryAddItem(item: InventoryItem): boolean {
    if (item.mergeable) {
      for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
        for (let i = 0; i < this.ROWS; i++) {
          for (let j = 0; j < this.COLUMNS; j++) {
            if (!this.unlock.isUnlocked(t, i, j)) continue;
            const existing = this.inventories[t][i][j];
            if (existing?.mergeable && existing.name === item.name) {
              existing.sum = (existing.sum ?? 0) + (item.sum ?? 1);
              return true;
            }
          }
        }
      }
    }
    const empty = this.findFirstEmptyCell();
    if (!empty) return false;
    this.inventories[empty.tabIndex][empty.row][empty.col] = item;
    return true;
  }

  // --- Utilidades ---

  private findFirstEmptyCell(): { tabIndex: number; row: number; col: number } | null {
    for (let t = 0; t < this.NUMBER_OF_TABS; t++) {
      for (let i = 0; i < this.ROWS; i++) {
        for (let j = 0; j < this.COLUMNS; j++) {
          if (this.unlock.isUnlocked(t, i, j) && !this.inventories[t][i][j]) return { tabIndex: t, row: i, col: j };
        }
      }
    }
    return null;
  }

  private triggerSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.inventoryService.save(this.inventories), 2000);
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
