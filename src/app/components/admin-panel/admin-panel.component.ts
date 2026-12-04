import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { GameSettingsService } from 'src/app/services/game-settings.service';
import { ConnectionService } from 'src/app/services/connection.service';
import { SaveService } from 'src/app/services/save.service';
import { StorageService } from 'src/app/services/storage.service';
import { AppStyleService } from 'src/app/services/app-style.service';
import { QuestDef, QuestService } from 'src/app/services/quest.service';
import { RefugioService } from 'src/app/services/refugio.service';
import { AsgardService } from 'src/app/services/asgard';
import { MAX_LEVEL, PlayerStateService } from 'src/app/services/player-state.service';
import { CharacterStatsService } from 'src/app/services/character-stats.service';
import { TalentService } from 'src/app/services/talent.service';
import { AdminService } from 'src/app/services/admin.service';
import { PlayerBridgeService } from 'src/app/services/player-bridge.service';
import { RunProgressService } from 'src/app/services/run-progress.service';
import { UnlockService } from 'src/app/services/unlock.service';
import { SupabaseService } from 'src/app/services/supabase.service';
import { mapFeatureId } from 'src/app/services/unlock-config';
import { RUN_MILESTONES } from 'src/app/services/run-milestones';
import { PARALLAX_THEME_LIST } from 'src/app/scenes/gamescene/parallax-themes';
import { WORLD_PARALLAX_SETS } from 'src/app/scenes/worldrun/parallax-sets';
import { CROPS } from 'src/app/services/farm-config';
import { PlayableGroupId, playableItemGroups } from 'src/app/services/playable-items';
import { LootEntry } from 'src/app/physics/griddrops';
import { FARM_ANIMALS, FarmAnimalConfig, farmAnimalSheet } from 'src/app/pnj/farm/farm-animals';
import { SummonService } from 'src/app/services/summon.service';
import type { WeatherKind } from 'src/app/scenes/gamescene/ambient-fx';
import { markFullscreenForReload } from 'src/app/utils/fullscreen-restore';

type AdminTab = 'admin' | 'level' | 'bg' | 'progress' | 'advance' | 'items' | 'weather' | 'styles';

/**
 * Ventana de admin (lado derecho). Se abre desde el botón de arriba a la izquierda
 * del aro del minimapa. Contiene lo que antes eran las pestañas Admin y Estilos de
 * Ajustes; reutiliza la hoja de estilos de Ajustes (diseño B «casillas de forja») para
 * verse igual, más admin-panel.component.scss con sus piezas propias.
 */
@Component({
  selector: 'app-admin-panel',
  templateUrl: './admin-panel.component.html',
  styleUrls: ['../../pages/game-settings/game-settings.page.scss', './admin-panel.component.scss'],
  standalone: false
})
export class AdminPanelComponent {
  /** Pestañas flotantes de la izquierda (antes: Admin con sub-pestañas, Avance y Estilos). */
  readonly tabs: { id: AdminTab; icon: string; label: string }[] = [
    { id: 'admin',    icon: 'shield-half-outline',  label: 'ADMIN_PANEL.TITLE' },
    { id: 'level',    icon: 'trending-up-outline',  label: 'ADMIN_PANEL.LEVEL' },
    { id: 'bg',       icon: 'image-outline',        label: 'GAME_SETTINGS.BACKGROUND' },
    { id: 'progress', icon: 'lock-open-outline',    label: 'ADMIN_PANEL.PROGRESS' },
    { id: 'advance',  icon: 'flag-outline',         label: 'ADMIN_PANEL.ADVANCE' },
    { id: 'items',    icon: 'cube-outline',         label: 'ADMIN_PANEL.ITEMS' },
    { id: 'weather',  icon: 'thunderstorm-outline', label: 'ADMIN_PANEL.WEATHER_TAB' },
    { id: 'styles',   icon: 'color-palette-outline', label: 'GAME_SETTINGS.STYLES' },
  ];
  tab: AdminTab = 'admin';
  private get activeTab() { return this.tabs.find(t => t.id === this.tab) ?? this.tabs[0]; }
  get tabTitle(): string { return this.activeTab.label; }
  get tabIcon(): string { return this.activeTab.icon; }

  /** Desplegables de los actos en la pestaña Avance (abiertos de entrada). */
  private actOpen: Record<number, boolean> = { 1: true, 2: true };
  isActOpen(arc: number): boolean { return this.actOpen[arc] !== false; }
  toggleAct(arc: number): void { this.actOpen[arc] = !this.isActOpen(arc); }

  // ── Pestaña Objetos: todo lo que se consigue hoy jugando, por tipo ──────────────
  /** Cuántos da un toque: 100 de lo apilable; 1 de lo que ocupa una casilla por unidad. */
  readonly ITEM_GRANT = 100;
  readonly itemGroups = playableItemGroups();
  /** Desplegables de tipo (cerrados de entrada salvo el primero). */
  private groupOpen: Partial<Record<PlayableGroupId, boolean>> = { [this.itemGroups[0]?.id]: true };
  isGroupOpen(id: PlayableGroupId): boolean { return !!this.groupOpen[id]; }
  toggleGroup(id: PlayableGroupId): void { this.groupOpen[id] = !this.isGroupOpen(id); }
  /** Último objeto dado (para el destello de confirmación de su casilla). */
  lastGiven: string | null = null;
  private lastGivenTimer: ReturnType<typeof setTimeout> | null = null;

  grantQty(e: LootEntry): number { return e.mergeable ? this.ITEM_GRANT : 1; }

  /** Mete el objeto en la mochila (lo que no quepa cae al suelo). */
  giveItem(e: LootEntry): void {
    this.quests.adminGrantItems([{ name: e.name, qty: this.grantQty(e) }]);
    this.lastGiven = e.name;
    if (this.lastGivenTimer) clearTimeout(this.lastGivenTimer);
    this.lastGivenTimer = setTimeout(() => { this.lastGiven = null; }, 450);
  }

  // Recorte de un icono de spritesheet a 32px (misma cuenta que la tienda y el inventario).
  sheetPos(e: LootEntry): string {
    const fs = e.iconFrameSize ?? 32, cols = e.iconFrameCols ?? 12, k = 32 / (e.iconContentSize ?? fs);
    const f = e.iconFrame ?? 0;
    return `-${(f % cols) * fs * k}px -${Math.floor(f / cols) * fs * k}px`;
  }
  sheetSize(e: LootEntry): string {
    const fs = e.iconFrameSize ?? 32, cols = e.iconFrameCols ?? 12;
    return `${cols * fs * (32 / (e.iconContentSize ?? fs))}px auto`;
  }

  // ── Objetos → Animales: invocar animales de granja junto al jugador ─────────────
  private summon = inject(SummonService);
  readonly animals = FARM_ANIMALS;
  animalsOpen = false;
  lastAnimal: string | null = null;
  readonly animalSheet = farmAnimalSheet;
  /** 1.er fotograma (mirando abajo) a 32px: la hoja se escala para que una celda mida 32. */
  animalSheetSize(c: FarmAnimalConfig): string { return `${c.cols * 32}px auto`; }
  summonAnimal(c: FarmAnimalConfig): void {
    this.summon.summonAnimal(c.id);
    this.lastAnimal = c.id;
    if (this.lastGivenTimer) clearTimeout(this.lastGivenTimer);
    this.lastGivenTimer = setTimeout(() => { this.lastAnimal = null; }, 450);
  }

  // ── Clima: forzar el tiempo de los mapas (se mantiene al cambiar de mapa) ────────
  readonly weathers: { id: WeatherKind | null; icon: string; label: string }[] = [
    { id: null,        icon: 'sync-outline',         label: 'ADMIN_PANEL.WEATHER_AUTO' },
    { id: 'clear',     icon: 'sunny-outline',        label: 'ADMIN_PANEL.WEATHER_CLEAR' },
    { id: 'rain',      icon: 'rainy-outline',        label: 'ADMIN_PANEL.WEATHER_RAIN' },
    { id: 'storm',     icon: 'thunderstorm-outline', label: 'ADMIN_PANEL.WEATHER_STORM' },
    { id: 'snow',      icon: 'snow-outline',         label: 'ADMIN_PANEL.WEATHER_SNOW' },
    { id: 'sandstorm', icon: 'cloudy-outline',       label: 'ADMIN_PANEL.WEATHER_SAND' },
  ];
  get weather(): WeatherKind | null { return this.summon.weather$.value; }
  setWeather(k: WeatherKind | null): void { this.summon.setWeather(k); }
  /** Animaciones de prueba (se lanzan junto al jugador; el panel se cierra para verlas). */
  readonly animations: { id: string; icon: string; label: string }[] = [
    { id: 'ship-crash', icon: 'planet-outline', label: 'ADMIN_PANEL.ANIM_SHIP' },
    // Historia de Italien (nave en 1-1 → mesa en Asgard): volver a empezarla / saltar la espera.
    { id: 'italien-reset', icon: 'refresh-outline', label: 'ADMIN_PANEL.ANIM_ITALIEN_RESET' },
    { id: 'italien-finish', icon: 'hammer-outline', label: 'ADMIN_PANEL.ANIM_ITALIEN_FINISH' },
  ];
  playAnimation(id: string): void {
    this.summon.playAnimation(id);
    this.asgard.triggerCloseMenu();
  }

  private refugio = inject(RefugioService);

  gs = inject(GameSettingsService);
  appStyle = inject(AppStyleService);
  quests = inject(QuestService);
  private connection = inject(ConnectionService);
  private saveService = inject(SaveService);
  private storage = inject(StorageService);
  private asgard = inject(AsgardService);
  private playerState = inject(PlayerStateService);
  private runProgress = inject(RunProgressService);
  private unlocks = inject(UnlockService);
  private translate = inject(TranslateService);
  private router = inject(Router);

  // Toggles de la plantilla #opt (se pasan como función: flechas para conservar this)
  toggleGrid = () => this.gs.setShowGrid(!this.gs.showGrid);
  toggleCoords = () => this.gs.setShowCoords(!this.gs.showCoords);
  toggleSkipExploration = () => this.gs.setSkipExploration(!this.gs.skipExploration);
  admin = inject(AdminService);
  toggleOneShot    = () => this.admin.setOneShot(!this.admin.oneShotSetting);
  toggleInvincible = () => this.admin.setInvincible(!this.admin.invincibleSetting);

  /** Cantidad de monedas a regalar (1..1.000.000) seleccionada en la barra. */
  adminCoins = 1000;
  readonly ADMIN_COINS_MAX = 1_000_000;
  readonly parallaxThemes = PARALLAX_THEME_LIST;
  readonly worldParallaxSets = WORLD_PARALLAX_SETS;

  /** Nº de misiones del acto ya completadas. */
  doneCount(arc = 1): number {
    return this.quests.arcQuests(arc).filter(q => this.quests.isCompleted(q)).length;
  }

  allDone(arc = 1): boolean {
    const list = this.quests.arcQuests(arc);
    return list.length > 0 && list.every(q => this.quests.isCompleted(q));
  }

  /** Materiales de prueba (Avance → «Dar materiales»). */
  readonly TEST_MATERIALS = [
    { name: 'Madera', qty: 50 }, { name: 'Ojo de Slime', qty: 50 },
    { name: 'Piedra', qty: 50 }, { name: 'Mineral de Cobre', qty: 50 },
    // Huerto: 20 semillas de cada cultivo.
    ...CROPS.map(c => ({ name: c.seed, qty: 20 })),
    // Cueva automática: 100 de todo lo que piden taladros, raíles, puestos y gólems
    // (mena de la caverna 1-3, tablas y los núcleos de cobre/bronce).
    { name: 'Mineral de Hierro', qty: 100 }, { name: 'Tabla', qty: 100 },
    { name: 'Mineral de Cobre', qty: 100 }, { name: 'Mineral de Bronce', qty: 100 },
    // Pociones pequeñas (equipables en el HUD). Sin planos de edificios.
    { name: 'Poción de Vida Pequeña', qty: 50 }, { name: 'Poción de Maná Pequeña', qty: 50 },
  ];
  giveMaterials(): void {
    this.quests.adminGrantItems(this.TEST_MATERIALS);
  }

  /** Acto 2 → Inicio: misiones del acto sin hacer, ruinas otra vez (sin refugio) y sin las
   *  compras del refugio (estas son de cuenta: se quitan para todos los personajes). */
  restartAct2(): void {
    this.quests.adminResetArc(2);
    this.refugio.resetAll();
  }

  /** "+10 oro · +10 EXP · Mesa de trabajo ×1" para la fila de la misión. */
  rewardLabel(q: QuestDef): string {
    const r = q.reward;
    const t = (k: string) => this.translate.instant(k);
    const parts: string[] = [];
    if (r.coins) parts.push(`+${r.coins} ${t('ADMIN_PANEL.GOLD')}`);
    if (r.exp) parts.push(`+${r.exp} ${t('STAT.EXP_SHORT')}`);
    if (r.toLevel) parts.push(`→ ${this.translate.instant('ADMIN_PANEL.TO_LEVEL', { n: r.toLevel })}`);
    for (const it of r.items ?? []) parts.push(`${it.name} ×${it.qty}`);
    return parts.join(' · ');
  }

  // ── Pestaña Nivel: pone al personaje activo en el nivel elegido ─────────────────
  readonly MAX_LEVEL = MAX_LEVEL;
  private charStats = inject(CharacterStatsService);
  private talents = inject(TalentService);
  private playerBridge = inject(PlayerBridgeService);
  /** Nivel elegido en la barra (arranca en el actual al abrir la pestaña). */
  adminLevel = this.playerState.snapshot().lvl || 1;
  get currentLevel(): number { return this.playerState.snapshot().lvl || 1; }

  /**
   * Deja al personaje como uno recién llegado a ese nivel: EXP a 0, stats y talentos
   * sin gastar (todos los puntos del nivel libres: nivel−1 de stats, nivel de talento),
   * vida y maná llenos y desbloqueos por nivel reevaluados. Equipo, misiones e
   * inventario no se tocan.
   */
  async applyLevel(): Promise<void> {
    this.playerState.adminSetLevel(this.adminLevel);
    this.charStats.resetStats();          // también recalcula HP/MP máx.
    this.talents.restoreFromSnapshot(null);
    const s = this.playerState.snapshot();
    this.playerBridge.healPlayer(s.hpMax);
    this.playerState.setMp(s.mpMax, s.mpMax);
    this.unlocks.refresh(false);
    await this.saveService.forceSave(true);
  }

  /** Personajes reclutables (todos menos el primero, que siempre está) con su interruptor. */
  readonly charToggles = SupabaseService.ROSTER_TEMPLATE.slice(1).map(t => ({
    name: t.name,
    toggle: () => this.toggleChar(t.name),
  }));

  isCharOn(name: string): boolean { return this.unlocks.isCharacterReallyUnlocked(name); }

  /** Desbloquea/bloquea el personaje y reinicia la escena para que aparezca o se vaya
   *  como aliado del mapa (con su buffo). */
  private async toggleChar(name: string): Promise<void> {
    this.unlocks.setCharacterUnlocked(name, !this.isCharOn(name));
    await this.saveService.forceSave(true);
    this.playerBridge.restartGameScene();
  }

  /** Suma al personaje activo la cantidad de monedas de la barra. */
  grantCoins(): void {
    const amount = Math.max(1, Math.min(this.ADMIN_COINS_MAX, Math.floor(this.adminCoins) || 0));
    this.playerState.collectCoins(amount);
  }

  /**
   * RESET TOTAL del Modo Exploración. Deja la progresión del runner como recién
   * empezada — 0 estrellas, sin hitos ni armas (0 ★/min), y "descompra" los mapas
   * (re-bloquea 1-1..1-8). Sobrescribe la nube para que no se re-infle al re-loguear.
   */
  async resetExploration(): Promise<void> {
    if (!confirm(this.translate.instant('SETTINGS.CONFIRM.RESET_EXPLORATION'))) return;
    this.runProgress.resetExploration();
    // Quita los flags de mapa comprados y re-bloquea sus features (mapas 1-1..1-8).
    const mapFlags = RUN_MILESTONES
      .map(m => m.unlockFlag)
      .filter((f): f is string => !!f);
    const mapFeatures = mapFlags.map(f => mapFeatureId(f.slice('map_'.length).replace('_', '-')));
    this.unlocks.resetUnlocks(mapFlags, mapFeatures);
    // restore() es aditivo: sin pisar la nube, al re-loguear volvería a inflarse.
    await this.saveService.forceSave(true);
  }

  /** Borra TODO el almacenamiento local (localStorage + Ionic Storage con las
   *  partidas locales) y cierra sesión. Recarga la app en el login para que ningún
   *  servicio siga con el estado viejo en memoria (ni el auto-save lo re-escriba). */
  async clearLocalStorage(): Promise<void> {
    if (!confirm(this.translate.instant('SETTINGS.CONFIRM.CLEAR_LOCAL'))) return;
    try {
      await this.connection.logout();   // signOut antes de borrar (necesita la sesión)
    } catch (e) {
      console.warn('[Admin] signOut falló al borrar el almacenamiento local', e);
    }
    try { localStorage.clear(); } catch { /* sin acceso a localStorage */ }
    try { await this.storage.clear(); } catch (e) { console.warn('[Admin] No se pudo vaciar Storage', e); }
    this.asgard.triggerCloseMenu();
    await this.router.navigate(['/login']);
    markFullscreenForReload();
    location.reload();
  }
}
