import { AdminService } from '../../services/admin.service';
import { Component, EventEmitter, NgZone, Output, inject, OnDestroy, OnInit } from '@angular/core';
import { BehaviorSubject, combineLatest, Subscription, map, startWith } from 'rxjs';
import { AsgardService } from 'src/app/services/asgard';
import { SaveService } from 'src/app/services/save.service';
import { charLocation } from 'src/app/services/char-snapshot';
import { NotificationBadgeService } from 'src/app/services/notification-badge.service';
import { EquipmentSnapshot } from 'src/app/services/equipment.service';
import { ActiveBuff, BuffService } from 'src/app/services/buff.service';
import { Ally, AllyService, ALLY_BUFF, ALLY_BUFF_PREFIX } from 'src/app/services/ally.service';
import { TranslateService } from '@ngx-translate/core';
import { TalentService } from 'src/app/services/talent.service';
import { SKILL_REGISTRY } from 'src/app/services/skill-config';
import { skillDescription } from 'src/app/services/skill-text';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { expNeeded, MAX_LEVEL, PlayerStateService } from 'src/app/services/player-state.service';
import { WorldService } from 'src/app/services/world.service';
import { MapStatsService } from 'src/app/services/map-stats.service';
import { AfkBonusService, AFK_PASSIVE_REGISTRY, AfkPassiveDef } from 'src/app/services/afk-bonus.service';
import { OfflineGainsService, AfkDropRate } from 'src/app/services/offline-gains.service';
import { MapSessionService, MapSessionStats } from 'src/app/services/map-session.service';
import { ITEM_CATALOG } from 'src/app/physics/griddrops';
import { sheetPos, sheetBgSize } from 'src/app/utils/item-icon.util';
import { MAP_ELITE_THRESHOLD, MAP_OBLIVION_THRESHOLD, MAP_REGISTRY, enemyRespawnBaseMs, planetNameForMap, enemyConfigForMap } from 'src/app/scenes/gamescene/map-config';
import { enemySpriteStyle, enemySpriteClass } from 'src/app/utils/enemy-sprite.utils';
import { UnlockService } from 'src/app/services/unlock.service';
import { ActivityService, ActivityKind } from 'src/app/services/activity.service';
import { MapUpgradesService } from 'src/app/services/map-upgrades.service';
import { MapDominionService, DominionState, DominionStep, DOMINION_DROP_BONUS } from 'src/app/services/map-dominion.service';
import { CharacterStatsService, combatPowerScore } from 'src/app/services/character-stats.service';
import { ENEMY_REGISTRY } from 'src/app/enemy/enemy-config';
import { QuestService } from 'src/app/services/quest.service';
import { QuestTrackerUiService } from 'src/app/services/quest-tracker-ui.service';

export interface MapPanelData {
  mapId: string;
  enemyType: string | null;
  eliteThreshold: number;
  oblivionThreshold: number | null;
  baseKillsCurrent: number;
  eliteKillsCurrent: number;
  eliteProgress: number;
  oblivionProgress: number;
  /** Escalera de enemigos: el mapa tiene élite/oblivion (existe) y si ya está desbloqueado. */
  eliteExists: boolean;
  oblivionExists: boolean;
  eliteUnlocked: boolean;
  oblivionUnlocked: boolean;
  maxEnemies: number;      // máximo de enemigos simultáneos del mapa (suma de spawns)
  respawnMs: number;        // tiempo de reaparición tras morir uno
  playerPower: number;      // poder de combate del personaje
  mapPower: number;         // poder de combate del enemigo base del mapa (recomendado)
  /** Estimación AFK (lo que rinde el mapa sin jugar): muertes, oro y XP por hora. */
  killsPerHour: number;
  coinsPerHour: number;
  expPerHour: number;
  drops: AfkDropRate[];
  afkPassives: (AfkPassiveDef & { unlocked: boolean })[];
  /** Dominio del mapa (pestaña Dominio); null en mapas sin enemigo propio (hogar). */
  dominion: DominionState | null;
}

type MapInfoTab = 'session' | 'quests' | 'enemies' | 'dominion';

@Component({
  selector: 'app-top-bar',
  templateUrl: './top-bar.component.html',
  styleUrls: ['./top-bar.component.scss'],
  standalone: false,
})
export class TopBarComponent implements OnInit, OnDestroy {
  private playerState  = inject(PlayerStateService);
  private playerBridge = inject(PlayerBridgeService);
  private buffService  = inject(BuffService);
  private allyService  = inject(AllyService);
  private translate    = inject(TranslateService);
  private talents      = inject(TalentService);
  asgardService        = inject(AsgardService);
  private worldService = inject(WorldService);
  private mapStats     = inject(MapStatsService);
  private afkBonus     = inject(AfkBonusService);
  private offlineGains = inject(OfflineGainsService);
  private mapSession   = inject(MapSessionService);
  /** Lo que llevas hecho EN VIVO en este mapa (muertes/oro/XP por hora reales). */
  readonly session$ = this.mapSession.stats$;
  private save         = inject(SaveService);
  private unlocks      = inject(UnlockService);
  private activity     = inject(ActivityService);
  private charStats    = inject(CharacterStatsService);
  private mapUpgrades  = inject(MapUpgradesService);
  private mapDominion  = inject(MapDominionService);
  private badges       = inject(NotificationBadgeService);

  /** Indicador de novedad en la pastilla del nombre (abre la ventana de equipo):
   *  encendido cuando hay algo nuevo dentro (misión reclamable, punto de stats…). */
  questBadge = false;

  private quests = inject(QuestService);
  questsActive$ = this.quests.active$;
  private admin  = inject(AdminService);

  valueHP$: any = null;
  valueMP$: any = null;
  valueXP$: any = null;
  initStatusBar = false;
  lvl$ = this.playerState.lvl$;

  mapName$ = this.worldService.currentMap$.pipe(map(m => m.name));

  /** Pulsar el nombre del personaje abre la ventana de equipo (lo abre el layout). */
  @Output() openEquipment = new EventEmitter<void>();

  get mapPanelOpen(): boolean { return this._mapPanelOpen; }
  set mapPanelOpen(v: boolean) { this._mapPanelOpen = v; this.syncQuestPanel(); }
  private _mapPanelOpen = false;

  private _unlockTrigger$ = new BehaviorSubject<void>(undefined);

  mapPanelData$ = combineLatest([
    this.worldService.currentMap$,
    this.mapStats.sessionKills$,
    this._unlockTrigger$,
    // damage$ se reemite al cambiar equipo/talentos/stats → refresca las tasas AFK.
    this.charStats.damage$,
    // mejoras de mapa → recalcula el respawn efectivo (la "Reaparición" lo reduce).
    this.mapUpgrades.changes$,
    // dominio (kills de cuenta o mejoras) → refresca la pestaña Dominio.
    this.mapDominion.changes$,
  ]).pipe(
    map(([mapConfig, sessionKills]) => {
      const mapId = mapConfig.id;
      const eliteThreshold    = MAP_ELITE_THRESHOLD[mapId]    ?? 999;
      const oblivionThreshold = MAP_OBLIVION_THRESHOLD[mapId] ?? null;

      const baseKills = Object.entries(sessionKills)
        .filter(([t]) => !t.endsWith('_elite') && !t.endsWith('_oblivion'))
        .reduce((s, [, n]) => s + n, 0);

      const eliteKills = Object.entries(sessionKills)
        .filter(([t]) => t.endsWith('_elite'))
        .reduce((s, [, n]) => s + n, 0);

      // Élite/Oblivion ocultos hasta desbloquearlos en las mejoras del mapa.
      const eliteUnlocked    = this.mapUpgrades.eliteUnlocked(mapId);
      const oblivionUnlocked = this.mapUpgrades.oblivionUnlocked(mapId);
      const eliteThresholdEff    = (eliteUnlocked && eliteThreshold < 999) ? eliteThreshold : null;
      const oblivionThresholdEff = (oblivionUnlocked && oblivionThreshold) ? oblivionThreshold : null;
      const baseKillsCurrent   = eliteThresholdEff    ? baseKills % eliteThresholdEff : 0;
      const eliteKillsCurrent  = oblivionThresholdEff ? eliteKills % oblivionThresholdEff : eliteKills;
      const eliteProgress      = eliteThresholdEff    ? baseKillsCurrent / eliteThresholdEff : 0;
      const oblivionProgress   = oblivionThresholdEff ? eliteKillsCurrent / oblivionThresholdEff : 0;

      const spawns    = MAP_REGISTRY[mapId]?.spawns ?? [];
      const enemyType = spawns[0]?.enemyType ?? null;
      // Máx. enemigos simultáneos = maxCount + bono de la mejora de mapa "Enemigos máx."
      // (mismo cálculo que gamescene.effectiveMaxCount, por grupo de spawn).
      const enemyBonus = this.mapUpgrades.extraMaxEnemies(mapId);
      const maxEnemies = spawns.reduce((s, sp) => s + (sp.maxCount ?? 0) + enemyBonus, 0);

      // Poder de combate: jugador vs enemigo base del mapa (misma fórmula). El del
      // enemigo usa su daño-por-segundo (daño / cooldown) y su vida como "vida efectiva".
      const playerPower = this.charStats.combatPower;
      const enemyCfg    = enemyType ? enemyConfigForMap(ENEMY_REGISTRY[enemyType], mapId) : null;
      const mapPower     = enemyCfg
        ? combatPowerScore(enemyCfg.damage / (enemyCfg.attackCooldown / 1000), enemyCfg.hp)
        : 0;

      const rates = this.offlineGains.afkRates(mapId);


      return {
        mapId,
        enemyType,
        eliteThreshold:    eliteThresholdEff ?? 0,
        oblivionThreshold: oblivionThresholdEff,
        baseKillsCurrent,
        eliteKillsCurrent,
        eliteProgress,
        oblivionProgress,
        eliteExists:      eliteThreshold < 999,
        oblivionExists:   !!oblivionThreshold,
        eliteUnlocked:    !!eliteThresholdEff,
        oblivionUnlocked: !!oblivionThresholdEff,
        maxEnemies,
        playerPower,
        mapPower,
        // Respawn efectivo = base − reducción de la mejora de mapa "Reaparición" (suelo 500ms).
        respawnMs: Math.max(500, enemyRespawnBaseMs(mapId) - this.mapUpgrades.respawnReductionMs(mapId)),
        killsPerHour: rates?.killsPerHour ?? 0,
        coinsPerHour: rates?.coinsPerHour ?? 0,
        expPerHour:   rates?.expPerHour ?? 0,
        drops:        rates?.drops ?? [],
        afkPassives: AFK_PASSIVE_REGISTRY.map(p => ({
          ...p,
          unlocked: this.afkBonus.isUnlocked(p.id),
        })),
        dominion: this.mapDominion.hasDominion(mapId) ? this.mapDominion.state(mapId) : null,
      } as MapPanelData;
    })
  );

  /** Pestaña activa del panel de info del mapa (lateral): sesión | misiones | enemigos | dominio.
   *  Abre en Misiones: ahí se ven las misiones activas en madera (diseño A «colgante»). */
  get mapInfoTab(): MapInfoTab { return this._mapInfoTab; }
  set mapInfoTab(t: MapInfoTab) { this._mapInfoTab = t; this.syncQuestPanel(); }
  private _mapInfoTab: MapInfoTab = 'quests';

  private questUi = inject(QuestTrackerUiService);
  private zone = inject(NgZone);

  /** Candado del panel de mapa (bajo las pestañas). Cerrado (por defecto) = el panel se
   *  queda abierto como siempre. Abierto = tocar el mapa (el canvas del juego) lo cierra. */
  mapPanelLocked = this.readPanelLock();

  toggleMapPanelLock(): void {
    this.mapPanelLocked = !this.mapPanelLocked;
    try { localStorage.setItem('map_panel_locked', this.mapPanelLocked ? '1' : '0'); } catch { /* sin storage */ }
  }

  private readPanelLock(): boolean {
    try { return localStorage.getItem('map_panel_locked') !== '0'; } catch { return true; }
  }

  /** Toque en el mapa con el candado abierto → cierra el panel. Escucha fuera de la zona
   *  (cada toque del juego) y solo vuelve a entrar cuando de verdad hay que cerrar. */
  private onMapPointerDown = (e: PointerEvent) => {
    if (this.mapPanelLocked || !this._mapPanelOpen) return;
    if (!(e.target instanceof HTMLCanvasElement)) return;
    this.zone.run(() => { this.mapPanelOpen = false; });
  };

  /** El rastreador de misiones se pinta ENCIMA del panel (misma posición, en madera)
   *  cuando el panel está abierto en la pestaña Misiones; la pestaña solo deja el hueco. */
  private syncQuestPanel(): void {
    this.questUi.setInPanel(this._mapPanelOpen && this._mapInfoTab === 'quests'
      && this.mapPanelAvailable && !this.isExploring);
  }


  /** Bonus de botín (%) del mapa dominado, para la línea de recompensa de la pestaña Dominio. */
  readonly dominionDropBonus = DOMINION_DROP_BONUS;

  /** Récord de distancia, enemigos abatidos y muertes de la expedición (Modo Mundo):
   *  se muestran en el panel desplegable de la barra de vida al explorar. `kills$` es
   *  el contador de la expedición actual (se reinicia por run), sube en vivo al matar
   *  bichos en exploración (addWorldKills). */
  recordDistance$ = this.playerState.worldBestDistanceM$;
  kills$ = this.playerState.currentKills$;
  deaths$ = this.playerState.currentDeaths$;

  /** ¿El personaje está en el Modo Mundo ahora mismo? (la CD del tick lo reevalúa). */
  get isExploring(): boolean { return this.activity.current === 'exploring'; }

  /** La info de mapa NO está disponible en Asgard (ciudad); sí en el resto de mapas y
   *  al explorar (récords del Modo Mundo), aunque la exploración se lance desde Asgard.
   *  En modo admin también en Asgard (para revisar el tirador). */
  get mapPanelAvailable(): boolean {
    return this.admin.isAdmin || this.isExploring || this.worldService.currentMap$.value?.id !== 'hogar';
  }

  toggleMapPanel() { this.mapPanelOpen = !this.mapPanelOpen; }

  // ── Selector de personaje (botón arriba-dcha de la pastilla) ────────────────

  charListOpen = false;
  // Botón del roster: solo visible con 2+ personajes desbloqueados.
  hasMultipleChars = false;
  // equipment null = personaje activo (sprite reactivo al equipo actual). exploring =
  // está en el Modo Mundo (mostramos el planeta, no el mapa de combate, que está stale).
  // lvl / hpPct / activityIcon / activityLabel: ficha «retrato a sangre» (nivel en
  // chapa, barra de vida e icono de lo que hace: espada, pico, hacha, mapa o Zzz).
  rosterItems: {
    char: any; equipment: EquipmentSnapshot | null; mapName: string; exploring: boolean; planet: string;
    lvl: number; hpPct: number; activityIcon: string | null; activityLabel: string;
  }[] = [];

  /** Recuenta personajes desbloqueados para mostrar/ocultar el selector. */
  private async refreshCharCount(): Promise<void> {
    const chars = (await this.asgardService.getCharacters()) ?? [];
    const unlocked = chars.filter((c: any) => c?.id && this.unlocks.isCharacterUnlocked(c.name)).length;
    this.hasMultipleChars = unlocked >= 2;
  }

  async toggleCharList(): Promise<void> {
    this.charListOpen = !this.charListOpen;
    if (!this.charListOpen) return;

    const chars = (await this.asgardService.getCharacters()) ?? [];
    const items: typeof this.rosterItems = [];
    for (const c of chars) {
      if (!c?.id) continue;
      // Solo personajes desbloqueados: el resto no aparece (sin candado)
      if (!this.unlocks.isCharacterUnlocked(c.name)) continue;
      if (this.isCurrent(c)) {
        // Personaje activo: estado EN VIVO. En el Modo Mundo el mapa actual sigue
        // siendo el de combate (stale), así que la actividad la leemos del servicio.
        const mapId = this.worldService.getCurrentMap()?.id;
        const ps = this.playerState.snapshot();
        items.push({
          char: c, equipment: null, ...this.locationOf(mapId, this.activity.current),
          ...this.cardStats(ps?.lvl ?? c.lvl, ps?.hp, ps?.hpMax, this.activity.current),
        });
      } else {
        const snap = await this.save.getCharSnapshot(c.id);
        const ps = snap?.playerState;
        const loc = charLocation(snap);   // nunca jugado = Asgard, descansando
        items.push({
          char: c, equipment: snap?.equipment ?? {}, ...this.locationOf(loc.mapId, loc.activity),
          ...this.cardStats(ps?.lvl ?? c.lvl, ps?.hp ?? c.current_hp, ps?.hpMax ?? c.max_hp, loc.activity),
        });
      }
    }
    this.rosterItems = items;
  }

  private mapNameOf(mapId: string | undefined): string {
    if (!mapId) return '—';
    return MAP_REGISTRY[mapId]?.name ?? mapId;
  }

  /** Ubicación para la ficha del roster. Explorando (Modo Mundo) muestra el planeta y
   *  marca `exploring` (el template antepone "Explorando"); si no, el nombre del mapa. */
  private locationOf(mapId: string | undefined, activity: ActivityKind | undefined): { mapName: string; exploring: boolean; planet: string } {
    return {
      mapName:   this.mapNameOf(mapId),
      exploring: activity === 'exploring',
      planet:    planetNameForMap(mapId ?? 'hogar'),
    };
  }

  /** Nivel, % de vida e icono de actividad para la ficha del roster. */
  private cardStats(lvl: number | undefined, hp: number | undefined, hpMax: number | undefined, activity: ActivityKind | undefined) {
    const def = this.activity.def(activity);
    const pct = hpMax > 0 ? Math.max(0, Math.min(100, ((hp ?? hpMax) / hpMax) * 100)) : 100;
    return { lvl: lvl || 1, hpPct: pct, activityIcon: def.iconImg ?? null, activityLabel: def.labelKey };
  }

  isCurrent(c: any): boolean {
    return String(c?.id) === String(this.asgardService.selectedPlayer?.id);
  }

  async pickCharacter(c: any): Promise<void> {
    this.charListOpen = false;
    if (this.isCurrent(c)) return;
    await this.asgardService.setSelectedPlayer(c);
  }

  spriteStyle(enemyType: string) { return enemySpriteStyle(enemyType, 32); }
  spriteClass(enemyType: string) { return enemySpriteClass(enemyType); }

  // Iconos de drops: recorte de un spritesheet (materiales) o PNG suelto (poción, etc.).
  dropSheetPos(d: AfkDropRate) { return sheetPos(d.entry.iconFrame, d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }
  dropSheetBg(d: AfkDropRate)  { return sheetBgSize(d.entry.iconFrameCols, d.entry.iconFrameSize, d.entry.iconContentSize); }
  // ── Pestaña Sesión (diseño D + gráfica de A, canvas «Info del mapa — en vivo (v3)») ──

  /** Horas de la proyección «si sigues así». */
  readonly projOptions = [1, 8, 24];
  projHours = 1;

  /** Lo que ganarías en `projHours` al ritmo actual, y a qué nivel llegarías. */
  projection(s: MapSessionStats): { coins: number; exp: number; lvlFrom: number; lvlTo: number } {
    const coins = Math.round(s.coinsPerHour * this.projHours);
    const exp = Math.round(s.expPerHour * this.projHours);
    return { coins, exp, lvlFrom: this.playerState.snapshot().lvl, lvlTo: this.playerState.levelAfterExp(exp) };
  }

  /** Barras de la gráfica (bajas por tramo de 10 s, últimos 5 min): alto en % sobre el mejor
   *  tramo, que va en verde; el actual, en dorado. Siempre 30 barras (las que faltan, vacías). */
  sessionBars(s: MapSessionStats): { h: number; kind: 'best' | 'now' | 'high' | '' }[] {
    const N = MapSessionService.WINDOW_BUCKETS;
    const series = [...Array(Math.max(0, N - s.series.length)).fill(0), ...s.series].slice(-N);
    const max = Math.max(1, ...series);
    const best = series.lastIndexOf(max);
    return series.map((v, i) => ({
      h: v > 0 ? Math.max(8, Math.round(v / max * 100)) : 0,
      kind: v > 0 && i === best ? 'best' : i === N - 1 ? 'now' : v >= max * 0.7 ? 'high' : '',
    }));
  }

  /** Objetos recogidos en la sesión con su icono (los 4 primeros). */
  sessionLoot(s: MapSessionStats): (AfkDropRate & { qty: number })[] {
    const out: (AfkDropRate & { qty: number })[] = [];
    for (const it of s.items) {
      const entry = ITEM_CATALOG.find(e => e.name === it.name);
      if (entry) out.push({ entry, perHour: it.perHour, qty: it.qty });
      if (out.length === 4) break;
    }
    return out;
  }

  resetSession(): void { this.mapSession.reset(); }

  // ── Pestaña Dominio (mismo lenguaje que Sesión) ──────────────────────────────

  /** Objetivos cumplidos. */
  domDone(dom: DominionState): number { return dom.steps.filter(s => s.done).length; }

  /** Avance (0-100) de un objetivo. */
  domStepPct(s: DominionStep): number {
    return s.done ? 100 : Math.max(0, Math.min(100, s.target > 0 ? s.current / s.target * 100 : 0));
  }

  /** Cuánto falta para cumplir el objetivo de matar enemigos normales al ritmo de bajas
   *  de la sesión («≈ 4 min»). Vacío en el resto de objetivos o sin ritmo. */
  domEta(s: DominionStep, sess: MapSessionStats): string {
    if (s.done || s.labelKey !== 'MAP.DOM_KILL_BASE' || sess.killsPerHour <= 0) return '';
    const mins = (s.target - s.current) / sess.killsPerHour * 60;
    if (mins < 1) return '≈ <1 min';
    return mins < 90 ? `≈ ${Math.round(mins)} min` : `≈ ${Math.round(mins / 60)} h`;
  }

  /** Tiempo en el mapa como m:ss u h:mm:ss. */
  clock(ms: number): string {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  /** Cantidad/hora redondeada para mostrar (1 decimal si <10). */
  dropPerHour(d: AfkDropRate): string {
    return d.perHour >= 10 ? Math.round(d.perHour).toString() : d.perHour.toFixed(1);
  }

  activeBuffs: ActiveBuff[] = [];
  buffRatios: Record<string, number> = {};
  /** Segundos que le quedan a cada buffo (contador de la casilla). */
  buffSecs: Record<string, number> = {};
  /** Buffo pulsado: su ficha (nombre + qué hace) se ve bajo la fila mientras se mantiene
   *  pulsado. 'potion' = recarga de poción. */
  openBuffId: string | null = null;
  private buffSub: Subscription;
  private allySub: Subscription;
  /** Personajes de la cuenta en este mapa (segunda fila, bajo los buffos). */
  allies: Ally[] = [];
  private unlockSub: Subscription;
  private closeMenusSub?: Subscription;
  private badgeSub?: Subscription;
  private tickInterval: any;

  // Avatar de la barra de vida: icono de lo que estoy haciendo ahora mismo
  // (espada/pico/botas/hacha). null = idle (p.ej. en Asgard) → el template pinta "Zzz".
  activityIcon: string | null = null;

  get activityLabelKey(): string {
    return this.activity.def(this.activity.current).labelKey;
  }

  /** Actualiza el icono del avatar según la actividad actual del personaje. */
  private refreshActivityIcon(): void {
    this.activityIcon = this.activity.def(this.activity.current).iconImg ?? null;
  }

  // Cooldown de la poción auto-equipada, mostrado junto a los buffos
  potionCdActive = false;
  potionCdRatio = 1;
  potionCdSeconds = 0;
  potionCdIcon: string | null = null;

  ngOnInit() {
    this.zone.runOutsideAngular(() => document.addEventListener('pointerdown', this.onMapPointerDown, true));
    this.valueHP$ = this.playerBridge.player.status$.pipe(
      startWith(this.playerBridge.getPlayer().getStatus()),
      map(status => ({
        ratio:   Math.max(0, Math.min(1, status.HP / status.HPMax)),
        current: Math.max(0, Math.floor(status.HP)),
        max:     status.HPMax,
      }))
    );
    this.valueMP$ = this.playerState.state$.pipe(
      map(s => ({
        ratio:   Math.max(0, Math.min(1, s.mp / (s.mpMax || 1))),
        current: Math.floor(s.mp),
        max:     s.mpMax,
      }))
    );
    this.valueXP$ = this.playerState.state$.pipe(
      map(s => {
        const needed = expNeeded(s.lvl);
        return {
          ratio:   s.lvl >= MAX_LEVEL ? 1 : s.exp / needed,
          current: s.exp,
          max:     needed,
        };
      })
    );

    this.initStatusBar = true;
    this.refreshActivityIcon();

    // Conteo inicial + recálculo cuando se desbloquea/bloquea algún personaje.
    this.refreshCharCount();
    this.unlockSub = this.unlocks.changes$.subscribe(() => this.refreshCharCount());

    // Novedad en la pastilla del nombre: cualquier badge de la ventana de equipo
    // ('equip.*', p.ej. misión reclamable) enciende el punto. Se apaga al verlo dentro.
    this.badgeSub = this.badges.changes$.subscribe(() => this.questBadge = this.badges.has('equip'));

    // Solo los buffos con icono: los «extra» de una habilidad (Super Saiyan sube varios
    // stats) comparten el icono y el tiempo del principal.
    this.buffSub = this.buffService.buffs$.subscribe(buffs => {
      this.activeBuffs = buffs.filter(b => !!b.icon);
    });
    this.allySub = this.allyService.allies$.subscribe(list => this.allies = list);
    // Modo Mundo: tocar la pantalla cierra el panel de info de mapa y el roster.
    this.closeMenusSub = this.playerBridge.closeMenusRequest$.subscribe(() => {
      this.mapPanelOpen = false;
      this.charListOpen = false;
    });
    this.tickInterval = setInterval(() => {
      this.buffService.tick();
      this.activeBuffs = [...this.activeBuffs];
      const ratios: Record<string, number> = {};
      const secs: Record<string, number> = {};
      for (const buff of this.activeBuffs) {
        ratios[buff.id] = this.buffService.ratio(buff);
        secs[buff.id] = Math.ceil(this.buffService.remaining(buff.id) / 1000);
      }
      this.buffRatios = ratios;
      this.buffSecs = secs;

      // Cooldown de poción: visible solo mientras corre y haya poción equipada
      this.potionCdActive  = this.playerBridge.autoPotionOnCooldown && !!this.playerBridge.autoPotionItem;
      this.potionCdRatio   = this.playerBridge.autoPotionReadyRatio;
      this.potionCdSeconds = this.playerBridge.autoPotionCooldownSeconds;
      this.potionCdIcon    = this.playerBridge.autoPotionItem?.icon ?? null;

      // La ficha se cierra sola cuando su buffo se acaba.
      if (this.openBuffId && this.buffIndex(this.openBuffId) < 0) this.openBuffId = null;

      this.refreshActivityIcon();
    }, 100);
  }

  // ── Buffos: ficha mientras se mantiene pulsado ───────────────────────────────

  /** Apoyar el dedo en un buffo muestra su ficha; solo dura mientras siga pulsado. */
  holdBuff(id: string, ev: PointerEvent): void {
    ev.stopPropagation();
    ev.preventDefault();   // sin menú contextual ni selección en la pulsación larga
    this.openBuffId = id;
  }

  releaseBuff(): void {
    this.openBuffId = null;
  }

  /** Posición del buffo en la fila (la poción va la última); -1 si ya no está. */
  buffIndex(id: string): number {
    if (id === 'potion') return this.potionCdActive ? this.activeBuffs.length : -1;
    if (this.isAllyId(id)) return this.allies.findIndex(a => this.allyBuffId(a) === id);
    return this.activeBuffs.findIndex(b => b.id === id);
  }

  /** Separación entre casillas de la fila: 32px + 5px de hueco. */
  readonly BUFF_STEP = 37;

  isAllyId(id: string): boolean { return id.startsWith(ALLY_BUFF_PREFIX); }

  allyBuffId(a: Ally): string { return ALLY_BUFF_PREFIX + a.id; }

  private allyOf(id: string): Ally | undefined {
    return this.allies.find(a => this.allyBuffId(a) === id);
  }

  buffName(id: string): string {
    if (this.isAllyId(id)) return this.allyOf(id)?.name ?? '';
    if (id === 'potion') return this.playerBridge.autoPotionItem?.name ?? this.translate.instant('BUFFS.POTION');
    const node = this.talents.nodes.find(n => n.effect.ability === id);
    return (node?.label ?? id).replace(/\n/g, ' ');
  }

  buffDesc(id: string): string {
    if (this.isAllyId(id)) return this.translate.instant('BUFFS.ALLY_DESC', { name: this.allyOf(id)?.name ?? '', v: ALLY_BUFF.value });
    if (id === 'potion') return this.translate.instant('BUFFS.POTION_CD');
    return skillDescription(SKILL_REGISTRY[id] ?? null, (k, p) => this.translate.instant(k, p));
  }

  /** Barrido de reloj: la parte ya gastada del buffo se oscurece desde arriba. */
  buffWipe(ratio: number): string {
    const d = Math.max(0, Math.min(1, 1 - (ratio ?? 1))) * 360;
    return `conic-gradient(rgba(0, 0, 0, .6) ${d}deg, transparent ${d}deg)`;
  }

  ngOnDestroy(): void {
    document.removeEventListener('pointerdown', this.onMapPointerDown, true);
    this.questUi.setInPanel(false);
    this.buffSub?.unsubscribe();
    this.allySub?.unsubscribe();
    this.unlockSub?.unsubscribe();
    this.closeMenusSub?.unsubscribe();
    this.badgeSub?.unsubscribe();
    clearInterval(this.tickInterval);
  }

}
