import { AdminService } from '../../services/admin.service';
import { Component, EventEmitter, NgZone, Output, inject, OnDestroy, OnInit } from '@angular/core';
import { BehaviorSubject, combineLatest, Subscription, map, startWith } from 'rxjs';
import { AsgardService } from 'src/app/services/asgard';
import { StorageService } from 'src/app/services/storage.service';
import { NotificationBadgeService } from 'src/app/services/notification-badge.service';
import { AchievementService } from 'src/app/services/achievement.service';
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
import { sheetPos, sheetBgSize } from 'src/app/utils/item-icon.util';
import { MAP_ELITE_THRESHOLD, MAP_OBLIVION_THRESHOLD, MAP_REGISTRY, enemyRespawnBaseMs, ORE_RESPAWN_MS, TREE_RESPAWN_MS, planetNameForMap } from 'src/app/scenes/gamescene/map-config';
import { enemySpriteStyle, enemySpriteClass } from 'src/app/utils/enemy-sprite.utils';
import { miningTier, gemTier, treeTier } from 'src/app/scenes/gamescene/harvest-config';
import { UnlockService } from 'src/app/services/unlock.service';
import { ActivityService, ActivityKind } from 'src/app/services/activity.service';
import { MapUpgradesService } from 'src/app/services/map-upgrades.service';
import { MapDominionService, DominionState, DOMINION_DROP_BONUS } from 'src/app/services/map-dominion.service';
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
  coinsPerHour: number;
  expPerHour: number;
  drops: AfkDropRate[];
  afkPassives: (AfkPassiveDef & { unlocked: boolean })[];
  /** Eficiencia de minado / tala actuales (cabeceras de las pestañas Minería / Tala). */
  playerMiningEff: number;
  playerWoodEff: number;
  /** Minerales del mapa (mena + gema desbloqueada), cada uno con sus datos (pestaña
   *  Minería). dropGuaranteed/dropPlusChance = multi-drop por eficiencia; afkPerHour =
   *  unidades/hora AFK (reparto 50/50 si hay gema); respawnLabel = tiempo de reaparición. */
  minerals: { name: string; img: string; max: number; efficiency: number; dropGuaranteed: number; dropPlusChance: number; afkPerHour: number; respawnLabel: string }[];
  /** Madera del mapa (pestaña Tala), con sus datos como los minerales; null en el hogar. */
  wood: { name: string; img: string; max: number; efficiency: number; dropGuaranteed: number; dropPlusChance: number; afkPerHour: number; respawnLabel: string } | null;
  /** Dominio del mapa (pestaña Dominio); null en mapas sin enemigo propio (hogar). */
  dominion: DominionState | null;
}

type MapInfoTab = 'quests' | 'enemies' | 'mining' | 'wood' | 'dominion';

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
  private storage      = inject(StorageService);
  private unlocks      = inject(UnlockService);
  private activity     = inject(ActivityService);
  private charStats    = inject(CharacterStatsService);
  private mapUpgrades  = inject(MapUpgradesService);
  private mapDominion  = inject(MapDominionService);
  private badges       = inject(NotificationBadgeService);
  private achievements = inject(AchievementService);

  /** Indicador de novedad en la pastilla del nombre (abre la ventana de equipo):
   *  encendido cuando hay algo nuevo dentro (misión reclamable, punto de stats…). */
  questBadge = false;

  /** Punto de la pastilla del nombre: novedad transitoria de equipo (`questBadge`) O
   *  una recompensa de logro por recoger (persiste hasta cobrarla, no al abrir). */
  get equipBadge(): boolean {
    return this.questBadge || this.achievements.hasClaimable();
  }

  private quests = inject(QuestService);
  questsActive$ = this.quests.active$;
  private admin  = inject(AdminService);

  /** Guía de la misión de nivel: la pastilla brilla (en vez del "!") mientras falte
   *  asignar el punto de talento O el punto de stats. */
  get talentGuide(): boolean {
    return this.quests.talentGuidePending()
        || (this.quests.levelGuideActive() && this.charStats.freePoints > 0);
  }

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
    // eficiencia de minado/tala del personaje → refresca las cabeceras de Minería/Tala.
    this.charStats.miningEfficiency$,
    this.charStats.woodcuttingEfficiency$,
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
      const enemyCfg    = enemyType ? ENEMY_REGISTRY[enemyType] : null;
      const mapPower     = enemyCfg
        ? combatPowerScore(enemyCfg.damage / (enemyCfg.attackCooldown / 1000), enemyCfg.hp)
        : 0;

      const rates = this.offlineGains.afkRates(mapId);

      // Recursos del mapa (el hogar no genera). Minerales (mena + gema) → pestaña
      // Minería; madera → pestaña Tala.
      const playerEff = this.charStats.currentMiningEfficiency;
      const woodEff   = this.charStats.currentWoodcuttingEfficiency;
      // Drop por golpe según el ratio eficiencia jugador/recurso: floor(ratio) fijas + % de
      // una más (la parte decimal). Igual que efficiencyDropCount() en gamescene.
      const dropInfo = (playerE: number, eff: number) => {
        const ratio = eff > 0 ? playerE / eff : 1;
        const fl = Math.floor(ratio);
        return { dropGuaranteed: Math.max(1, fl), dropPlusChance: fl >= 1 ? Math.round((ratio - fl) * 100) : 0 };
      };

      // AFK/hora por recurso (todas las stats) → se busca por nombre al construir la lista.
      const afk = new Map(this.offlineGains.miningAfkPerHour(mapId).map(a => [a.name, a.perHour]));
      const woodAfk = new Map(this.offlineGains.woodcuttingAfkPerHour(mapId).map(a => [a.name, a.perHour]));
      // Tiempo de reaparición legible (segundos o m:ss).
      const fmt = (ms: number) => {
        const s = Math.round(ms / 1000);
        return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };

      const minerals: { name: string; img: string; max: number; efficiency: number; dropGuaranteed: number; dropPlusChance: number; afkPerHour: number; respawnLabel: string }[] = [];
      let wood: { name: string; img: string; max: number; efficiency: number; dropGuaranteed: number; dropPlusChance: number; afkPerHour: number; respawnLabel: string } | null = null;
      if (mapId !== 'hogar') {
        const mine = miningTier(mapConfig.mineTier);
        // Mena: máx. simultáneas = 1 base + mejora "Menas máx."; eficiencia del tier.
        const oreRespawnMs = Math.max(5000, ORE_RESPAWN_MS - this.mapUpgrades.oreRespawnReductionMs(mapId));
        minerals.push({ name: mine.dropName, img: this.harvestImg(mine.rockTexture), max: 1 + this.mapUpgrades.extraOre(mapId), efficiency: mine.efficiency ?? 0, ...dropInfo(playerEff, mine.efficiency ?? 0), afkPerHour: afk.get(mine.dropName) ?? 0, respawnLabel: fmt(oreRespawnMs) });
        // Gema: solo si el mapa tiene gemTier Y está desbloqueada en la ventana de mapa.
        const gem = gemTier(mapConfig.gemTier);
        if (gem && this.mapUpgrades.gemUnlocked(mapId)) {
          const gemLabel = `${fmt(this.mapUpgrades.gemRespawnMinMs(mapId))} – ${fmt(this.mapUpgrades.gemRespawnMaxMs(mapId))}`;
          minerals.push({ name: gem.dropName, img: this.harvestImg(gem.rockTexture), max: 1, efficiency: gem.efficiency ?? 0, ...dropInfo(playerEff, gem.efficiency ?? 0), afkPerHour: afk.get(gem.dropName) ?? 0, respawnLabel: gemLabel });
        }
        // Árbol: réplica de la mena (máx. + respawn + eficiencia de tala).
        const tree = treeTier(mapConfig.treeTier);
        const treeRespawnMs = Math.max(5000, TREE_RESPAWN_MS - this.mapUpgrades.treeRespawnReductionMs(mapId));
        wood = { name: tree.dropName, img: this.harvestImg(tree.rockTexture), max: 1 + this.mapUpgrades.extraTrees(mapId), efficiency: tree.efficiency ?? 0, ...dropInfo(woodEff, tree.efficiency ?? 0), afkPerHour: woodAfk.get(tree.dropName) ?? 0, respawnLabel: fmt(treeRespawnMs) };
      }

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
        coinsPerHour: rates?.coinsPerHour ?? 0,
        expPerHour:   rates?.expPerHour ?? 0,
        drops:        rates?.drops ?? [],
        afkPassives: AFK_PASSIVE_REGISTRY.map(p => ({
          ...p,
          unlocked: this.afkBonus.isUnlocked(p.id),
        })),
        playerMiningEff: this.charStats.currentMiningEfficiency,
        playerWoodEff: this.charStats.currentWoodcuttingEfficiency,
        minerals,
        wood,
        dominion: this.mapDominion.hasDominion(mapId) ? this.mapDominion.state(mapId) : null,
      } as MapPanelData;
    })
  );

  /** Pestaña activa del panel de info del mapa (lateral): misiones | enemigos | minería | tala | dominio.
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

  /** Ruta del sprite del recurso a partir de su clave de textura (misma fuente que el
   *  juego/harvest-config): rock_tier3 → rocks/tier3_rock.png, tree_tier1 → trees/tree_tier1.png */
  private harvestImg(textureKey: string): string {
    if (textureKey.startsWith('rock_')) return `assets/sprites/map/skills/rocks/${textureKey.slice('rock_'.length)}_rock.png`;
    if (textureKey.startsWith('tree_')) return `assets/sprites/map/skills/trees/${textureKey}.png`;
    return '';
  }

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
        const snap = await this.storage.get(`snapshot_char_${c.id}`);
        const ps = snap?.playerState;
        items.push({
          char: c, equipment: snap?.equipment ?? {}, ...this.locationOf(snap?.mapId, snap?.activity),
          ...this.cardStats(ps?.lvl ?? c.lvl, ps?.hp ?? c.current_hp, ps?.hpMax ?? c.max_hp, snap?.activity),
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
  /** Cantidad/hora redondeada para mostrar (1 decimal si <10). */
  dropPerHour(d: AfkDropRate): string {
    return d.perHour >= 10 ? Math.round(d.perHour).toString() : d.perHour.toFixed(1);
  }

  async unlockPassive(passive: AfkPassiveDef & { unlocked: boolean }): Promise<void> {
    if (passive.unlocked) return;
    const coins = this.playerState.snapshot().coins;
    if (coins < passive.cost) return;
    this.playerState.addCoins(-passive.cost);
    await this.afkBonus.unlock(passive.id);
    this._unlockTrigger$.next();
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
