import { GameScene } from "src/app/scenes/gamescene/gamescene";
import { Direction } from "../interfaces/Direction";
import { AnimationService } from "src/app/scenes/gamescene/animation.service";
import { playerAnimations, playerTags } from "src/app/scenes/gamescene/constants";
import { EquipLayerConfig } from "./equip-layer-registry";
import { LegSplit } from "./leg-split";
import { spawnFloatingText } from "src/app/scenes/gamescene/floating-text";
import { Subject } from "rxjs";

export class Player {

  public status$ = new Subject<any>();
  public mainScene: Phaser.Scene;
  public sprite: Phaser.GameObjects.Sprite;
  private tilePos: Phaser.Math.Vector2;
  private layers       = new Map<string, Phaser.GameObjects.Sprite>();
  private layerConfigs = new Map<string, EquipLayerConfig>();
  private readonly _posCache = new Phaser.Math.Vector2();
  /** Textura del cuerpo y claves de sus animaciones. Por defecto las del jugador; un aliado
   *  (otro personaje de la cuenta en el mapa) usa su propia hoja: ver useBody(). */
  private texKey = 'player';
  private tags: typeof playerTags = playerTags;

  /** Este Player anima OTRO cuerpo (un aliado): textura «texKey» y animaciones con
   *  prefijo «texKey_» en vez de «player_». Llamar antes de setInitialSprites. */
  useBody(texKey: string): void {
    this.texKey = texKey;
    const p = texKey + '_';
    this.tags = { WALK: p + 'walk_', IDLE: p + 'idle_', ATTACK: p + 'attack_', THRUST: p + 'thrust_', DEATH: p + 'death_' };
  }


  // ── Atacar andando (slash de espada) ────────────────────────────────────────
  // LPC no trae «atacar andando»: mientras dura el slash Y el jugador se mueve, el cuerpo
  // y las armaduras alineadas (`splitLegsOnSlash`) se esconden y en su sitio va una
  // imagen con el frame ya compuesto (torso del slash + piernas del paso) que monta
  // LegSplit, píxel a píxel, una vez por textura. Parado se ve el slash normal entero.
  private legsClones      = new Map<string, Phaser.GameObjects.Image>();
  private legsSplitActive = false;
  private legsSplitDir: Direction = Direction.DOWN;
  /** Paso de andar (en frames, con decimales) que llevan las piernas durante el golpe. */
  private legsPhase = 0;
  private legsLastTime = 0;
  /** Frames por segundo del walk (AnimationService, valor por defecto). */
  private static readonly WALK_FPS = 10;

  status = {
    HP: 100,
    HPMax: 100,
  }

  currentDirection: Direction = Direction.DOWN;
  isAttacking = false;
  private isMoving = false;
  private animationService: AnimationService;

  constructor(

  ) {

  }

  getStatus() {
    return this.status;
  }

  setStatus(v: any) {
    if (!v) return;
    this.status = v;
  }

  applyDamage(amount: number) {
    this.status.HP = Math.max(0, this.status.HP - amount);
    this.status$.next(this.status);
  }

  resetStatus(currentHp: number, maxHp: number) {
    this.status = { HP: currentHp, HPMax: maxHp };
    this.status$.next(this.status);
  }

  death() {
    this.endLegsSplit();   // por si muere a mitad de un slash (deshace el recorte)
    this.sprite.play(this.tags.DEATH + this.getDirection());
  }

  /** Muestra en verde el HP recuperado sobre el sprite, con '+' que flotan hacia arriba. */
  showHealNumber(amount: number): void {
    if (!this.mainScene || !this.sprite || amount <= 0) return;
    const cx   = this.sprite.x;
    const topY = this.sprite.y - this.sprite.displayHeight * 0.9;

    // Número principal "+X"
    spawnFloatingText(this.mainScene, cx, topY, `+${amount}`, {
      fontSize: 30, color: '#3ad12f', stroke: '#0a3d08',
      rise: 42, duration: 900,
    });

    // Pequeñas '+' verdes que suben alrededor del sprite
    for (let i = 0; i < 5; i++) {
      const px = cx + Phaser.Math.Between(-22, 22);
      const py = this.sprite.y - Phaser.Math.Between(0, 30);
      const plus = this.mainScene.add.text(px, py, '+', {
        fontSize:        `${Phaser.Math.Between(14, 22)}px`,
        color:           '#7dff5a',
        fontStyle:       'bold',
        stroke:          '#0a3d08',
        strokeThickness: 3,
      });
      plus.setOrigin(0.5, 1).setDepth(4999).setAlpha(0);
      this.mainScene.tweens.add({
        targets:    plus,
        y:          py - Phaser.Math.Between(40, 70),
        alpha:      { from: 0.9, to: 0 },
        duration:   Phaser.Math.Between(700, 1100),
        delay:      i * 80,
        ease:       'Sine.easeOut',
        onComplete: () => plus.destroy(),
      });
    }
  }

  /* animations */

  setInitialSprites(sprites: any) {
    this.mainScene = sprites.mainScene;
    this.sprite = sprites.sprite;
    this.tilePos = sprites.tilePos;
    this.isAttacking = false;
    this.isMoving = false;
    // Restart de escena: los clones del split viejo ya los destruyó la escena.
    this.legsSplitActive = false;
    this.legsClones.clear();
    this.initSpriteProperties();
    this.initPlayerAnimation();
    // Compuesto de «atacar andando» listo de antemano (si no, tirón en el primer golpe).
    LegSplit.warm(this.mainScene, this.sprite.texture.key);
  }

  initPlayerAnimation() {
    this.animationService.createTopDownRightLeftAnim('WALK', this.tags.WALK, this.texKey, playerAnimations.WALK);
    this.animationService.createTopDownRightLeftAnim('ATTACK', this.tags.ATTACK, this.texKey, playerAnimations.ATTACK, 0);
    this.animationService.createTopDownRightLeftAnim('THRUST', this.tags.THRUST, this.texKey, playerAnimations.THRUST, 0, 13);
    this.animationService.createTopDownRightLeftAnim('IDLE', this.tags.IDLE, this.texKey, playerAnimations.IDLE, -1, 2);
    this.animationService.createTopDownRightLeftAnim('DEATH', this.tags.DEATH, this.texKey, playerAnimations.DEATH, 0);
    this.sprite.play(this.tags.IDLE + Direction.DOWN); // Animación por defecto
  }

  public playerAttack(useThrust = false, timeScale = 1) {
    if (this.isAttacking) return;
    this.isAttacking = true;
    const direction = this.getDirection();
    const tag = useThrust ? this.tags.THRUST : this.tags.ATTACK;
    // Paso en el que iba andando: las piernas del split lo continúan (sin saltito).
    const curKey = this.sprite.anims.currentAnim?.key ?? '';
    const walkProg = curKey === this.tags.WALK + direction ? this.sprite.anims.getProgress() : 0;
    this.sprite.play(tag + direction);
    // Velocidad de ataque: acelera SOLO esta animación y se restaura al terminar
    // (walk/idle comparten el mismo anims manager del sprite). Las capas de equipo
    // van conducidas por el progreso del cuerpo (syncLayers), así que siguen solas.
    this.sprite.anims.timeScale = timeScale;
    // Solo espada (slash): las piernas siguen su marcha mientras el torso ataca.
    if (!useThrust) this.beginLegsSplit(direction, walkProg);
    this.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      this.isAttacking = false;
      this.sprite.anims.timeScale = 1;
      // Al volver a andar, el cuerpo sigue el paso que llevaban las piernas del split.
      const wasSplit = this.legsSplitActive && this.legsSplitDir === this.currentDirection;
      const legsProg = this.walkProgress(this.currentDirection);
      this.endLegsSplit();
      if (this.isMoving) {
        const walkKey = this.tags.WALK + this.currentDirection;
        this.sprite.play(walkKey);
        if (wasSplit) this.sprite.anims.setProgress(legsProg);
      } else {
        this.sprite.play(this.tags.IDLE + this.currentDirection);
      }
    });
  }

  initSpriteProperties() {
    const offsetX = GameScene.TILE_SIZE / 2;
    const offsetY = GameScene.TILE_SIZE;
    this.sprite.setOrigin(0.5, 1);
    this.sprite.setPosition(
      this.tilePos.x * GameScene.TILE_SIZE + offsetX,
      this.tilePos.y * GameScene.TILE_SIZE + offsetY
    );
    this.sprite.setFrame(55);
    this.animationService = new AnimationService(this.mainScene);
  }

  /** ¿Está andando ahora mismo? (las habilidades lanzadas en marcha le siguen). */
  isWalking(): boolean {
    return this.isMoving;
  }

  getPosition(): Phaser.Math.Vector2 {
    return this._posCache.set(this.sprite.x, this.sprite.y);
  }

  setPosition(position: Phaser.Math.Vector2): void {
    this.sprite.setPosition(position.x, position.y);
  }

  setPositionXY(x: number, y: number): void {
    this.sprite.setPosition(x, y);
  }

  stopAnimation(direction: Direction) {
    this.isMoving = false;
    this.currentDirection = direction;
    if (this.isAttacking) return;
    this.sprite.anims.stop();
    this.sprite.play(this.tags.IDLE + direction);
  }

  startAnimation(direction: Direction) {
    this.isMoving = true;
    this.currentDirection = direction;
    if (this.isAttacking) return;
    this.sprite.anims.play(this.tags.WALK + direction);
  }

  getTilePos(): Phaser.Math.Vector2 {
    return this.tilePos.clone();
  }

  setTilePos(tilePosition: Phaser.Math.Vector2): void {
    this.tilePos = tilePosition.clone();
  }

  getDirection() {
    return this.currentDirection;
  }

  // ── Efecto visual del dash ─────────────────────────────────────────────────
  // Estela de imágenes fantasma (cuerpo + capas de equipo con el frame actual)
  // tintadas de azul claro que se desvanecen.
  private dashTrailTimer: Phaser.Time.TimerEvent | null = null;
  private static readonly DASH_GHOST_EVERY_MS = 28;
  private static readonly DASH_GHOST_LIFE_MS  = 260;
  private static readonly DASH_GHOST_TINT     = 0x9fd8ff;

  startDash(): void {
    this.stopDashTrail();
    this.spawnDashGhost();
    this.dashTrailTimer = this.mainScene.time.addEvent({
      delay: Player.DASH_GHOST_EVERY_MS,
      loop: true,
      callback: () => this.spawnDashGhost(),
    });
  }

  endDash(): void {
    this.stopDashTrail();
  }

  private stopDashTrail(): void {
    if (this.dashTrailTimer) {
      this.dashTrailTimer.remove(false);
      this.dashTrailTimer = null;
    }
  }

  private spawnDashGhost(): void {
    const scene = this.mainScene;
    if (!scene || !this.sprite?.active) return;
    const parts: Phaser.GameObjects.Sprite[] = [this.sprite];
    this.layers.forEach(l => { if (l.visible) parts.push(l); });
    for (const src of parts) {
      const frame = src.frame;
      if (!frame) continue;
      const g = scene.add.image(src.x, src.y, frame.texture.key, frame.name);
      g.setOrigin(src.originX, src.originY);
      g.setScale(src.scaleX, src.scaleY);
      g.setFlip(src.flipX, src.flipY);
      g.setDepth(src.depth - 0.5);
      g.setTintFill(Player.DASH_GHOST_TINT);
      g.setAlpha(0.45);
      g.setBlendMode(Phaser.BlendModes.ADD);
      scene.tweens.add({
        targets: g,
        alpha: 0,
        scaleX: src.scaleX * 0.92,
        scaleY: src.scaleY * 0.92,
        duration: Player.DASH_GHOST_LIFE_MS,
        ease: 'Quad.easeOut',
        onComplete: () => g.destroy(),
      });
    }
  }

  getSprite() {
    return this.sprite;
  }

  // ── Capas de equipamiento ──────────────────────────────────────────────────

  addLayer(slotId: string, key: string, depth: number, cfg?: EquipLayerConfig): void {
    this.removeLayer(slotId);
    const offsetY = cfg?.layerOffsetY ?? 0;
    const layer = this.mainScene.add.sprite(this.sprite.x, this.sprite.y + offsetY, key);
    layer.setOrigin(this.sprite.originX, this.sprite.originY);
    const s = cfg?.layerScale ?? this.sprite.scaleX;
    layer.setScale(s, s);
    layer.setDepth(depth);
    if (cfg?.mode === 'anim' && cfg.fallbackAnim && this.mainScene.anims.exists(cfg.fallbackAnim)) {
      layer.play(cfg.fallbackAnim, true);
    }
    this.layers.set(slotId, layer);
    if (cfg) this.layerConfigs.set(slotId, cfg);
    if (cfg?.splitLegsOnSlash) LegSplit.warm(this.mainScene, layer.texture.key);
  }

  removeLayer(slotId: string): void {
    const layer = this.layers.get(slotId);
    if (layer?.active) layer.destroy();
    this.layers.delete(slotId);
    this.layerConfigs.delete(slotId);
    // Si se quita una capa durante un slash, su clon de piernas se va con ella.
    const clone = this.legsClones.get(slotId);
    if (clone?.active) clone.destroy();
    this.legsClones.delete(slotId);
  }

  clearLayers(): void {
    this.layers.clear();
    this.layerConfigs.clear();
    this.legsClones.forEach(p => { if (p?.active) p.destroy(); });
    this.legsClones.clear();
    this.legsSplitActive = false;
  }

  // Spritesheets de equipo LPC parciales (ej. long_knife) solo tienen 21 filas (frames 0-272).
  // El idle del cuerpo usa filas 22-25 (frames 286+), que no existen en esos sheets,
  // generando un error de Phaser cada frame. En idle, usamos el frame 0 de walk de
  // la dirección correspondiente, que sí existe y tiene la pose de reposo correcta.
  private static readonly IDLE_HOLD_FRAME: Record<string, number> = {
    [Direction.UP]:    104,
    [Direction.LEFT]:  117,
    [Direction.DOWN]:  130,
    [Direction.RIGHT]: 143,
  };

  syncLayers(): void {
    // El compuesto de «atacar andando» va aunque el jugador no lleve ninguna capa de
    // equipo, así que se llama antes del early-return de abajo.
    this.updateLegsSplit();
    if (this.layers.size === 0) return;
    if (!this.sprite?.active || !this.sprite.anims?.currentFrame) return;
    const bodyAnimKey = this.sprite.anims.currentAnim?.key ?? '';
    // Las capas se definen contra las claves del jugador ('player_walk_down'…): un aliado
    // traduce las suyas a esas.
    const currentAnimKey = this.texKey !== 'player' && bodyAnimKey.startsWith(this.texKey + '_')
      ? 'player_' + bodyAnimKey.slice(this.texKey.length + 1) : bodyAnimKey;
    const isIdle = currentAnimKey.startsWith(playerTags.IDLE);
    // El ataque del cuerpo puede ser slash (armas) o thrust (bastones); ambos cuentan
    // como "ataque" para el offset oversize y la sincronización por progreso.
    const isAttackAnim = currentAnimKey.startsWith(playerTags.ATTACK) || currentAnimKey.startsWith(playerTags.THRUST);
    this.layers.forEach((layer, slotId) => {
      if (!layer?.active) return;
      const cfg = this.layerConfigs.get(slotId);
      // Offset dinámico: el ataque de estas armas usa una hoja "oversize" (128px,
      // personaje centrado) que necesita +80. Lo basamos en si el cuerpo está
      // atacando (no en el frame ya pintado) para que el offset cambie EN el mismo
      // frame que la textura y no haya salto al empezar/terminar el ataque.
      let offY = cfg?.layerOffsetY ?? 0;
      if (cfg?.oversizeSheetKey && isAttackAnim) {
        offY = cfg.oversizeOffsetY ?? offY;
      }
      layer.setPosition(this.sprite.x, this.sprite.y + offY);
      const baseY = this.sprite.y;
      if (cfg?.depthWhenUp !== undefined) {
        const facingDown = currentAnimKey.endsWith('_down');
        layer.setDepth(baseY + (facingDown ? cfg.depth : cfg.depthWhenUp) - 2);
      } else {
        layer.setDepth(baseY + (cfg?.depth ?? 2) - 2);
      }
      if (cfg?.mode === 'anim' && cfg.playerPrefix && cfg.layerPrefix) {
        const targetKey = currentAnimKey.startsWith(cfg.playerPrefix)
          ? cfg.layerPrefix + currentAnimKey.slice(cfg.playerPrefix.length)
          : (cfg.fallbackAnim ?? '');
        const layerKey       = layer.anims.currentAnim?.key ?? '';
        const isSameKey      = layerKey === targetKey;
        if (isAttackAnim && targetKey && this.mainScene.anims.exists(targetKey)) {
          // Durante el ataque, el arma puede tener distinto nº de frames que el
          // cuerpo (ej. slash de 5 frames vs ataque de 6). En vez de dejar que
          // corra a su ritmo (se queda colgada o se reinicia al final), la
          // conducimos por el progreso del cuerpo cada frame → siempre sincronizada.
          if (!isSameKey) layer.play(targetKey);
          layer.anims.setProgress(this.sprite.anims.getProgress());
        } else {
          const isStillPlaying = layer.anims.isPlaying;
          if (targetKey && (!isSameKey || !isStillPlaying)) {
            const animKey = this.mainScene.anims.exists(targetKey) ? targetKey : (cfg.fallbackAnim ?? '');
            if (animKey) {
              layer.play(animKey);
              if (!isSameKey) {
                layer.anims.setProgress(this.sprite.anims.getProgress());
              }
            }
          }
        }
      } else {
        if (isIdle && !cfg?.fullSheet) {
          const dir = currentAnimKey.slice(playerTags.IDLE.length);
          layer.setFrame(Player.IDLE_HOLD_FRAME[dir] ?? 130);
        } else {
          layer.setFrame(this.sprite.anims.currentFrame.frame.name);
        }
      }
    });
    // Otra vez tras colocar las capas: sus compuestos copian frame y posición ya al día.
    this.updateLegsSplit();
  }

  // ── Atacar andando (slash de espada) ────────────────────────────────────────

  /** Frames del walk de `dir` (9 salvo a la derecha, que usa 8). */
  private walkFrames(dir: Direction): Phaser.Animations.AnimationFrame[] {
    return this.mainScene.anims.get(this.tags.WALK + dir)?.frames ?? [];
  }

  /** Progreso (0..1) del paso que llevan las piernas, para seguirlo al volver a andar. */
  private walkProgress(dir: Direction): number {
    const n = this.walkFrames(dir).length;
    return n > 1 ? Math.min(0.999, (this.legsPhase % n) / (n - 1)) : 0;
  }

  /** Arranca el split. `walkProg` = progreso del paso que llevaba (las piernas siguen
   *  desde ahí, sin saltito). updateLegsSplit() hace el resto cada frame. */
  private beginLegsSplit(dir: Direction, walkProg = 0): void {
    if (!this.sprite?.active) return;
    this.endLegsSplit();                 // limpia un split previo, por si acaso
    this.legsSplitActive = true;
    this.legsSplitDir = dir;
    this.legsPhase = walkProg * Math.max(0, this.walkFrames(dir).length - 1);
    this.legsLastTime = this.mainScene.time.now;
  }

  /** Cada frame durante el slash: andando, cuerpo y armaduras enseñan su frame compuesto
   *  (torso del slash + piernas del paso); parado, el slash normal. */
  private updateLegsSplit(): void {
    if (!this.legsSplitActive || !this.sprite?.active) return;
    const dir = this.legsSplitDir;
    const now = this.mainScene.time.now;
    if (this.isMoving) this.legsPhase += Math.max(0, now - this.legsLastTime) * Player.WALK_FPS / 1000;
    this.legsLastTime = now;

    const frames = this.walkFrames(dir);
    const walkFrame = frames.length ? frames[Math.floor(this.legsPhase) % frames.length].textureFrame : -1;
    const walk = this.isMoving ? LegSplit.walkIndex(dir, walkFrame) : -1;

    this.showComposite('__body__', this.sprite, dir, walk);
    this.layers.forEach((layer, slotId) => {
      if (!layer?.active || !this.layerConfigs.get(slotId)?.splitLegsOnSlash) return;
      this.showComposite(slotId, layer, dir, walk);
    });
  }

  /** Enseña el compuesto de `src` encima de él (y lo esconde con un recorte vacío), o lo
   *  deja como está si no toca: parado, fuera del slash o textura sin piernas (casco). */
  private showComposite(slotId: string, src: Phaser.GameObjects.Sprite, dir: Direction, walk: number): void {
    const slash = walk >= 0 ? LegSplit.slashIndex(dir, src.frame.name) : -1;
    const key = slash >= 0 ? LegSplit.get(this.mainScene, src.texture.key) : null;
    let clone = this.legsClones.get(slotId);
    if (!key) {
      if (src.isCropped) src.setCrop();
      if (clone?.active) clone.setVisible(false);
      return;
    }
    const frame = LegSplit.frame(dir, slash, walk);
    if (!clone?.active) {
      clone = this.mainScene.add.image(src.x, src.y, key, frame);
      // Justo encima de su original en la lista: con la misma profundidad conserva el
      // orden de pintado entre capas (p. ej. un casco sin compuesto sobre el torso).
      const list = this.mainScene.children;
      list.moveTo(clone, Math.min(list.getIndex(src) + 1, list.length - 1));
      this.legsClones.set(slotId, clone);
    } else if (clone.texture.key !== key) {
      clone.setTexture(key, frame);
    } else {
      clone.setFrame(frame);
    }
    clone.setOrigin(src.originX, src.originY);
    // El cuerpo toma la profundidad de su `y` ACTUAL: la escena se la pone al sprite después
    // de syncLayers, así que su .depth va un fotograma atrasado y, andando hacia abajo, la
    // sombra (que ya va con la y nueva) quedaba por encima. Las capas ya vienen al día.
    const depth = src === this.sprite ? src.y : src.depth;
    clone.setPosition(src.x, src.y).setDepth(depth).setScale(src.scaleX, src.scaleY);
    clone.setAlpha(src.alpha).setVisible(src.visible);
    if (src.isTinted) clone.setTint(src.tintTopLeft); else clone.clearTint();
    clone.tintFill = src.tintFill;
    src.setCrop(0, 0, 0, 0);
  }

  /** Termina el split: quita el recorte del cuerpo y capas, y destruye los compuestos. */
  private endLegsSplit(): void {
    if (!this.legsSplitActive && this.legsClones.size === 0) return;
    this.legsSplitActive = false;
    if (this.sprite?.active) this.sprite.setCrop();
    this.layers.forEach(layer => { if (layer?.active) layer.setCrop(); });
    this.legsClones.forEach(p => { if (p?.active) p.destroy(); });
    this.legsClones.clear();
  }

}
