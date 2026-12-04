import { AfterViewInit, Component, ElementRef, inject, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, combineLatest, distinctUntilChanged, map, merge, startWith } from 'rxjs';
import { ModalContainerComponent } from '../modal-container/modal-container.component';
import { GameSettingsPageComponent } from 'src/app/pages/game-settings/game-settings.page';
import { InventoryComponent } from '../inventory/inventory.component';
import { EquipmentComponent } from '../equipment/equipment.component';
import { SummonComponent } from '../summon/summon.component';
import { TownChestComponent } from '../town-chest/town-chest.component';
import { WorldMapPanelComponent } from '../world-map-panel/world-map-panel.component';
import { ShopComponent } from '../shop/shop.component';
import { AdminPanelComponent } from '../admin-panel/admin-panel.component';
import { SkillEquipService } from 'src/app/services/skill-equip.service';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { AutoAttackService } from 'src/app/services/auto-attack.service';
import { NotificationBadgeService } from 'src/app/services/notification-badge.service';
import { AchievementService } from 'src/app/services/achievement.service';
import { QuestService } from 'src/app/services/quest.service';
import { CharacterStatsService } from 'src/app/services/character-stats.service';
import { UnlockService } from 'src/app/services/unlock.service';
import { SummonService } from 'src/app/services/summon.service';
import { WorldService } from 'src/app/services/world.service';
import { CityBuildService } from 'src/app/services/city-build.service';
import { DialogueService } from 'src/app/services/dialogue.service';
import { GameSettingsService } from 'src/app/services/game-settings.service';
import { AdminService } from 'src/app/services/admin.service';
import { EquipmentPanelService } from 'src/app/services/equipment-panel.service';
import { GlobalTalentsService } from 'src/app/services/global-talents.service';
import { ForgeService } from 'src/app/services/forge.service';
import { WorkbenchService } from 'src/app/services/workbench.service';
import { SawmillService } from 'src/app/services/sawmill.service';
import { HudSkillSlotsService } from 'src/app/services/hud-skill-slots.service';
import { BuildPanelComponent } from '../build-panel/build-panel.component';
import { BuildShopComponent } from '../build-shop/build-shop.component';
import { ForgeComponent } from '../forge/forge.component';
import { GlobalTalentsComponent } from '../global-talents/global-talents.component';
import { MapChestWindowComponent } from '../map-chest-window/map-chest-window.component';
import { RefugioWindowComponent } from '../refugio-window/refugio-window.component';
import { WorkbenchWindowComponent } from '../workbench-window/workbench-window.component';
import { SawmillWindowComponent } from '../sawmill-window/sawmill-window.component';
import { FarmWindowComponent, MillWindowComponent } from '../farm-window/farm-window.component';
import { MineWindowComponent } from '../mine-window/mine-window.component';
import { CaveWorksWindowComponent } from '../cave-works-window/cave-works-window.component';
import { FarmPenWindowComponent } from '../farm-pen-window/farm-pen-window.component';

/** Botones del hub bloqueados a mano (candado, mismo look que Construir) mientras no
 *  tengan condición de desbloqueo. Para abrir uno: ponerlo a false o sustituirlo por su
 *  condición real en el getter correspondiente. */
const FOOTER_LOCKED = {
  globalTalents: true,
  chat: true,
};

@Component({
  selector: 'app-footer-bar',
  templateUrl: './footer-bar.component.html',
  styleUrls: ['./footer-bar.component.scss'],
  standalone: false
})
export class FooterBarComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('gameSettingsModal') gameSettingsModal!: ModalContainerComponent;
  @ViewChild('inventoryModal')   inventoryModal!:   ModalContainerComponent;
  @ViewChild('equipmentModal')   equipmentModal!:   ModalContainerComponent;
  @ViewChild('hubButtons') private hubButtons?: ElementRef<HTMLElement>;
  @ViewChild('hubToggle', { read: ElementRef }) private hubToggle?: ElementRef<HTMLElement>;
  private hubObserver?: MutationObserver;
  private ngZone = inject(NgZone);
  @ViewChild('summonModal')      summonModal!:      ModalContainerComponent;
  @ViewChild('chestModal')       chestModal!:       ModalContainerComponent;
  @ViewChild('skillDetailModal') skillDetailModal!: ModalContainerComponent;
  @ViewChild('worldMapModal')    worldMapModal!:    ModalContainerComponent;
  @ViewChild('shopModal')        shopModal!:        ModalContainerComponent;
  @ViewChild('adminModal')       adminModal!:       ModalContainerComponent;
  @ViewChild('buildModal')       buildModal!:       ModalContainerComponent;
  @ViewChild('buildShopModal')   buildShopModal!:   ModalContainerComponent;
  @ViewChild('forgeModal')       forgeModal!:       ModalContainerComponent;
  @ViewChild('globalTalentsModal') globalTalentsModal!: ModalContainerComponent;
  @ViewChild('mapChestModal')    mapChestModal!:    ModalContainerComponent;
  @ViewChild('refugioModal')     refugioModal!:     ModalContainerComponent;
  @ViewChild('workbenchModal')   workbenchModal!:   ModalContainerComponent;
  @ViewChild('farmModal')        farmModal!:        ModalContainerComponent;
  @ViewChild('farmPenModal')     farmPenModal!:     ModalContainerComponent;
  @ViewChild('millModal')        millModal!:        ModalContainerComponent;
  @ViewChild('mineModal')        mineModal!:        ModalContainerComponent;
  @ViewChild('caveModal')        caveModal!:        ModalContainerComponent;

  private detailSub:        Subscription;
  private closeSub:         Subscription;
  private sceneStartingSub: Subscription;
  private townChestSub:      Subscription;
  private townChestCloseSub: Subscription;
  private worldSub:          Subscription;
  private placementSub:      Subscription;
  private equipViewSub:      Subscription;
  private moveModeSub:       Subscription;
  private deleteModeSub:     Subscription;
  private openWindowSub:     Subscription;
  private closeWindowSub:    Subscription;
  private forgeTabSub:       Subscription;
  private equipCloseRightSub: Subscription;
  private equipCloseSelfSub: Subscription;
  private workbenchTabSub:   Subscription;
  private inventoryOpenedByChest = false;
  private inventoryOpenedByShop = false;
  private inventoryOpenedByForge = false;
  private inventoryOpenedByWorkbench = false;

  /** Candado: false = modo edición de habilidades del HUD (skillEquip.hudEditMode). */
  locked = true;
  /** ¿Hay alguna habilidad equipada en una ranura del HUD VISIBLE (su talento global
   *  SKILL_SLOT_NODES desbloqueado)? El candado (editar HUD) solo tiene sentido si hay algo
   *  que editar; una skill en una ranura oculta no cuenta. */
  get hasHudSkill(): boolean {
    return this.hudSlots.slots.some((s, i) => !!s && this.hudSlots.isOpen(i));
  }
  /** Hub de botones (abajo-izquierda): arranca COLAPSADO al entrar en la app /
   *  loguearse; el tirador lo despliega. */
  /** El hub arranca ABIERTO: los botones se ven de entrada, sin tener que desplegarlos. */
  hubOpen = true;
  /** Id del mapa actual: el botón de construir solo aparece en 'hogar'. */
  currentMapId = 'hogar';

  private skillEquipService      = inject(SkillEquipService);
  private playerBridge           = inject(PlayerBridgeService);
  autoAttack                     = inject(AutoAttackService);
  badges                         = inject(NotificationBadgeService);
  unlocks                        = inject(UnlockService);
  private summonService          = inject(SummonService);
  private worldService           = inject(WorldService);
  private cityBuild              = inject(CityBuildService);
  admin                          = inject(AdminService);
  private equipPanel             = inject(EquipmentPanelService);
  private achievements           = inject(AchievementService);
  private quests                 = inject(QuestService);
  private charStats              = inject(CharacterStatsService);

  /** Punto de novedad del botón Perfil: novedad de equipo (misión, stats…) o un logro
   *  por cobrar. Antes iba en la pastilla del nombre (top-bar). */
  get profileBadge(): boolean {
    return this.badges.has('equip') || this.achievements.hasClaimable();
  }
  /** Guía de la misión de nivel: el botón Perfil brilla mientras falte asignar el
   *  punto de talento o el de stats. */
  get profileGuide(): boolean {
    return this.quests.talentGuidePending()
        || (this.quests.levelGuideActive() && this.charStats.freePoints > 0);
  }
  private globalTalents          = inject(GlobalTalentsService);
  private hudSlots               = inject(HudSkillSlotsService);
  private dialogue               = inject(DialogueService);
  private translate              = inject(TranslateService);
  private gameSettings           = inject(GameSettingsService);
  private forgeService           = inject(ForgeService);
  private workbenchService       = inject(WorkbenchService);
  private sawmillService         = inject(SawmillService);

  // ── Chat ──────────────────────────────────────────────────────────────────
  // El botón vive aquí, pero la ventana la pinta app-chat-log: el estado compartido
  // está en DialogueService.
  readonly chatOpen$   = this.dialogue.chatOpen$;
  readonly chatUnread$ = this.dialogue.chatUnread$;

  /** ¿Chat activado en Ajustes? Oculta el botón si no. */
  get chatEnabled(): boolean { return this.gameSettings.chatEnabled; }

  /** Chat BLOQUEADO (candado, como Construir) hasta que se defina cómo se desbloquea. */
  get chatLocked(): boolean { return FOOTER_LOCKED.chat && !this.admin.isAdmin; }

  toggleChat(): void {
    if (this.chatLocked) return;
    this.dialogue.toggleChat();
  }

  /** Auto-ataque: al cobrar la primera cacería (feature 'hud.autoAttack'), con su
   *  talento global o, en modo admin, siempre. Las misiones avisan también al terminar
   *  de cargar el personaje, que es cuando la feature se puede evaluar. */
  readonly autoAttackUnlocked$ = combineLatest([
    this.globalTalents.autoAttackUnlocked$,
    this.admin.isAdmin$,
    merge(this.unlocks.changes$, this.quests.changes$).pipe(
      startWith(null),
      map(() => this.unlocks.isUnlocked('hud.autoAttack')),
      distinctUntilChanged(),
    ),
  ]).pipe(map(([talent, admin, quest]) => talent || admin || quest));

  /** Flag (personaje): ya ha pulsado el auto-ataque alguna vez → deja de brillar. */
  private static readonly AUTO_ATTACK_USED_FLAG = 'hud.autoAttack.used';

  /** Guía: el auto-ataque acaba de aparecer (primera cacería cobrada) y aún no se ha
   *  probado → brilla hasta el primer toque. */
  get autoAttackGuide(): boolean {
    if (this.admin.isAdmin || this.unlocks.hasFlag(FooterBarComponent.AUTO_ATTACK_USED_FLAG)) return false;
    const def = this.quests.byId('caza_slimes');
    return !!def && this.quests.isCompleted(def);
  }

  /** Arranque sin tutorial: mientras dura (hasta que Mordekai da la primera cacería y se
   *  abre el portal a 1-1) los botones
   *  BLOQUEADOS del hub ni se ven; después vuelven con su candado, como anzuelo. Si la
   *  misión no está en la cadena del personaje cuenta como hecha. */
  get introDone(): boolean {
    return this.admin.isAdmin || this.quests.missionGiven('caza_slimes');
  }
  private autoAttackLockSub?: Subscription;

  /** Modo Mundo (runner): oculta el toggle de página del footer. */
  readonly runMode$ = this.playerBridge.runMode$;
  private runModeSub: Subscription;

  /** Modal "Has muerto" (Modo Mundo): al aceptar te lleva a la capital del planeta. */
  runDeadOpen = false;
  private runDeathSub?: Subscription;
  private closeMenusSub?: Subscription;

  constructor() { }

  // ── Muerte en el Modo Mundo ─────────────────────────────────────────────────
  acceptDeath(): void {
    this.runDeadOpen = false;
    this.playerBridge.requestExitRun();   // reanuda, resetea progreso y va a la capital
  }

  ngOnInit() {
    // Al entrar al runner, volver a la página principal (el toggle se oculta, así que
    // no debe quedarse atascado en la página de skills).
    this.runModeSub = this.runMode$.subscribe(active => {
      if (!active) {
        // Al salir del Modo Mundo (volver a la ciudad), cerrar el modal de muerte:
        // su backdrop (z-index 9999) taparía la ciudad e impediría abrir cualquier menú.
        this.runDeadOpen = false;
      }
    });
    // Muerte en el Modo Mundo → modal "Has muerto".
    this.runDeathSub = this.playerBridge.runDeath$.subscribe(() => { this.runDeadOpen = true; });
    // Modo Mundo: tocar la pantalla cierra todos los paneles del footer.
    this.closeMenusSub = this.playerBridge.closeMenusRequest$.subscribe(() => this.closeAllPanels());
    this.closeSub = this.skillEquipService.closeSkillPanels$.subscribe(() => {
      if (this.skillDetailModal?.isOpenModal()) this.skillDetailModal.close();
      this.skillEquipService.activeSlot       = null;
      this.skillEquipService.selectedAbilityId = null;
    });
    this.townChestSub = this.summonService.townChestOpen$.subscribe((chestId) => {
      if (!this.chestModal?.isOpenModal()) this.openChest(chestId);
      if (!this.inventoryModal?.isOpenModal()) {
        this.openInventory();
        this.inventoryOpenedByChest = true;
      }
    });

    this.townChestCloseSub = this.summonService.townChestCloseRequest$.subscribe(() => {
      if (this.chestModal?.isOpenModal()) this.chestModal.close();
      if (this.inventoryOpenedByChest && this.inventoryModal?.isOpenModal()) {
        this.inventoryModal.close();
      }
      this.inventoryOpenedByChest = false;
    });

    this.worldSub = this.worldService.currentMap$.subscribe(map => {
      this.currentMapId = map.id;
      // Al salir de la ciudad: cierra el panel y cancela cualquier colocación en curso.
      if (map.id !== 'hogar') {
        if (this.buildModal?.isOpenModal()) this.buildModal.close();
        this.cityBuild.cancelPlacement();
        this.cityBuild.cancelMoveMode();
        this.cityBuild.cancelDeleteMode();
        this.cityBuild.cancelDelete();
      }
    });

    // Al seleccionar un construible, cierra TODAS las ventanas para colocar el
    // ghost sin paneles de por medio (el ghost ya vive en Phaser).
    this.placementSub = this.cityBuild.placementMode$.subscribe(def => {
      if (def) this.closeAllPanels();
    });

    // Alguien pide una vista concreta del equipo (p.ej. pulsar la herramienta de la guía
    // en el inventario): abre la ventana si estaba cerrada; ella aplica la vista.
    // Tocar algo equipado en el perfil cierra la ventana de la derecha.
    this.equipCloseRightSub = this.equipPanel.closeRight$.subscribe(() => this.closeOtherOnSide('right', null));
    this.equipCloseSelfSub = this.equipPanel.closeSelf$.subscribe(() => {
      if (this.equipmentModal?.isOpenModal()) this.equipmentModal.close();
    });

    this.equipViewSub = this.equipPanel.openRequest$.subscribe(() => {
      if (!this.equipmentModal.isOpenModal()) this.openEquipment();
    });

    // Al entrar en "mover edificio", cierra todas las ventanas para poder pinchar
    // un edificio del mapa sin paneles de por medio.
    this.moveModeSub = this.cityBuild.moveMode$.subscribe(active => {
      if (active) this.closeAllPanels();
    });

    // Igual al entrar en "borrar edificio": cierra las ventanas para pinchar el mapa.
    this.deleteModeSub = this.cityBuild.deleteMode$.subscribe(active => {
      if (active) this.closeAllPanels();
    });

    // Pulsar un edificio con ventana en el mapa (la tienda, las estaciones de oficio…)
    // la abre a la izquierda. La tienda tiene su ventana propia; el resto de estaciones
    // (fragua, fundición…) abren de momento el mismo menú de forja (vacío).
    this.openWindowSub = this.cityBuild.openWindow$.subscribe(type => {
      if (type === 'shop')           this.openBuildShop();
      else if (type === 'mapChest')  this.openMapChestWindow();
      else if (type === 'refugio')   this.openRefugioWindow();
      else if (type === 'workbench') this.openWorkbenchWindow();
      else if (type === 'sawmill')   this.openWorkbenchWindow('sawmill');
      else if (type === 'farm' || type === 'farmland') this.openFarmWindow();
      else if (type === 'windmill')  this.openMillWindow();
      else if (type === 'mine')      this.openMineWindow();
      else if (type === 'caveWorks') this.openCaveWindow();
      else if (type === 'stable')    this.openFarmPen();
      else                           this.openForge();
    });

    // La escena pide cerrar la ventana del edificio (jugador se alejó de la tienda/fragua).
    // Forja: la pestaña Mejoras no usa el inventario → se cierra; al volver a Forja se
    // reabre (marcado como abierto por la forja, así se cierra con ella).
    this.forgeTabSub = this.forgeService.tab$.subscribe(tab => {
      if (!this.forgeModal?.isOpenModal()) return;
      if (tab === 'mejoras') {
        if (this.inventoryModal?.isOpenModal()) this.inventoryModal.close();
      } else if (!this.inventoryModal?.isOpenModal()) {
        this.openInventory();
        this.inventoryOpenedByForge = true;
      }
    });

    // Mesa de trabajo: el inventario no se abre con ella (ni en Mesa ni en Mejoras).
    const closeInventoryForBench = () => {
      if (!this.workbenchModal?.isOpenModal()) return;
      if (this.inventoryModal?.isOpenModal()) this.inventoryModal.close();
    };
    this.workbenchTabSub = this.workbenchService.tab$.subscribe(closeInventoryForBench);
    this.workbenchTabSub.add(this.sawmillService.tab$.subscribe(closeInventoryForBench));

    this.closeWindowSub = this.cityBuild.closeWindow$.subscribe(() => {
      if (this.buildShopModal?.isOpenModal()) this.buildShopModal.close();
      if (this.forgeModal?.isOpenModal())     this.forgeModal.close();
      if (this.mapChestModal?.isOpenModal())  this.mapChestModal.close();
      if (this.refugioModal?.isOpenModal())   this.refugioModal.close();
      if (this.workbenchModal?.isOpenModal()) this.workbenchModal.close();
      if (this.farmModal?.isOpenModal())      this.farmModal.close();
      if (this.farmPenModal?.isOpenModal())   this.farmPenModal.close();
      if (this.millModal?.isOpenModal())      this.millModal.close();
      if (this.mineModal?.isOpenModal())      this.mineModal.close();
    });

    // Si el auto-ataque NO está desbloqueado (mejora de cuenta), apágalo: el FAB
    // desaparece del HUD y no debe seguir activo por debajo.
    this.autoAttackLockSub = this.autoAttackUnlocked$.subscribe(unlocked => {
      if (!unlocked) this.autoAttack.isEnabled = false;
    });

    this.sceneStartingSub = this.playerBridge.sceneStarting$.subscribe(() => {
      this.locked = true;
      this.skillEquipService.hudEditMode       = false;
      this.skillEquipService.activeSlot        = null;
      this.skillEquipService.selectedAbilityId = null;
    });
  }

  ngAfterViewInit() {
    const row = this.hubButtons?.nativeElement;
    const hub = row?.parentElement;
    if (!row || !hub) return;
    // Recalcular la animación del tirador cuando aparece/desaparece un botón (*ngIf) o
    // el hub cambia de lado (Modo Mundo). Fuera de Angular: solo toca variables CSS.
    this.ngZone.runOutsideAngular(() => {
      this.hubObserver = new MutationObserver(() => this.layoutHub());
      this.hubObserver.observe(row, { childList: true });
      this.hubObserver.observe(hub, { attributes: true, attributeFilter: ['class'] });
      this.layoutHub();
    });
  }

  /** Anima el plegado del hub con la fila REAL: para cada botón mide cuánto le falta
   *  hasta el tirador (--dx) y le da un retardo según su cercanía (--d, el más cercano
   *  primero). Vale para cualquier número de botones y para ambos lados. */
  private layoutHub(): void {
    const row = this.hubButtons?.nativeElement, toggle = this.hubToggle?.nativeElement;
    if (!row || !toggle) return;
    const center = (el: HTMLElement) => el.offsetLeft + el.offsetWidth / 2;  // sin transform
    const tx = center(toggle);
    const plates = Array.from(row.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('icon-menu-wrapper'));
    const byDist = plates.map(el => ({ el, dx: tx - center(el) }))
      .sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx));
    byDist.forEach(({ el, dx }, k) => {
      el.style.setProperty('--dx', `${Math.round(dx)}px`);
      el.style.setProperty('--d', `${(k * 0.05).toFixed(2)}s`);
    });
  }

  ngOnDestroy() {
    this.hubObserver?.disconnect();
    this.runModeSub?.unsubscribe();
    this.runDeathSub?.unsubscribe();
    this.closeMenusSub?.unsubscribe();
    this.detailSub?.unsubscribe();
    this.closeSub?.unsubscribe();
    this.sceneStartingSub?.unsubscribe();
    this.townChestSub?.unsubscribe();
    this.townChestCloseSub?.unsubscribe();
    this.worldSub?.unsubscribe();
    this.placementSub?.unsubscribe();
    this.equipViewSub?.unsubscribe();
    this.moveModeSub?.unsubscribe();
    this.deleteModeSub?.unsubscribe();
    this.openWindowSub?.unsubscribe();
    this.closeWindowSub?.unsubscribe();
    this.forgeTabSub?.unsubscribe();
    this.equipCloseRightSub?.unsubscribe();
    this.equipCloseSelfSub?.unsubscribe();
    this.workbenchTabSub?.unsubscribe();
    this.autoAttackLockSub?.unsubscribe();
  }

  private closeOtherOnSide(side: 'left' | 'right', except: ModalContainerComponent) {
    const groups: Record<'left' | 'right', ModalContainerComponent[]> = {
      left:  [this.summonModal, this.chestModal, this.equipmentModal, this.skillDetailModal, this.worldMapModal, this.buildModal, this.buildShopModal, this.forgeModal, this.globalTalentsModal, this.mapChestModal, this.refugioModal, this.workbenchModal, this.farmModal, this.farmPenModal, this.millModal, this.mineModal, this.caveModal],
      right: [this.gameSettingsModal, this.inventoryModal, this.worldMapModal, this.shopModal, this.adminModal],
    };
    groups[side].forEach(m => { if (m !== except && m?.isOpenModal()) m.close(); });
  }

  /** Cierra todas las ventanas/paneles del footer (ambos lados, incl. persistentes). */
  private closeAllPanels() {
    [this.gameSettingsModal, this.inventoryModal, this.equipmentModal,
     this.summonModal, this.chestModal, this.skillDetailModal,
     this.worldMapModal, this.shopModal, this.adminModal, this.buildModal, this.buildShopModal, this.forgeModal, this.globalTalentsModal, this.mapChestModal, this.refugioModal, this.workbenchModal, this.farmModal, this.farmPenModal, this.millModal, this.mineModal, this.caveModal]
      .forEach(m => { if (m?.isOpenModal()) m.close(); });
  }

  toggleHub() { this.hubOpen = !this.hubOpen; }

  toggleAutoAttack() {
    this.autoAttack.toggle();
    // Primer toque tras ganarlo en la cacería: es el momento de contar que es un idle
    // (sigue peleando con el juego cerrado) — el motivo para volver.
    if (this.autoAttackGuide) {
      this.dialogue.show('Kugo', this.translate.instant('NPC.KUGO_AUTO_HINT'), { manual: true });
    }
    if (!this.unlocks.hasFlag(FooterBarComponent.AUTO_ATTACK_USED_FLAG)) {
      this.unlocks.setFlag(FooterBarComponent.AUTO_ATTACK_USED_FLAG, 'char');
    }
  }

  /** Candado: alterna entre USAR (locked) y EDITAR (unlocked) las habilidades del HUD.
   *  En modo editar, hudEditMode = true → los 3 botones de habilidad permiten asignar. */
  toggleLock() {
    this.locked = !this.locked;
    this.skillEquipService.hudEditMode = !this.locked;
    if (this.locked) {
      if (this.skillDetailModal?.isOpenModal()) this.skillDetailModal.close();
      this.skillEquipService.closeSkillPanels$.next();
      this.skillEquipService.activeSlot        = null;
      this.skillEquipService.selectedAbilityId = null;
    }
  }

  openGameSettings() {
    if (this.gameSettingsModal.isOpenModal()) {
      this.gameSettingsModal.close();
    } else {
      this.closeOtherOnSide('right', this.gameSettingsModal);
      this.gameSettingsModal.open(GameSettingsPageComponent, 'game-settings');
    }
  }

  openInventory() {
    if (this.inventoryModal.isOpenModal()) {
      this.inventoryModal.close();
    } else {
      this.closeOtherOnSide('right', this.inventoryModal);
      this.inventoryModal.open(InventoryComponent, 'inventory');
    }
  }

  openEquipment() {
    if (this.equipmentModal.isOpenModal()) {
      this.equipmentModal.close();
    } else {
      // El equipo sustituye a la mesa de trabajo (mismo lado): el inventario que abrió la
      // mesa se queda abierto — vas a equipar desde él (p.ej. el pico/hacha recién hecho).
      this.inventoryOpenedByWorkbench = false;
      this.closeOtherOnSide('left', this.equipmentModal);
      this.equipmentModal.open(EquipmentComponent, 'equipment');
    }
  }

  openWorldMap() {
    if (this.worldMapModal.isOpenModal()) {
      this.worldMapModal.close();
    } else {
      // Ocupa todo el ancho: cierra los paneles de ambos lados
      this.closeOtherOnSide('left',  this.worldMapModal);
      this.closeOtherOnSide('right', this.worldMapModal);
      this.worldMapModal.open(WorldMapPanelComponent, 'world-map');
    }
  }

  openSummon() {
    if (this.summonModal.isOpenModal()) {
      this.summonModal.close();
    } else {
      this.closeOtherOnSide('left', this.summonModal);
      this.summonModal.open(SummonComponent, 'summon');
    }
  }

  openChest(chestId: string) {
    if (this.chestModal.isOpenModal()) {
      this.chestModal.close();
    } else {
      this.closeOtherOnSide('left', this.chestModal);
      // Fijar el ID ANTES de abrir: TownChestComponent lo lee en su ngOnInit para
      // saber qué almacén cargar (solo hay una ventana de cofre abierta a la vez).
      this.summonService.townChestIsOpen$.next(chestId);
      this.chestModal.open(TownChestComponent, 'town-chest');
    }
  }

  onChestModalClosed() {
    this.summonService.townChestIsOpen$.next(null);
  }

  onBuildShopModalClosed() {
    this.cityBuild.windowOpen$.next(false);
    // Cierra el inventario si se abrió junto a la tienda.
    if (this.inventoryOpenedByShop && this.inventoryModal?.isOpenModal()) {
      this.inventoryModal.close();
    }
    this.inventoryOpenedByShop = false;
  }

  onForgeModalClosed() {
    this.cityBuild.windowOpen$.next(false);
    // Cierra el inventario si se abrió junto a la fundición.
    if (this.inventoryOpenedByForge && this.inventoryModal?.isOpenModal()) {
      this.inventoryModal.close();
    }
    this.inventoryOpenedByForge = false;
  }

  /** Abre el menú de la fundición a la izquierda. Marca windowOpen$ para que la escena
   *  lo cierre al alejarte, y abre también el inventario (derecha) para arrastrar
   *  materiales/combustible y recoger la salida (igual que la tienda). */
  openForge() {
    if (this.forgeModal.isOpenModal()) {
      this.forgeModal.close();
    } else {
      this.closeOtherOnSide('left', this.forgeModal);
      this.forgeModal.open(ForgeComponent, 'forge');
      this.cityBuild.windowOpen$.next(true);
      if (!this.inventoryModal?.isOpenModal()) {
        this.openInventory();
        this.inventoryOpenedByForge = true;
      }
    }
  }

  onMapChestModalClosed() {
    this.cityBuild.windowOpen$.next(false);
  }

  /** Ventana del ESTABLO (construible de Granja, izquierda): comprar/vender animales del
   *  corral y recoger huevos y leche. */
  openFarmPen() {
    if (this.farmPenModal.isOpenModal()) {
      this.farmPenModal.close();
    } else {
      this.closeOtherOnSide('left', this.farmPenModal);
      this.farmPenModal.open(FarmPenWindowComponent, 'farmPen');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  /** Ventana del MOLINO (construible de Granja, izquierda): tienda de semillas. */
  openMillWindow() {
    if (this.millModal.isOpenModal()) {
      this.millModal.close();
    } else {
      this.closeOtherOnSide('left', this.millModal);
      this.millModal.open(MillWindowComponent, 'farm');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  /** Ventana de la MINA (capataz de una caverna, izquierda): idle por pisos, ver MineService. */
  openMineWindow() {
    if (this.mineModal.isOpenModal()) {
      this.mineModal.close();
    } else {
      this.closeOtherOnSide('left', this.mineModal);
      this.mineModal.open(MineWindowComponent, 'workbench');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  /** Ventana de la CUEVA AUTOMÁTICA (izquierda): tolva, taladro o gólem que se haya tocado en la
   *  caverna (CaveWorksService.selected). Si ya está abierta, solo cambia lo que enseña. */
  openCaveWindow() {
    if (this.caveModal.isOpenModal()) return;
    this.closeOtherOnSide('left', this.caveModal);
    this.caveModal.open(CaveWorksWindowComponent, 'workbench');
  }

  /** Ventana del huerto de Asgard (skill de Agricultura, izquierda). */
  openFarmWindow() {
    if (this.farmModal.isOpenModal()) {
      this.farmModal.close();
    } else {
      this.closeOtherOnSide('left', this.farmModal);
      this.farmModal.open(FarmWindowComponent, 'farm');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  /** Ventana del refugio de 1-1 (capítulo 2, izquierda). Contenido por definir. */
  openRefugioWindow() {
    if (this.refugioModal.isOpenModal()) {
      this.refugioModal.close();
    } else {
      this.closeOtherOnSide('left', this.refugioModal);
      this.refugioModal.open(RefugioWindowComponent, 'refugio');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  /** ¿Estamos en Asgard (la nave)? Solo allí se ve Construir; en el resto, Campamento. */
  get isAsgard(): boolean { return this.currentMapId === 'hogar'; }

  /** Botón Campamento del hub (fuera de Asgard): abre las mejoras del mapa actual. A
   *  diferencia del cofre, no marca windowOpen$ (no depende de estar junto a nada). */
  openCamp() {
    if (this.mapChestModal.isOpenModal()) {
      this.mapChestModal.close();
    } else {
      this.closeOtherOnSide('left', this.mapChestModal);
      this.mapChestModal.open(MapChestWindowComponent, 'mapChest');
    }
  }

  /** Ventana del cofre central del mapa (izquierda). De momento placeholder. */
  openMapChestWindow() {
    if (this.mapChestModal.isOpenModal()) {
      this.mapChestModal.close();
    } else {
      this.closeOtherOnSide('left', this.mapChestModal);
      this.mapChestModal.open(MapChestWindowComponent, 'mapChest');
      this.cityBuild.windowOpen$.next(true);
    }
  }

  onWorkbenchModalClosed() {
    this.cityBuild.windowOpen$.next(false);
    // Cierra el inventario si se abrió junto a la mesa.
    if (this.inventoryOpenedByWorkbench && this.inventoryModal?.isOpenModal()) {
      this.inventoryModal.close();
    }
    this.inventoryOpenedByWorkbench = false;
  }

  /** Ventana de la mesa de trabajo (izquierda): marca windowOpen$ para que la escena la
   *  cierre al alejarte. Al abrirla se CIERRA el inventario (deja sitio a la ficha del objeto). */
  /** Estación abierta en el modal de la mesa (lo comparten la mesa de trabajo y la de leñador). */
  private benchKind: 'workbench' | 'sawmill' | null = null;

  openWorkbenchWindow(kind: 'workbench' | 'sawmill' = 'workbench') {
    if (this.workbenchModal.isOpenModal() && this.benchKind === kind) {
      this.workbenchModal.close();
    } else {
      if (this.workbenchModal.isOpenModal()) this.workbenchModal.close();   // era la otra estación
      this.benchKind = kind;
      this.closeOtherOnSide('left', this.workbenchModal);
      this.workbenchModal.open(kind === 'sawmill' ? SawmillWindowComponent : WorkbenchWindowComponent, 'workbench');
      this.cityBuild.windowOpen$.next(true);
      if (this.inventoryModal?.isOpenModal()) this.inventoryModal.close();
      this.inventoryOpenedByWorkbench = false;
    }
  }

  /** Construir sigue BLOQUEADO mientras no se haya aprendido ninguna receta: sin
   *  recetas el panel saldría vacío, así que mejor un candado que una ventana vacía. */
  get buildLocked(): boolean {
    // Modo admin: siempre abierto (su panel ya lista todo el catálogo construible).
    return !this.admin.isAdmin && !this.cityBuild.hasAnyRecipe();
  }

  /** Guía: el banco de trabajo está aprendido pero sin construir → el botón Construir
   *  brilla (con el panel cerrado; abierto, brilla su ficha dentro). */
  get buildGuide(): boolean {
    return this.cityBuild.isGuideBuild(this.cityBuild.guideType());
  }

  openBuild() {
    if (this.buildLocked) return;
    if (this.buildModal.isOpenModal()) {
      this.buildModal.close();
    } else {
      this.closeOtherOnSide('left', this.buildModal);
      this.buildModal.open(BuildPanelComponent, 'build');
    }
  }

  openBuildShop() {
    if (this.buildShopModal.isOpenModal()) {
      this.buildShopModal.close();
    } else {
      this.closeOtherOnSide('left', this.buildShopModal);
      this.buildShopModal.open(BuildShopComponent, 'build-shop');
      this.cityBuild.windowOpen$.next(true);
      // Abre también el inventario (a la derecha) para gestionar lo comprado.
      if (!this.inventoryModal?.isOpenModal()) {
        this.openInventory();
        this.inventoryOpenedByShop = true;
      }
    }
  }

  /** Botón "tienda" (minimapa): TIENDA PREMIUM (de pago, a nivel de cuenta). No tiene
   *  nada que ver con la tienda construible de la ciudad (BuildShopComponent, que se
   *  abre desde su edificio con oro del juego). De momento es un placeholder. */
  openShop() {
    if (this.shopModal.isOpenModal()) {
      this.shopModal.close();
    } else {
      this.closeOtherOnSide('right', this.shopModal);
      this.shopModal.open(ShopComponent, 'shop');
    }
  }

  /** Ventana de admin: panel derecho, abierto desde el botón del minimapa. */
  openAdmin() {
    if (this.adminModal.isOpenModal()) {
      this.adminModal.close();
    } else {
      this.closeOtherOnSide('right', this.adminModal);
      this.adminModal.open(AdminPanelComponent, 'admin');
    }
  }

  /** Talentos globales BLOQUEADOS (candado, como Construir) hasta definir su desbloqueo. */
  get globalTalentsLocked(): boolean { return FOOTER_LOCKED.globalTalents && !this.admin.isAdmin; }

  /** Talentos globales de la cuenta: panel izquierdo (de momento solo el nivel total). */
  openGlobalTalents() {
    if (this.globalTalentsLocked) return;
    if (this.globalTalentsModal.isOpenModal()) {
      this.globalTalentsModal.close();
    } else {
      this.closeOtherOnSide('left', this.globalTalentsModal);
      this.globalTalentsModal.open(GlobalTalentsComponent, 'global-talents');
    }
  }
}
