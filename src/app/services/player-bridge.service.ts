import { Injectable } from '@angular/core';
import { BehaviorSubject, distinctUntilChanged, map, Subject } from 'rxjs';
import { Player } from '../pnj/player/player';
import { SceneManager } from '../scenes/scene-manager';
import { CharacterStatsService } from './character-stats.service';
import { EquipmentService } from './equipment.service';
import { InventoryItem } from './inventory.service';
import { PlayerStateService } from './player-state.service';
import { RunProgressService } from './run-progress.service';
import { AdminService } from './admin.service';

/** Poción equipada: se auto-usa al bajar a la mitad de HP, con cooldown. */
const AUTO_POTION_COOLDOWN_MS = 30_000;

/** Evento de caja "?" (Modo Mundo) para el banner: nombre (clave i18n) y, si el evento
 *  otorga estrellas al instante (p.ej. Estrellato), cuántas — se pintan debajo del nombre. */
export interface BoxEventHint { nameKey: string; amount?: number; }

// Sprint (Modo Mundo): empujón de velocidad de SPRINT_DURATION con un pico inicial
// muy grande que decelera; luego un cooldown antes de poder repetirlo.
const SPRINT_DURATION_MS = 10_000;
const SPRINT_COOLDOWN_MS = 20_000;   // medido desde la activación (10 s sprint + 10 s de espera)
const SPRINT_BASE_MULT = 2;          // ×2 sostenido durante todo el sprint
const SPRINT_BURST_EXTRA = 2;        // pico extra al arrancar (×4) que decae hasta 0

// Vuelo / boost (Modo Mundo): durante 10 s el jugador vuela (gravedad off, controla
// la altura con el input de salto), va al DOBLE de velocidad y arrasa enemigos al
// contacto (invulnerable). Luego, enfriamiento antes de repetir. La escena lee
// flyActive cada frame; el botón lee los getters de cooldown para pintar el aro.
const FLY_DURATION_MS = 10_000;
const FLY_COOLDOWN_MS = 30_000;      // medido desde la activación (10 s vuelo + 20 s de espera)

/** Icono de un objeto para el estallido de botín AFK (textura de Phaser o PNG suelto). */
export interface AfkBurstIcon { texture?: string; frame?: number; icon?: string; scale?: number; /** animación a reproducir (moneda girando) */ anim?: string; }

@Injectable({ providedIn: 'root' })
export class PlayerBridgeService {

  player: Player;
  isDead = false;
  readonly death$ = new Subject<void>();
  readonly sceneStarting$ = new Subject<void>();
  readonly sceneReady$ = new Subject<void>();

  /** Modo Mundo (runner) activo. La UI lo usa para ocultar minimapa/skills/toggle
   *  del footer y convertir el botón de ataque en botón de salto. */
  readonly runMode$ = new BehaviorSubject<boolean>(false);
  /** Metros recorridos en la carrera actual (Modo Mundo). La escena lo actualiza; el
   *  HUD de Angular (run-stats) lo muestra. Se reinicia a 0 al empezar cada carrera. */
  readonly runDistanceM$ = new BehaviorSubject<number>(0);
  /** El botón de salto (HTML) emite al pulsar/soltar; WorldRunScene los escucha
   *  para el salto variable (mantener = más alto). */
  readonly jumpRequest$ = new Subject<void>();
  readonly jumpReleaseRequest$ = new Subject<void>();
  /** El botón "volver al mapa principal" (HTML, solo en modo carrera) emite aquí;
   *  WorldRunScene sale de la exploración a la capital del planeta. */
  readonly exitRunRequest$ = new Subject<void>();
  /** Muerte en el Modo Mundo: WorldRunScene pausa y emite aquí; Angular muestra el
   *  modal "Has muerto" cuyo "Aceptar" llama a requestExitRun() (→ capital). */
  readonly runDeath$ = new Subject<void>();

  /** El icono de teletransporte pide entrar al mapa; la WorldRunScene lo hace. */
  readonly enterMapRequest$ = new Subject<string>();
  /** La lista de mapas (panel del mundo) pide entrar al Modo Exploración (runner)
   *  desde un mapa de grid. La GameScene lo escucha y arranca WorldRunScene. */
  readonly enterRunRequest$ = new Subject<void>();
  /** Modo Mundo: al pasar por la entrada de un mapa YA desbloqueado, la escena pide
   *  mostrar el icono de teletransporte (arriba-derecha, 10 s). Emite el id del mapa. */
  readonly mapEntranceHint$ = new Subject<string>();
  /** Modo Mundo: al golpear una caja "?" desde abajo, la escena emite el evento sorteado
   *  (CLAVE i18n del nombre + cantidad opcional de estrellas); el banner (arriba-centro)
   *  muestra el nombre y, si viene `amount`, las estrellas otorgadas debajo. */
  readonly boxEventHint$ = new Subject<BoxEventHint>();
  notifyBoxEvent(hint: BoxEventHint): void { this.boxEventHint$.next(hint); }

  setRunMode(active: boolean): void {
    if (active) { this.sprintStart = 0; this.flyStart = 0; }   // se entra con sprint y vuelo listos
    this.runMode$.next(active);
  }
  requestJump(): void { this.jumpRequest$.next(); }
  releaseJump(): void { this.jumpReleaseRequest$.next(); }

  /** Modo Mundo: tocar la pantalla (para saltar) también pide cerrar cualquier menú
   *  abierto. La escena lo emite en cada pointerdown; footer y top-bar lo escuchan. */
  readonly closeMenusRequest$ = new Subject<void>();

  /** Al recoger las ganancias AFK: iconos del botín (uno por sprite) para que la escena
   *  los dispare desde el personaje y luego los atraiga. Solo visual: el botín ya está
   *  en la mochila. */
  readonly afkLootBurst$ = new Subject<AfkBurstIcon[]>();
  requestCloseMenus(): void { this.closeMenusRequest$.next(); }
  requestExitRun(): void { this.exitRunRequest$.next(); }
  notifyRunDeath(): void { this.runDeath$.next(); }

  // ── Sprint (Modo Mundo) ───────────────────────────────────────────────────────
  // Timestamp de la última activación (0 = nunca / reset). La velocidad la aplica
  // WorldRunScene leyendo currentSprintMultiplier() cada frame; el botón lee los
  // getters de cooldown para pintar el aro (igual que las habilidades).
  private sprintStart = 0;

  /** Arranca el sprint si no está en cooldown. Devuelve true si se activó.
   *  Requiere tener comprado el hito 'sprint' (ver run-milestones / panel de hitos). */
  activateSprint(): boolean {
    if (!this.runProgress.has('sprint')) return false;
    if (this.sprintOnCooldown) return false;
    this.sprintStart = Date.now();
    return true;
  }

  private get sprintElapsed(): number { return Date.now() - this.sprintStart; }
  get sprintActive(): boolean { return this.sprintStart > 0 && this.sprintElapsed < SPRINT_DURATION_MS; }
  get sprintOnCooldown(): boolean { return this.sprintStart > 0 && this.sprintElapsed < SPRINT_COOLDOWN_MS; }

  /** Multiplicador de velocidad actual: pico al inicio (×4) que decelera hasta
   *  ×SPRINT_BASE_MULT y vuelve a ×1 al terminar. */
  currentSprintMultiplier(): number {
    if (!this.sprintActive) return 1;
    const t = this.sprintElapsed / SPRINT_DURATION_MS;   // 0 → 1
    const decay = (1 - t) * (1 - t);                     // 1 → 0, deceleración suave
    return SPRINT_BASE_MULT + SPRINT_BURST_EXTRA * decay;
  }

  /** Aro de cooldown del botón: 1 = recién usado, 0 = listo. */
  get sprintCooldownRatio(): number {
    if (!this.sprintOnCooldown) return 0;
    return 1 - this.sprintElapsed / SPRINT_COOLDOWN_MS;
  }
  get sprintCooldownSeconds(): number {
    if (!this.sprintOnCooldown) return 0;
    return Math.ceil((SPRINT_COOLDOWN_MS - this.sprintElapsed) / 1000);
  }

  // ── Vuelo / boost (Modo Mundo) ─────────────────────────────────────────────────
  // Igual que el sprint: un timestamp de activación. WorldRunScene lee flyActive cada
  // frame para entrar/salir del modo vuelo; el botón lee los getters de cooldown.
  private flyStart = 0;

  /** Arranca el boost si está comprado (hito 'boost') y no está en cooldown.
   *  Devuelve true si se activó. */
  activateFly(): boolean {
    if (!this.runProgress.has('boost')) return false;
    if (this.flyOnCooldown) return false;
    this.flyStart = Date.now();
    return true;
  }

  private get flyElapsed(): number { return Date.now() - this.flyStart; }
  get flyActive(): boolean { return this.flyStart > 0 && this.flyElapsed < FLY_DURATION_MS; }
  get flyOnCooldown(): boolean { return this.flyStart > 0 && this.flyElapsed < FLY_COOLDOWN_MS; }

  /** Aro de cooldown del botón: 1 = recién usado, 0 = listo. */
  get flyCooldownRatio(): number {
    if (!this.flyOnCooldown) return 0;
    return 1 - this.flyElapsed / FLY_COOLDOWN_MS;
  }
  get flyCooldownSeconds(): number {
    if (!this.flyOnCooldown) return 0;
    return Math.ceil((FLY_COOLDOWN_MS - this.flyElapsed) / 1000);
  }
  /** Entrar a un mapa (desde el icono de teletransporte o el mapa mundial): avisa a
   *  la WorldRunScene, que sale de la exploración a ese mapa. */
  requestEnterMap(mapId: string): void {
    this.enterMapRequest$.next(mapId);
  }
  /** Pasar por una entrada ya desbloqueada: muestra el icono de teletransporte. */
  showMapEntranceHint(mapId: string): void { this.mapEntranceHint$.next(mapId); }

  private lastAutoPotion = 0;
  private autoPotionTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private sceneManager: SceneManager,
    private playerState: PlayerStateService,
    private runProgress: RunProgressService,
    private equipment: EquipmentService,
    private admin: AdminService,
    charStats: CharacterStatsService,
  ) {
    // El sprite Phaser es la fuente de verdad de la barra de HP, pero hasta ahora
    // su HPMax solo se fijaba al seleccionar personaje o revivir. Aquí lo mantenemos
    // en sync cuando cambia el HP máximo (CONST, equipo +hp, talentos).
    charStats.hp$
      .pipe(map(b => b.total), distinctUntilChanged())
      .subscribe(total => {
        if (!this.player) return;
        const newHP = Math.min(this.player.status.HP, total);
        this.player.resetStatus(newHP, total);
        this.playerState.setHp(newHP, total);
      });
  }

  createPlayer(): void {
    this.player = new Player();
  }

  getPlayer(): Player {
    return this.player;
  }

  setInitialSprites(sprites: any): void {
    this.player.setInitialSprites(sprites);
  }

  /** Aplica `amount` de daño al jugador (sprite + playerState) y gestiona muerte y auto-poción. */
  damagePlayer(amount: number): void {
    if (this.isDead || amount <= 0) return;
    // Modo admin con «Invulnerable»: no recibe daño de enemigos.
    if (this.admin.invincible) return;
    this.player.applyDamage(amount);
    const { HP, HPMax } = this.player.status;
    this.playerState.setHp(HP, HPMax);
    if (HP <= 0) {
      this.isDead = true;
      this.player.death();
      this.playerState.recordDeath();
      this.death$.next();
      return;
    }
    this.tryAutoPotion();
  }

  /** Usa la poción equipada si falta la mitad o más de HP y el cooldown está listo. */
  private tryAutoPotion(): void {
    if (this.isDead || !this.player) return;
    const { HP, HPMax } = this.player.status;
    if (HP <= 0 || HP > HPMax / 2) return;                       // solo a mitad o menos

    const remaining = AUTO_POTION_COOLDOWN_MS - (Date.now() - this.lastAutoPotion);
    if (remaining > 0) {
      this.scheduleAutoPotionRecheck(remaining);
      return;
    }

    const slot = this.equipment.slots.find(s => s.id === 'potion');
    const item = slot?.item;
    const heal = item?.stats?.['healing'] ?? 0;
    if (!slot || !item || heal <= 0) return;

    this.lastAutoPotion = Date.now();
    this.healPlayer(heal, true);

    // Consume una unidad; al agotarse, libera el slot
    if (item.mergeable && (item.sum ?? 1) > 1) {
      item.sum! -= 1;
    } else {
      slot.item = null;
    }
    this.equipment.changes$.next();

    // Reprograma por si sigue bajo de vida al expirar el cooldown
    this.scheduleAutoPotionRecheck(AUTO_POTION_COOLDOWN_MS + 50);
  }

  private scheduleAutoPotionRecheck(delay: number): void {
    clearTimeout(this.autoPotionTimer);
    this.autoPotionTimer = setTimeout(() => this.tryAutoPotion(), delay);
  }

  // ── Estado del cooldown para la UI (slot de equipo + barra de buffos) ─────────

  /** Poción equipada en el slot. */
  get autoPotionItem(): InventoryItem | null {
    return this.equipment.slots.find(s => s.id === 'potion')?.item ?? null;
  }

  /** Segundos restantes de cooldown (0 = lista). */
  get autoPotionCooldownSeconds(): number {
    const remaining = AUTO_POTION_COOLDOWN_MS - (Date.now() - this.lastAutoPotion);
    return Math.max(0, Math.ceil(remaining / 1000));
  }

  /** Fracción 0→1 de progreso del cooldown: 0 recién usada, 1 lista. */
  get autoPotionReadyRatio(): number {
    const elapsed = Date.now() - this.lastAutoPotion;
    return Math.max(0, Math.min(1, elapsed / AUTO_POTION_COOLDOWN_MS));
  }

  /** Hay cooldown en curso (independiente de si sigue equipada). */
  get autoPotionOnCooldown(): boolean {
    return this.autoPotionCooldownSeconds > 0;
  }

  healPlayer(amount: number, showNumber = false): void {
    if (!this.player || amount <= 0) return;
    const { HP, HPMax } = this.player.status;
    const newHP = Math.min(HP + amount, HPMax);
    this.player.resetStatus(newHP, HPMax);
    this.playerState.setHp(newHP, HPMax);
    if (showNumber) {
      const healed = newHP - HP;            // lo realmente recuperado (capado a HPMax)
      this.player.showHealNumber(healed);
    }
  }

  resetPlayerStatus(currentHp: number, maxHp: number): void {
    this.player?.resetStatus(currentHp, maxHp);
  }

  restartGameScene(): void {
    const game = this.sceneManager.game;
    if (!game) return;
    this.sceneStarting$.next();
    const scene = game.scene.getScene('GameScene');
    if (scene?.scene.isActive()) {
      scene.scene.restart();
    } else {
      // GameScene parada → venimos de WorldRunScene (p.ej. teletransporte desde el
      // mapa del mundo o cambio de personaje en modo carrera). Su runner es un
      // ArcadeSprite vivo que anima 'wr_run' sobre la textura 'player'; el preload de
      // GameScene quita esa textura y, si WorldRunScene sigue corriendo, su sprite
      // avanzaría a un frame ya destruido → crash 'sourceSize'. La paramos primero
      // (su SHUTDOWN destruye el sprite) y luego arrancamos GameScene.
      const run = game.scene.getScene('WorldRunScene');
      if (run?.scene.isActive()) run.scene.stop();
      game.scene.start('GameScene');
    }
  }

  emitSceneReady(): void {
    this.sceneReady$.next();
  }

  /** Activa/desactiva el teclado GLOBAL de Phaser. Phaser escucha las teclas en `window`
   *  y hace preventDefault, así que mientras hay un input del DOM enfocado (p. ej. el
   *  modal de vincular correo) las letras moverían al PJ (WASD) y no llegarían a la caja.
   *  Apagarlo mientras se escribe deja que el input reciba el texto con normalidad. */
  setGameKeyboardEnabled(enabled: boolean): void {
    const keyboard = this.sceneManager.game?.input?.keyboard;
    if (keyboard) keyboard.enabled = enabled;
  }
}
