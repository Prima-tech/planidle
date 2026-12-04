import { COIN_DROP, coinMetalFor } from '../../utils/coins';
import { Component, NgZone, OnDestroy, inject } from '@angular/core';
import { FarmService } from 'src/app/services/farm.service';
import { CaveWorksService } from 'src/app/services/cave-works.service';
import { Capacitor } from '@capacitor/core';
import { Subscription, timer } from 'rxjs';
import { filter, map, distinctUntilChanged } from 'rxjs/operators';
import { gameDayPhase, isGameNight } from 'src/app/scenes/gamescene/world-clock';
import { Router } from '@angular/router';
import { GameScene } from 'src/app/scenes/gamescene/gamescene';
import { NATIVE_DPR, MINIMAP_COLLAPSE_EVENT, MINIMAP_COLLAPSED_ATTR } from 'src/app/scenes/gamescene/constants';
import { MobileHUDScene } from 'src/app/scenes/mobile-hud.scene';
import { WorldRunScene } from 'src/app/scenes/worldrun/worldrun.scene';
import { ProfileService } from 'src/app/services/profile';
import Phaser from 'phaser';
import { MapService } from 'src/app/services/map.service';
import { SceneManager } from 'src/app/scenes/scene-manager';
import { AsgardService } from 'src/app/services/asgard';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { InventoryService, InventoryItem } from 'src/app/services/inventory.service';
import { WorldService } from 'src/app/services/world.service';
import { PlayerStateService } from 'src/app/services/player-state.service';
import { SaveService } from 'src/app/services/save.service';
import { KillService } from 'src/app/services/kill.service';
import { MapStatsService } from 'src/app/services/map-stats.service';
import { OfflineGains, AfkItemGain } from 'src/app/services/offline-gains.service';
import { REGISTRY_KEYS } from 'src/app/scenes/game-registry';
import { CharacterStatsService } from 'src/app/services/character-stats.service';
import { EquipmentService } from 'src/app/services/equipment.service';
import { GatheringEquipmentService } from 'src/app/services/gathering-equipment.service';
import { GatheringSkillsService } from 'src/app/services/gathering-skills.service';
import { ChopEnergyService } from 'src/app/services/chop-energy.service';
import { SummonService } from 'src/app/services/summon.service';
import { SkillActivationService } from 'src/app/services/skill-activation.service';
import { BuffService } from 'src/app/services/buff.service';
import { AllyService } from 'src/app/services/ally.service';
import { AutoAttackService } from 'src/app/services/auto-attack.service';
import { GameSettingsService } from 'src/app/services/game-settings.service';
import { PanelStateService } from 'src/app/services/panel-state.service';
import { RegenService } from 'src/app/services/regen.service';
import { AmbientChatService } from 'src/app/services/ambient-chat.service';
import { PlanetViewHostService } from 'src/app/services/planet-view-host.service';
import { prewarmPlanetGlobe } from 'src/app/scenes/planet-view.scene';
import { APP_VERSION } from 'src/app/version';
import { HudSkillSlotsService } from 'src/app/services/hud-skill-slots.service';
import { SkillEquipService } from 'src/app/services/skill-equip.service';
import { TalentService } from 'src/app/services/talent.service';
import { NotificationBadgeService } from 'src/app/services/notification-badge.service';
import { InteractionService } from 'src/app/services/interaction.service';
import { CityBuildService } from 'src/app/services/city-build.service';
import { ConnectionService } from 'src/app/services/connection.service';
import { UnlockService } from 'src/app/services/unlock.service';
import { mapVisitedFlag } from 'src/app/services/unlock-config';
import { ActivityService } from 'src/app/services/activity.service';
import { DialogueService } from 'src/app/services/dialogue.service';
import { ForgeService } from 'src/app/services/forge.service';
import { MapUpgradesService } from 'src/app/services/map-upgrades.service';
import { MapDominionService } from 'src/app/services/map-dominion.service';
import { AdminService } from 'src/app/services/admin.service';
import { GlobalTalentsService } from 'src/app/services/global-talents.service';
import { AudioService } from 'src/app/services/audio.service';
import { QuestService } from 'src/app/services/quest.service';
import { GameLogService } from 'src/app/services/game-log.service';
import { RunProgressService } from 'src/app/services/run-progress.service';
import { PortalUnlockService } from 'src/app/services/portal-unlock.service';
import { TranslateService } from '@ngx-translate/core';

/** localStorage: '1' si el minimapa está plegado con el tirador. */
const MINIMAP_COLLAPSED_KEY = 'minimap_collapsed';

@Component({
  selector: 'app-layout',
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.scss'],
  standalone: false
})
export class LayoutComponent implements OnDestroy {
  /** Pantalla completa (solo en el NAVEGADOR: la APK ya va a pantalla completa). En el
   *  iPhone Safari no deja: el botón no sale si el navegador no lo soporta. */
  readonly isWeb = !Capacitor.isNativePlatform();
  readonly canFullscreen = this.isWeb && !!document.documentElement.requestFullscreen;
  /** Navegador: al cambiar el tamaño de la ventana (pantalla completa, girar el móvil) el
   *  lienzo de Phaser se reajusta. En la APK el tamaño es fijo (ver registerServices). */
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private onWinResize = () => {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      const g = this.phaserGame, dpr = NATIVE_DPR;
      if (!g) return;
      const w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
      if (g.scale.width !== w || g.scale.height !== h) g.scale.resize(w, h);
    }, 150);
  };
  isFullscreen = !!document.fullscreenElement;
  private onFsChange = () => this.ngZone.run(() => {
    this.isFullscreen = !!document.fullscreenElement;
    this.syncFsDock();
  });

  // ── Botón de pantalla completa «volador» ──
  /** true = el botón está en su hueco junto al minimapa (el fijo del centro, oculto). */
  fsDocked = false;
  /** Posición en vuelo del botón fijo (px); null = su sitio de CSS, arriba en el centro. */
  fsFlyStyle: Record<string, string> | null = null;
  private fsTimer: ReturnType<typeof setTimeout> | undefined;
  private static readonly FS_DOCK_DELAY_MS = 1000;
  private static readonly FS_FLIGHT_MS = 600;

  /** Maximizado y con el mapa a la vista → al segundo vuela al minimapa; si no, al centro. */
  private syncFsDock(): void {
    clearTimeout(this.fsTimer);
    if (!this.canFullscreen) return;
    const sceneUp = this.dataLoaded && this.sceneVisible;
    if (this.isFullscreen && sceneUp) {
      if (!this.fsDocked) {
        this.fsTimer = setTimeout(() => this.ngZone.run(() => this.flyFsToSlot()), LayoutComponent.FS_DOCK_DELAY_MS);
      }
      return;
    }
    if (this.fsDocked && sceneUp) { this.flyFsToCenter(); return; }
    // Pantalla de carga (el minimapa no existe): directo al centro, sin vuelo.
    this.fsDocked = false;
    this.fsFlyStyle = null;
  }

  private fsSlotRect(): DOMRect | null {
    const slot = document.querySelector('.minimap-btn--fs');
    return slot ? slot.getBoundingClientRect() : null;
  }

  private flyFsToSlot(): void {
    const r = this.fsSlotRect();
    if (!r) return;   // sin minimapa (modo run…): se queda en el centro
    this.fsFlyStyle = {
      left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, transform: 'none',
    };
    this.fsTimer = setTimeout(() => this.ngZone.run(() => {
      this.fsDocked = true;    // el hueco toma el relevo
      this.fsFlyStyle = null;  // el fijo vuelve, oculto, a su sitio
    }), LayoutComponent.FS_FLIGHT_MS);
  }

  private flyFsToCenter(): void {
    const r = this.fsSlotRect();
    this.fsDocked = false;
    if (!r) { this.fsFlyStyle = null; return; }
    // Aparece justo donde estaba el hueco y, al fotograma siguiente, vuela al centro.
    this.fsFlyStyle = {
      left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
      transform: 'none', transition: 'none',
    };
    this.fsTimer = setTimeout(() => this.ngZone.run(() => { this.fsFlyStyle = null; }), 30);
  }

  /** Maximiza (pantalla completa + horizontal, si el móvil deja bloquear el giro) o vuelve. */
  async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        (screen.orientation as any)?.unlock?.();
      } else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        await (screen.orientation as any)?.lock?.('landscape').catch((): void => undefined);
      }
    } catch { /* el navegador lo rechazó: no pasa nada */ }
  }

  /** Botón del aviso de girar (vertical): pantalla completa y bloqueo en horizontal.
   *  El bloqueo de orientación solo lo permiten los navegadores en pantalla completa. */
  async playLandscape(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      }
      await (screen.orientation as any)?.lock?.('landscape').catch((): void => undefined);
    } catch { /* el navegador lo rechazó: se queda el aviso */ }
  }

  config: Phaser.Types.Core.GameConfig | undefined;
  phaserGame: Phaser.Game | undefined;
  dataLoaded = false;
  sceneVisible = false;
  readonly appVersion = APP_VERSION;
  /** Consejo de la pantalla de carga: uno al azar, nuevo cada vez que se cambia de mapa. */
  loadingTipKey = LayoutComponent.randomTipKey();
  /** true tras el primer arranque completo: desde ahí, entre escenas, la portada negra de antes. */
  firstLoadDone = false;
  private static randomTipKey(): string { return 'LOADING.TIP_' + (1 + Math.floor(Math.random() * 6)); }
  pendingGains: OfflineGains | null = null;
  playerDead = false;
  private gainsSub: Subscription;
  private autoClaimSub: Subscription;
  private deathSub: Subscription;
  private sceneStartingSub: Subscription;
  private sceneReadySub: Subscription;
  private lvlSub: Subscription;
  private lastLvl: number | null = null;
  // Tick de change detection throttleado (~30 Hz) para la UI bindeada al juego,
  // ya que Phaser corre fuera de la zona de Angular (ver registerServices).
  private uiTick: ReturnType<typeof setInterval> | null = null;

  private farmService = inject(FarmService);
  private caveWorksService = inject(CaveWorksService);
  private allyService = inject(AllyService);

  constructor(
    private router: Router,
    private ngZone: NgZone,
    public profile: ProfileService,
    public mapService: MapService,
    public sceneManager: SceneManager,
    public asgardService: AsgardService,
    public playerBridgeService: PlayerBridgeService,
    public inventoryService: InventoryService,
    public worldService: WorldService,
    public playerStateService: PlayerStateService,
    private saveService: SaveService,
    private killService: KillService,
    private mapStatsService: MapStatsService,
    private equipmentService: EquipmentService,
    private summonService: SummonService,
    private characterStatsService: CharacterStatsService,
    private skillActivationService: SkillActivationService,
    private buffService: BuffService,
    private autoAttackService: AutoAttackService,
    private gameSettingsService: GameSettingsService,
    private panelStateService: PanelStateService,
    private regenService: RegenService,
    private hudSkillSlotsService: HudSkillSlotsService,
    private skillEquipService: SkillEquipService,
    private talentService: TalentService,
    private badges: NotificationBadgeService,
    private interactionService: InteractionService,
    private cityBuildService: CityBuildService,
    private gatheringEquipmentService: GatheringEquipmentService,
    private gatheringSkillsService: GatheringSkillsService,
    private chopEnergyService: ChopEnergyService,
    private connectionService: ConnectionService,
    private unlockService: UnlockService,
    private activityService: ActivityService,
    private dialogueService: DialogueService,
    private forgeService: ForgeService,
    private mapUpgradesService: MapUpgradesService,
    private mapDominionService: MapDominionService,
    private adminService: AdminService,
    private globalTalentsService: GlobalTalentsService,
    private audioService: AudioService,
    private questService: QuestService,
    public runProgressService: RunProgressService,
    private portalUnlockService: PortalUnlockService,
    private translateService: TranslateService,
    private ambientChatService: AmbientChatService,
    private gameLogService: GameLogService,
    private planetViewHost: PlanetViewHostService,
  ) {
    this.loadGame();
  }

  /** Guía: hay un plano en la mochila sin aprender (p.ej. el de la mesa de trabajo que da
   *  Mordekai) → la mochila brilla hasta que se aprende. */
  get blueprintPending(): boolean {
    if (this.adminService.isAdmin) return false;   // admin: sin brillos de guía
    return this.inventoryService.some(it => !!it.teachesBuild && !this.cityBuildService.isLearned(it.teachesBuild));
  }

  /** Botón de la tienda (monedas estigma) del aro del minimapa: aparece al cobrar la
   *  misión de armas, la que manda a ver a Kugo ('panel.shop'). En admin, siempre. */
  get shopUnlocked(): boolean {
    return this.adminService.isAdmin || this.unlockService.isUnlocked('panel.shop');
  }

  /** Minimapa plegado con el tirador del aro: el mapa se encoge hacia el centro y los
   *  botones se recolocan en columna a la derecha (el nombre se queda). Se recuerda. */
  /** Reloj del mundo bajo el minimapa: fase del día + minutos REALES que le quedan
   *  («Día · 9 min»). Con el ciclo día/noche apagado, siempre «Día» sin cuenta atrás. */
  readonly gameClock$ = timer(0, 1000).pipe(
    map(() => {
      if (!this.gameSettingsService.dayNight) return 'day|0|d';
      const { phase, realMinLeft } = gameDayPhase();
      return `${phase}|${realMinLeft}|${isGameNight() ? 'n' : 'd'}`;
    }),
    distinctUntilChanged(),
    map(v => {
      const [phase, min, n] = v.split('|');
      return {
        night: n === 'n',
        phaseKey: 'CLOCK.' + phase.toUpperCase(),
        min: +min,
        icon: phase === 'night' ? 'moon' : phase === 'day' ? 'sunny' : 'partly-sunny',
      };
    }),
  );

  minimapCollapsed = (() => { try { return localStorage.getItem(MINIMAP_COLLAPSED_KEY) === '1'; } catch { return false; } })();

  toggleMinimap(): void {
    this.minimapCollapsed = !this.minimapCollapsed;
    try { localStorage.setItem(MINIMAP_COLLAPSED_KEY, this.minimapCollapsed ? '1' : '0'); } catch { /* sin storage */ }
    this.applyMinimapCollapsed();
    window.dispatchEvent(new Event(MINIMAP_COLLAPSE_EVENT));
  }

  private applyMinimapCollapsed(): void {
    if (this.minimapCollapsed) document.documentElement.setAttribute(MINIMAP_COLLAPSED_ATTR, '');
    else document.documentElement.removeAttribute(MINIMAP_COLLAPSED_ATTR);
  }

  /** Arranque sin tutorial: el botón de la mochila no existe hasta que hay algo que
   *  mirar en ella — cae la daga de la primera misión o recoges cualquier cosa. Si esa
   *  misión no está en la cadena del personaje cuenta como hecha. */
  get bagUnlocked(): boolean {
    return this.adminService.isAdmin
        || this.questService.missionSatisfied('intro_slimes')
        || this.inventoryService.some(() => true);
  }

  /** Guía: la herramienta que pide equipar una misión ya está en la mochila. */
  get guideEquipPending(): boolean {
    if (this.adminService.isAdmin) return false;   // admin: sin brillos de guía
    return this.questService.pendingEquipItems().some(name => this.inventoryService.countByName(name) > 0);
  }

  ngOnInit(): void {
    this.applyMinimapCollapsed();   // antes de que arranque Phaser (la escena lo lee al crear)
    document.addEventListener('fullscreenchange', this.onFsChange);
    if (this.isWeb) window.addEventListener('resize', this.onWinResize);
    this.regenService.start();
    this.ambientChatService.start();   // charla ambiental de otros personajes en el chat
    // Misiones que se cobran solas: su frase de cierre la dice el NPC aquí (en un cobro
    // normal la dice quien cobra). `manual`: el jugador no está junto al NPC.
    this.autoClaimSub = this.questService.autoClaimed$.subscribe(q => {
      if (!q.claimDialogue) return;
      const player = this.asgardService.selectedPlayer?.name ?? this.translateService.instant('NPC.DEFAULT_PLAYER_NAME');
      this.dialogueService.show(q.claimDialogue.speaker,
        this.translateService.instant(q.claimDialogue.text, { player }), { manual: true });
    });

    this.gainsSub = this.saveService.pendingGains$
      .pipe(filter(g => g !== null))
      .subscribe(gains => {
        this.pendingGains = gains;
      });

    this.deathSub = this.playerBridgeService.death$.subscribe(() => {
      this.playerDead = true;
    });

    this.sceneStartingSub = this.playerBridgeService.sceneStarting$.subscribe(() => {
      this.ngZone.run(() => {
        if (this.dataLoaded && this.sceneVisible) this.firstLoadDone = true;
        this.sceneVisible = false;
        this.syncFsDock();
        this.loadingTipKey = LayoutComponent.randomTipKey();
        this.panelStateService.reset();
        this.asgardService.triggerCloseMenu();
      });
    });

    this.sceneReadySub = this.playerBridgeService.sceneReady$.subscribe(() => {
      this.ngZone.run(() => { this.sceneVisible = true; this.syncFsDock(); });
      // Mapa pisado → el mapa del mundo ya lo dibuja (solo salen los visitados).
      if (!this.playerBridgeService.runMode$.value) {
        this.unlockService.setFlag(mapVisitedFlag(this.worldService.currentMap$.value.id), 'char');
      }
      // Precalienta el globo del mapa del mundo (instancia Phaser aparcada y dormida) en
      // un hueco libre tras el primer mapa: así abrir el mapa desde el minimapa es
      // instantáneo. Idempotente (prewarm no hace nada si ya existe).
      this.ngZone.runOutsideAngular(() => setTimeout(() => {
        // Con timeout: con la partida pintando a 60 fps puede no haber NUNCA un hueco libre,
        // y sin él el globo no se precalentaba (la primera apertura lo creaba de cero).
        const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => void) | undefined;
        idle ? idle(() => this.planetViewHost.prewarm(), { timeout: 3000 }) : this.planetViewHost.prewarm();
        // El mapa pintado del planeta (terreno + textura RPG) se genera a trocitos en los
        // huecos entre frames, también en el móvil (allí no se precalienta el Phaser).
        prewarmPlanetGlobe(this.worldService.getCurrentMap().id, this.worldService.shipPlanet);
      }, 1500));
    });

    // Subir de nivel → badge "hay algo nuevo" en equipo (punto de stat por gastar).
    // isRestoring evita falsos positivos al cargar/cambiar de personaje.
    this.lvlSub = this.playerStateService.lvl$.subscribe((lvl: number) => {
      if (this.saveService.isRestoring || this.lastLvl === null) {
        this.lastLvl = lvl;
        return;
      }
      if (lvl > this.lastLvl) {
        this.badges.flag('equip.stats');
        this.audioService.play('levelup');
      }
      this.lastLvl = lvl;
    });

    this.asgardService.refreshData();
    // Diferido a una microtarea: ngOnInit ya ha corrido cuando empieza el arranque.
    // (Antes esperaba 1 s fijo a un FakeApiService de prueba; ver waitViewportSettled.)
    Promise.resolve().then(() => this.bootGame());
  }

  /** Carga el personaje y arranca Phaser. */
  private async bootGame(): Promise<void> {
    this.playerBridgeService.createPlayer();

    if (!this.phaserGame) {
      // Modo de conexión (local/Supabase) ANTES de cargar el personaje: SaveService lo
      // consulta para decidir si sincroniza con la nube. No vale hacerlo en ngOnInit,
      // porque loadGame() arranca desde el constructor y no esperaría a su lectura.
      await this.connectionService.load();
      const player = await this.asgardService.getSelectedPlayer();
      if (player?.id) {
        await this.saveService.loadCharacter(String(player.id));
        // Aplica el HP guardado al sprite: sin esto arranca con el default 100/100
        // aunque el personaje tenga más hpMax (la barra lee el sprite, no playerState)
        const state = this.playerStateService.snapshot();
        this.playerBridgeService.resetPlayerStatus(state.hp, state.hpMax);
      }
      await this.waitViewportSettled();
      this.registerServices();
    }

    this.dataLoaded = true;
    this.syncFsDock();
  }

  /** Espera a que el tamaño de la ventana deje de cambiar (`stableMs` seguidos sin
   *  cambios, máx. `maxMs`). En el arranque en frío del móvil la pantalla aún está
   *  girando a horizontal / entrando en inmersivo, y registerServices fija el tamaño del
   *  canvas para toda la sesión: si se toma antes de asentarse sale mal (más píxeles →
   *  lag). En escritorio resuelve en ~stableMs. */
  private waitViewportSettled(maxMs = 1000, stableMs = 150): Promise<void> {
    return new Promise(resolve => {
      const t0 = performance.now();
      let w = window.innerWidth, h = window.innerHeight, since = t0;
      const check = () => {
        const now = performance.now();
        if (window.innerWidth !== w || window.innerHeight !== h) {
          w = window.innerWidth; h = window.innerHeight; since = now;
        }
        if (now - since >= stableMs || now - t0 >= maxMs) resolve();
        else setTimeout(check, 50);
      };
      check();
    });
  }

  ngOnDestroy(): void {
    document.removeEventListener('fullscreenchange', this.onFsChange);
    clearTimeout(this.fsTimer);
    window.removeEventListener('resize', this.onWinResize);
    this.regenService.stop();
    this.ambientChatService.stop();
    this.gainsSub?.unsubscribe();
    this.autoClaimSub?.unsubscribe();
    this.deathSub?.unsubscribe();
    this.sceneStartingSub?.unsubscribe();
    this.sceneReadySub?.unsubscribe();
    this.lvlSub?.unsubscribe();
    if (this.uiTick) { clearInterval(this.uiTick); this.uiTick = null; }
    this.phaserGame?.destroy(true);
    this.phaserGame = undefined;
    this.sceneManager.setGame(null);
  }

  loadGame() {
    // Canvas a resolución nativa (devicePixelRatio) reducido con zoom CSS:
    // sin esto los sprites se ven borrosos en pantallas de alta densidad.
    // roundPixels evita el temblor/deformación por posiciones fraccionarias.
    const dpr = NATIVE_DPR;
    this.config = {
      title: "Sample",
      render: { antialias: false, roundPixels: true },
      physics: { default: 'arcade' },
      // Sin cap por setTimeout: usar requestAnimationFrame (sincronizado con el vsync
      // de la pantalla). El cap con forceSetTimeOut daba 60fps en el número pero no
      // alineados al vsync → judder constante (cable y batería). Con rAF y frames de
      // ~10ms el juego se asienta solo en ~60fps consistentes (1 frame cada 2 vsyncs
      // en pantallas de 120Hz), que es suave.
      type: Phaser.AUTO,
      input: { activePointers: 3 },
      scene: [GameScene, MobileHUDScene, WorldRunScene],
      scale: {
        width: window.innerWidth * dpr,
        height: window.innerHeight * dpr,
        zoom: 1 / dpr,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      parent: "game",
      // Negro: es lo que asoma un instante al cambiar de escena (entre el fade-out de
      // una y el primer frame de la siguiente). Antes era azul (#48C4F8) y daba un
      // destello feo; negro empalma con los fundidos a negro de las transiciones.
      backgroundColor: "#000000",
    };
  }

  registerServices() {
    // El tamaño del canvas se (re)calcula AQUÍ, no en el constructor. loadGame()
    // corre muy pronto en el arranque en frío, antes de que se asienten landscape +
    // modo inmersivo, y puede capturar un innerWidth/Height equivocado (más grande
    // o en vertical). Con scale mode NONE y sin resize, ese tamaño se clava toda la
    // sesión → más píxeles que rellenar → lag SOLO al reabrir. registerServices
    // corre después de cargar datos y de waitViewportSettled, con las dimensiones ya asentadas.
    const dpr = NATIVE_DPR;
    const scale = this.config!.scale as Phaser.Types.Core.ScaleConfig;
    scale.width  = window.innerWidth  * dpr;
    scale.height = window.innerHeight * dpr;

    // Phaser corre FUERA de la zona de Angular. Si no, zone.js parchea el
    // requestAnimationFrame del juego y dispara change detection en CADA frame
    // (~60-120/seg); ese coste crece con cada componente/binding que se añada.
    // Fuera de zona, el bucle del juego no toca a Angular.
    this.ngZone.runOutsideAngular(() => {
      this.phaserGame = new Phaser.Game(this.config);
      // Contrapartida: la UI bindeada a estado del juego (monedas, HP/MP,
      // inventario…) ya no se refresca "gratis" cada frame. La refrescamos con un
      // tick de CD throttleado a ~30 Hz: imperceptible en el HUD y ~4× más barato
      // que ir por frame. Las interacciones del usuario (botones HTML) siguen
      // disparando CD al instante por su cuenta. El setInterval se crea aquí dentro
      // para que zone.js no lo parchee (si no, dispararía CD él mismo cada tick).
      // Tick de change detection a 10Hz (antes 30Hz): cada CD de la UI del juego
      // cuesta 2-5ms (HUD/inventario grandes), así que a 30Hz eran ~90ms/seg de CPU
      // (×2 throttleado sin cable). A 10Hz la UI sigue refrescándose de sobra para
      // contadores/barras y se libera mucho hilo principal para el render.
      this.uiTick = setInterval(() => this.ngZone.run(() => {}), 100);
    });
    this.phaserGame.registry.set(REGISTRY_KEYS.PLAYER_BRIDGE, this.playerBridgeService);
    this.phaserGame.registry.set(REGISTRY_KEYS.MAP,           this.mapService);
    this.phaserGame.registry.set(REGISTRY_KEYS.INVENTORY,     this.inventoryService);
    this.phaserGame.registry.set(REGISTRY_KEYS.WORLD,         this.worldService);
    this.phaserGame.registry.set(REGISTRY_KEYS.PLAYER_STATE,  this.playerStateService);
    this.phaserGame.registry.set(REGISTRY_KEYS.KILL,          this.killService);
    this.phaserGame.registry.set(REGISTRY_KEYS.MAP_STATS,     this.mapStatsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.EQUIPMENT,    this.equipmentService);
    this.phaserGame.registry.set(REGISTRY_KEYS.SUMMON,       this.summonService);
    this.phaserGame.registry.set(REGISTRY_KEYS.CHAR_STATS,       this.characterStatsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.ASGARD,           this.asgardService);
    this.phaserGame.registry.set(REGISTRY_KEYS.SKILL_ACTIVATION, this.skillActivationService);
    this.phaserGame.registry.set(REGISTRY_KEYS.BUFF,             this.buffService);
    this.phaserGame.registry.set(REGISTRY_KEYS.ALLY,             this.allyService);
    this.phaserGame.registry.set(REGISTRY_KEYS.AUTO_ATTACK,      this.autoAttackService);
    this.phaserGame.registry.set(REGISTRY_KEYS.GAME_SETTINGS,   this.gameSettingsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.HUD_SKILL_SLOTS, this.hudSkillSlotsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.SKILL_EQUIP,     this.skillEquipService);
    this.phaserGame.registry.set(REGISTRY_KEYS.TALENT,          this.talentService);
    this.phaserGame.registry.set(REGISTRY_KEYS.INTERACTION,     this.interactionService);
    this.phaserGame.registry.set(REGISTRY_KEYS.CITY_BUILD,      this.cityBuildService);
    this.phaserGame.registry.set(REGISTRY_KEYS.GATHERING,       this.gatheringEquipmentService);
    this.phaserGame.registry.set(REGISTRY_KEYS.GATHERING_SKILLS, this.gatheringSkillsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.CHOP_ENERGY,      this.chopEnergyService);
    this.phaserGame.registry.set(REGISTRY_KEYS.FARM,             this.farmService);
    this.phaserGame.registry.set(REGISTRY_KEYS.CAVE_WORKS,       this.caveWorksService);
    this.phaserGame.registry.set(REGISTRY_KEYS.UNLOCK,           this.unlockService);
    this.phaserGame.registry.set(REGISTRY_KEYS.ACTIVITY,         this.activityService);
    this.phaserGame.registry.set(REGISTRY_KEYS.DIALOGUE,         this.dialogueService);
    this.phaserGame.registry.set(REGISTRY_KEYS.AMBIENT_CHAT,     this.ambientChatService);
    this.phaserGame.registry.set(REGISTRY_KEYS.FORGE,            this.forgeService);
    this.phaserGame.registry.set(REGISTRY_KEYS.MAP_UPGRADES,     this.mapUpgradesService);
    this.phaserGame.registry.set(REGISTRY_KEYS.MAP_DOMINION,     this.mapDominionService);
    this.phaserGame.registry.set(REGISTRY_KEYS.ADMIN,            this.adminService);
    this.phaserGame.registry.set(REGISTRY_KEYS.GLOBAL_TALENTS,   this.globalTalentsService);
    this.phaserGame.registry.set(REGISTRY_KEYS.AUDIO,            this.audioService);
    this.phaserGame.registry.set(REGISTRY_KEYS.QUESTS,           this.questService);
    this.phaserGame.registry.set(REGISTRY_KEYS.RUN_PROGRESS,     this.runProgressService);
    this.phaserGame.registry.set(REGISTRY_KEYS.PORTAL_UNLOCK,    this.portalUnlockService);
    this.phaserGame.registry.set(REGISTRY_KEYS.TRANSLATE,        this.translateService);
    this.phaserGame.registry.set(REGISTRY_KEYS.GAME_LOG,         this.gameLogService);
    this.sceneManager.setGame(this.phaserGame);

    // Audio: precarga los efectos y desbloquea el contexto tras el primer gesto
    // del usuario (política de autoplay en móvil/navegador).
    this.audioService.preload();
    const unlock = () => this.audioService.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true });
  }

  onRevive(): void {
    const state = this.playerStateService.snapshot();
    this.playerStateService.resetExpCurrentLevel();
    this.playerStateService.setHp(state.hpMax, state.hpMax);
    this.playerBridgeService.resetPlayerStatus(state.hpMax, state.hpMax);
    this.worldService.setCurrentMap('hogar');
    this.playerBridgeService.isDead = false;
    this.playerBridgeService.restartGameScene();
    this.playerDead = false;
  }

  collectGains(gains: OfflineGains) {
    if (gains.kind === 'exploring') {
      // AFK explorando: SOLO cobra estrellas (1/10 de la producción activa). Ya no se
      // avanzan metros: los mapas se compran con estrellas en el panel de hitos.
      if (gains.exploreStars) this.runProgressService.collectStars(gains.exploreStars);
    } else if (gains.kind === 'gathering') {
      // Recolección AFK: XP de la skill (minería/tala) por los nodos acumulados.
      if (gains.gatherSkill) {
        this.gatheringSkillsService.addBulk(gains.gatherSkill, gains.gatherXp ?? 0, gains.gatherNodes ?? 0);
      }
    } else {
      this.playerStateService.collectCoins(gains.coins);
      this.playerStateService.addExp(gains.exp);
    }

    // Botín real acumulado (combate o recolección): se mete al inventario (lo apilable
    // como una pila; lo que no quepa se descarta, como un drop que no se recoge).
    for (const drop of gains.itemDrops ?? []) {
      const e = drop.entry;
      if (e.mergeable) {
        this.inventoryService.addDroppedItem(this.buildOfflineItem(e, drop.qty));
      } else {
        for (let i = 0; i < drop.qty; i++) {
          this.inventoryService.addDroppedItem(this.buildOfflineItem(e, 1));
        }
      }
    }

    // Animación: el botín sale disparado del personaje y vuelve a él (solo visual, ya
    // está en la mochila). Hasta 3 sprites por objeto y 18 en total, más 3–8 monedas si hubo oro.
    const burst: { texture?: string; frame?: number; icon?: string; scale?: number; anim?: string }[] = [];
    for (const drop of gains.itemDrops ?? []) {
      const e = drop.entry;
      for (let i = Math.min(3, drop.qty); i > 0 && burst.length < 18; i--) {
        burst.push({ texture: e.texture, frame: e.frame, icon: e.icon, scale: e.scale });
      }
    }
    if (gains.kind !== 'exploring' && gains.kind !== 'gathering' && gains.coins > 0) {
      const coins = Math.min(8, 3 + Math.floor(Math.log10(gains.coins + 1)));
      const cd = COIN_DROP[coinMetalFor(gains.coins)];   // oro, plata o cobre según el montón
      for (let i = 0; i < coins; i++) burst.push({ texture: cd.texture, icon: cd.icon, scale: 3, anim: cd.animKey });
    }
    if (burst.length) this.playerBridgeService.afkLootBurst$.next(burst);

    this.pendingGains = null;
    this.saveService.pendingGains$.next(null);
  }

  /** Construye un InventoryItem a partir de una entrada de loot (botín AFK). Apilables
   *  llevan `sum`; el resto un item por unidad. Mismos campos que un drop recogido. */
  private buildOfflineItem(e: AfkItemGain['entry'], qty: number): InventoryItem {
    return {
      id: `afk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: e.name,
      category: e.category,
      icon: e.icon,
      iconSheet: e.iconSheet,
      iconFrame: e.iconFrame,
      iconFrameSize: e.iconFrameSize,
      iconFrameCols: e.iconFrameCols,
      iconContentSize: e.iconContentSize,
      mergeable: e.mergeable,
      sum: e.mergeable ? qty : undefined,
      order: e.order,
      description: e.description,
      stats: e.stats,
      inventorySlots: e.inventorySlots,
      petId: e.petId,
      weaponKind: e.weaponKind,
    };
  }

  test() {
    this.profile.setStatus(10);
  }
}
