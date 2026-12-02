import { Injectable, OnDestroy } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { StorageService } from './storage.service';
import { KillService } from './kill.service';
import { PlayerStateService } from './player-state.service';
import { RunProgressService } from './run-progress.service';
import { NotificationBadgeService } from './notification-badge.service';
import { CompactNumberPipe } from '../pipes/compact-number.pipe';

// Sistema de logros. Ver skill del proyecto: /new-achievement
//
// - Cada LOGRO (AchievementGroup) mide un contador y tiene 7 NIVELES con metas crecientes,
//   uno por color de tier: gris, blanco, verde, azul, morado, naranja y rojo. Cada nivel
//   es un AchievementDef propio (se desbloquea, avisa y se cobra por separado).
// - El PROGRESO no se almacena: se deriva en vivo de los contadores que ya
//   existen (KillService, PlayerStateService). Añadir un logro nuevo solo
//   requiere una métrica que lo mida.
// - El DESBLOQUEO sí se persiste (por personaje o global según scope), para
//   que quede registrado aunque el contador luego baje y para sincronizarlo
//   con Supabase cuando salga de OFFLINE_MODE.

export type AchievementScope = 'char' | 'global';

/** Qué contador mide el logro. 'kills' funciona en ambos scopes;
 *  'starsCollected' solo es global (compartido por la cuenta); el resto solo
 *  tiene contador de personaje. */
export type AchievementMetric = 'kills' | 'level' | 'lifetimeCoins' | 'deaths' | 'starsCollected';

export interface AchievementDef {
  id: string;                 // único global, sin espacios: `<grupo>_t<nivel>`
  name: string;
  desc: string;
  /** Parámetros de `desc` (la meta del nivel, ya formateada). */
  descParams?: Record<string, string>;
  scope: AchievementScope;
  metric: AchievementMetric;
  goal: number;
  icon: string;               // ion-icon
  /** Logro (grupo) al que pertenece este nivel y su nivel 1..7 (= color de tier). */
  group: string;
  tier: number;
  /** Marcas del condenado que otorga al RECOGER la recompensa. Por defecto 5. */
  rewardMarks?: number;
}

/** Un logro con sus niveles (de menor a mayor meta). */
export interface AchievementGroup {
  id: string;
  name: string;               // clave i18n
  scope: AchievementScope;
  metric: AchievementMetric;
  icon: string;
  levels: AchievementDef[];
}

/** Recompensa por defecto de CADA NIVEL al recogerlo: Marcas del condenado. */
export const ACHIEVEMENT_REWARD_MARKS = 5;
/** Niveles por logro = colores de tier (gris, blanco, verde, azul, morado, naranja, rojo). */
export const ACHIEVEMENT_TIERS = 7;

const fmtGoal = new CompactNumberPipe();
function group(id: string, scope: AchievementScope, metric: AchievementMetric, icon: string,
               goals: number[]): AchievementGroup {
  // name/desc son CLAVES i18n (ACHIEVEMENTS.G.<ID>.*); la descripción lleva {{goal}}.
  const key = 'ACHIEVEMENTS.G.' + id.toUpperCase();
  const g: AchievementGroup = { id, name: key + '.NAME', scope, metric, icon, levels: [] };
  g.levels = goals.map((goal, i) => ({
    id: `${id}_t${i + 1}`, name: g.name, desc: key + '.DESC', descParams: { goal: fmtGoal.transform(goal) },
    scope, metric, goal, icon, group: id, tier: i + 1,
  }));
  return g;
}

export const ACHIEVEMENT_GROUPS: AchievementGroup[] = [
  // ── Personaje ──────────────────────────────────────────────────────────────
  group('kills',  'char', 'kills',         'skull-outline',           [10, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8]),
  group('level',  'char', 'level',         'arrow-up-circle-outline', [5, 10, 20, 35, 50, 75, 100]),
  group('coins',  'char', 'lifetimeCoins', 'cash-outline',            [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]),
  group('deaths', 'char', 'deaths',        'heart-dislike-outline',   [5, 10, 25, 50, 100, 250, 500]),
  // ── Globales (toda la cuenta) ──────────────────────────────────────────────
  group('gkills', 'global', 'kills',          'earth-outline', [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9]),
  // Estrellas recogidas (modo exploración, total de la cuenta): escalera de idle.
  group('gstars', 'global', 'starsCollected', 'star-outline',  [1e3, 1e4, 1e7, 1e10, 1e16, 1e25, 1e34]),
];

/** Todos los niveles de todos los logros (lo que se desbloquea / cobra / persiste). */
export const ACHIEVEMENTS: AchievementDef[] = ACHIEVEMENT_GROUPS.flatMap(g => g.levels);

/** Ids de los logros sueltos de antes de los niveles → nivel equivalente. Se traducen al
 *  cargar para no perder desbloqueos ni volver a pagar recompensas ya cobradas. */
const LEGACY_IDS: Record<string, string> = {
  kills_10: 'kills_t1', kills_1000: 'kills_t2', level_10: 'level_t2', coins_10000: 'coins_t2',
  deaths_10: 'deaths_t2', gkills_1000: 'gkills_t1', gkills_10000: 'gkills_t2',
  gstars_1e3: 'gstars_t1', gstars_1e4: 'gstars_t2', gstars_1e7: 'gstars_t3', gstars_1e10: 'gstars_t4',
  gstars_1e16: 'gstars_t5', gstars_1e25: 'gstars_t6', gstars_1e34: 'gstars_t7',
};
const VALID_IDS = new Set(ACHIEVEMENTS.map(a => a.id));
/** Normaliza una lista guardada: traduce ids antiguos y descarta los que ya no existen. */
function migrateIds(ids: string[] | null | undefined): string[] {
  return [...new Set((ids ?? []).map(id => LEGACY_IDS[id] ?? id).filter(id => VALID_IDS.has(id)))];
}

const GLOBAL_KEY = 'achievements_global';
const charKey = (id: string) => `achievements_char_${id}`;
// Recompensas ya recogidas (independiente de "desbloqueado"): un logro se
// desbloquea al llegar al objetivo, pero la recompensa se recoge aparte.
const CLAIMED_GLOBAL_KEY = 'achievements_claimed_global';
const claimedCharKey = (id: string) => `achievements_claimed_char_${id}`;

@Injectable({ providedIn: 'root' })
export class AchievementService implements OnDestroy {

  /** Emite cada vez que se desbloquea un logro (para la pastilla de notificación). */
  readonly unlocked$ = new Subject<AchievementDef>();

  private charId: string | null = null;
  private unlockedChar   = new Set<string>();
  private unlockedGlobal = new Set<string>();
  private claimedChar    = new Set<string>();   // recompensa ya recogida (personaje)
  private claimedGlobal  = new Set<string>();   // recompensa ya recogida (cuenta)
  private killSub: Subscription;
  private starSub: Subscription;

  constructor(
    private storage: StorageService,
    private kills: KillService,
    private playerState: PlayerStateService,
    private runProgress: RunProgressService,
    private badges: NotificationBadgeService,
  ) {
    // kill$ solo emite en kills reales (no en restoreCharKills), así el toast
    // nunca se dispara al recargar con logros ya conseguidos.
    this.killSub = this.kills.kill$.subscribe(() => {
      for (const def of ACHIEVEMENTS) {
        if (def.metric === 'kills') this.checkAndUnlock(def);
      }
    });
    // starPicked$ solo emite al recoger una estrella FÍSICA (no en la producción
    // pasiva ni al restaurar), así el toast nunca salta al recargar. El progreso
    // se lee del total de por vida (getStarsCollected), que ya incluye lo pasivo.
    this.starSub = this.runProgress.starPicked$.subscribe(() => {
      for (const def of ACHIEVEMENTS) {
        if (def.metric === 'starsCollected') this.checkAndUnlock(def);
      }
    });
  }

  ngOnDestroy(): void {
    this.killSub?.unsubscribe();
    this.starSub?.unsubscribe();
  }

  /** Llamado por SaveService al cargar un personaje.
   *  `overrideChar` = logros de personaje restaurados del snapshot (nube).
   *  Los globales se leen siempre de la clave local (fetchAndSaveLocalData ya
   *  fusionó allí los de la cuenta al iniciar sesión). */
  async loadForChar(charId: string, overrideChar?: string[], overrideClaimedChar?: string[]): Promise<void> {
    this.charId = charId;
    this.unlockedChar   = new Set(migrateIds(overrideChar ?? (await this.storage.get(charKey(charId)))));
    this.unlockedGlobal = new Set(migrateIds(await this.storage.get(GLOBAL_KEY)));
    this.claimedChar    = new Set(migrateIds(overrideClaimedChar ?? (await this.storage.get(claimedCharKey(charId)))));
    this.claimedGlobal  = new Set(migrateIds(await this.storage.get(CLAIMED_GLOBAL_KEY)));
    // Si los de personaje vinieron del snapshot, sincroniza la clave local.
    if (overrideChar) this.storage.set(charKey(charId), [...this.unlockedChar]);
    if (overrideClaimedChar) this.storage.set(claimedCharKey(charId), [...this.claimedChar]);
  }

  /** Logros de PERSONAJE desbloqueados → van en el GameSnapshot del personaje. */
  getCharSnapshot(): string[] {
    return [...this.unlockedChar];
  }

  /** Logros de CUENTA (globales) desbloqueados → van en global_data.account. */
  getGlobalSnapshot(): string[] {
    return [...this.unlockedGlobal];
  }

  /** Recompensas de PERSONAJE ya recogidas → GameSnapshot del personaje. */
  getClaimedCharSnapshot(): string[] {
    return [...this.claimedChar];
  }

  /** Recompensas de CUENTA (globales) ya recogidas → global_data.account. */
  getClaimedGlobalSnapshot(): string[] {
    return [...this.claimedGlobal];
  }

  defs(scope: AchievementScope): AchievementDef[] {
    return ACHIEVEMENTS.filter(a => a.scope === scope);
  }

  // ── Logros por niveles ───────────────────────────────────────────────────────

  /** Logros (grupos) de un ámbito, o todos: primero los de personaje, luego los globales. */
  groups(scope?: AchievementScope): AchievementGroup[] {
    return scope ? ACHIEVEMENT_GROUPS.filter(g => g.scope === scope) : ACHIEVEMENT_GROUPS;
  }

  /** Nivel alcanzado (0 = ninguno … 7): nº de niveles desbloqueados. Es el color del medallón. */
  levelReached(g: AchievementGroup): number {
    let n = 0;
    for (const lv of g.levels) if (this.isUnlocked(lv)) n = lv.tier;
    return n;
  }

  /** Siguiente nivel por conseguir (null si ya están todos). */
  nextLevel(g: AchievementGroup): AchievementDef | null {
    return g.levels.find(lv => !this.isUnlocked(lv)) ?? null;
  }

  /** 0..1 hacia el siguiente nivel (1 con todos conseguidos): el aro del medallón. */
  groupRatio(g: AchievementGroup): number {
    const next = this.nextLevel(g);
    return next ? this.ratio(next) : 1;
  }

  /** Nivel más bajo con la recompensa lista para recoger (null si no hay). */
  claimableLevel(g: AchievementGroup): AchievementDef | null {
    return g.levels.find(lv => this.isClaimable(lv)) ?? null;
  }

  /** Niveles desbloqueados entre todos los logros (cabecera de la pestaña). */
  unlockedLevelCount(): number {
    return ACHIEVEMENTS.filter(d => this.isUnlocked(d)).length;
  }

  /** Valor actual del contador que mide el logro */
  progress(def: AchievementDef): number {
    switch (def.metric) {
      case 'kills':
        return def.scope === 'global' ? this.kills.totalGlobalKills() : this.kills.totalCharKills();
      case 'level':          return this.playerState.snapshot().lvl;
      case 'lifetimeCoins':  return this.playerState.snapshot().lifetimeCoins ?? 0;
      case 'deaths':         return this.playerState.snapshot().totalDeaths ?? 0;
      case 'starsCollected': return this.runProgress.getStarsCollected();
    }
  }

  /** Progreso para MOSTRAR en la barra: recortado al objetivo. Contadores como las
   *  estrellas siguen escalando tras completar el logro; el número inicial de la
   *  barra no debe pasar del objetivo (se queda en goal/goal). */
  shownProgress(def: AchievementDef): number {
    return Math.min(def.goal, this.progress(def));
  }

  /** 0..1 para barras de progreso */
  ratio(def: AchievementDef): number {
    return Math.min(1, this.progress(def) / def.goal);
  }

  // ── Recompensa (Marcas del condenado) ────────────────────────────────────────

  /** Marcas del condenado que da este logro al recogerlo (por defecto 5). */
  rewardMarks(def: AchievementDef): number {
    return def.rewardMarks ?? ACHIEVEMENT_REWARD_MARKS;
  }

  /** ¿Recompensa ya recogida? */
  isClaimed(def: AchievementDef): boolean {
    const set = def.scope === 'global' ? this.claimedGlobal : this.claimedChar;
    return set.has(def.id);
  }

  /** Objetivo alcanzado pero recompensa sin recoger → botón "Recoger recompensa". */
  isClaimable(def: AchievementDef): boolean {
    return this.isUnlocked(def) && !this.isClaimed(def);
  }

  /** ¿Hay alguna recompensa lista para recoger? (para avisos). */
  hasClaimable(): boolean {
    return ACHIEVEMENTS.some(d => this.isClaimable(d));
  }

  /** ¿Hay recompensa por recoger en un ámbito concreto? (dot de las sub-pestañas
   *  Personaje / Globales). */
  hasClaimableInScope(scope: AchievementScope): boolean {
    return ACHIEVEMENTS.some(d => d.scope === scope && this.isClaimable(d));
  }

  /** Recoge la recompensa de un logro reclamable: otorga las Marcas del condenado
   *  y marca el logro como cobrado (persistido). false si no era reclamable. */
  claim(def: AchievementDef): boolean {
    if (!this.isClaimable(def)) return false;
    const set = def.scope === 'global' ? this.claimedGlobal : this.claimedChar;
    set.add(def.id);
    this.persistClaimed(def.scope);
    this.playerState.collectSpecialCoins(this.rewardMarks(def));
    return true;
  }

  /** Comprueba (y registra si procede) el desbloqueo */
  isUnlocked(def: AchievementDef): boolean {
    const set = def.scope === 'global' ? this.unlockedGlobal : this.unlockedChar;
    if (set.has(def.id)) return true;
    if (this.progress(def) >= def.goal) {
      // silent=true: el commit perezoso desde templates no muestra pastilla
      this.unlock(def, true);
      return true;
    }
    return false;
  }

  /** Comprueba y desbloquea mostrando la pastilla. No llama a isUnlocked() para
   *  evitar que el commit perezoso de esa función se adelante y suprima el toast. */
  checkAndUnlock(def: AchievementDef): void {
    const set = def.scope === 'global' ? this.unlockedGlobal : this.unlockedChar;
    if (set.has(def.id)) return;
    if (this.progress(def) >= def.goal) this.unlock(def, false);
  }

  /** true si hay al menos un logro desbloqueado (de personaje o global). Revela la
   *  pestaña de Logros en la ventana de equipo (onboarding): antes del 1er logro
   *  está oculta. */
  hasAnyUnlocked(): boolean {
    return this.unlockedChar.size > 0 || this.unlockedGlobal.size > 0;
  }

  private unlock(def: AchievementDef, silent: boolean): void {
    const set = def.scope === 'global' ? this.unlockedGlobal : this.unlockedChar;
    set.add(def.id);
    this.persist(def.scope);
    this.syncRemote(def);
    if (!silent) {
      // Desbloqueo real (no el commit perezoso al mirar el panel): enciende el
      // aviso de la pestaña de Logros — que además se revela con hasAnyUnlocked().
      this.badges.flag('equip.achievements');
      this.unlocked$.next(def);
    }
  }

  /** Borra logros y recompensas del personaje activo y los globales de cuenta. */
  async clearAll(): Promise<void> {
    this.unlockedChar.clear();
    this.unlockedGlobal.clear();
    this.claimedChar.clear();
    this.claimedGlobal.clear();
    const ops: Promise<any>[] = [
      this.storage.set(GLOBAL_KEY, []),
      this.storage.set(CLAIMED_GLOBAL_KEY, []),
    ];
    if (this.charId) {
      ops.push(this.storage.set(charKey(this.charId), []));
      ops.push(this.storage.set(claimedCharKey(this.charId), []));
    }
    await Promise.all(ops);
  }

  private persist(scope: AchievementScope): void {
    if (scope === 'global') {
      this.storage.set(GLOBAL_KEY, [...this.unlockedGlobal]);
    } else if (this.charId) {
      this.storage.set(charKey(this.charId), [...this.unlockedChar]);
    }
  }

  private persistClaimed(scope: AchievementScope): void {
    if (scope === 'global') {
      this.storage.set(CLAIMED_GLOBAL_KEY, [...this.claimedGlobal]);
    } else if (this.charId) {
      this.storage.set(claimedCharKey(this.charId), [...this.claimedChar]);
    }
  }

  // Sincronización con Supabase: mismo patrón que SaveService.saveRemote —
  // mientras OFFLINE_MODE esté activo solo persiste en local. Al activar el
  // backend: upsert en la tabla `achievements` (user_id, char_id|null,
  // achievement_id, unlocked_at). Ver skill /new-achievement.
  private syncRemote(_def: AchievementDef): void {
    // TODO Supabase: pendiente de OFFLINE_MODE en save.service.ts
  }
}
