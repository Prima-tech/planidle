import { GameScene } from "src/app/scenes/gamescene/gamescene";
import { Direction } from "../interfaces/Direction";
import { AnimationService } from "src/app/scenes/gamescene/animation.service";
import { playerAnimations, playerTags } from "src/app/scenes/gamescene/constants";
import { EquipLayerConfig } from "./equip-layer-registry";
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

  // ── Split de piernas en el slash de espada ──────────────────────────────────
  // Durante el ataque de espada (slash) andando, el TORSO hace el slash y las PIERNAS
  // siguen su paso (walk si te mueves, idle si no). LPC no trae "atacar andando", así
  // que se compone con trozos rectangulares del frame 64×64 (setCrop), en px de textura:
  //
  //   filas < CUT ............ slash entero (cabeza, torso, brazos)
  //   CUT..CUT+BAND ........... dentro de LEG_BOX → piernas (walk); fuera → manos del slash
  //   filas >= CUT+BAND ....... piernas (walk) enteras (zancada completa)
  //
  // El corte va en la CADERA (antes iba bajo la rodilla: muslos del slash, en guardia, con
  // espinillas de andar → rodillas rotas). La franja deja las manos del slash que bajan
  // junto a la cadera y quita las de andar (sin muñones sueltos). Las piernas se alinean
  // en X con el torso de cada frame (centro de la cabeza), así siguen al cuerpo cuando se
  // inclina en el golpe. Vale para cualquier cuerpo LPC (mismo esqueleto) y las armaduras
  // con `splitLegsOnSlash`.
  private static readonly FRAME_W = 64;
  private static readonly FRAME_H = 64;
  private static readonly CUT = 46;
  private static readonly BAND = 6;
  /** Columnas [x0, x1] de las piernas a la altura de la cadera, por dirección. */
  private static readonly LEG_BOX: Record<string, [number, number]> = {
    up: [22, 41], down: [22, 41], left: [24, 41], right: [22, 39],
  };
  private legsClones     = new Map<string, Phaser.GameObjects.Sprite[]>();
  private legsSplitActive = false;
  private legsSplitDir: Direction = Direction.DOWN;
  private legsOffsetX = 0;
  /** Centro X de la cabeza por textura:frame (para alinear piernas y torso). */
  private static headCenterCache = new Map<string, number>();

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
    this.sprite.play(playerTags.DEATH + this.getDirection());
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
  }

  initPlayerAnimation() {
    this.animationService.createTopDownRightLeftAnim('WALK', playerTags.WALK, 'player', playerAnimations.WALK);
    this.animationService.createTopDownRightLeftAnim('ATTACK', playerTags.ATTACK, 'player', playerAnimations.ATTACK, 0);
    this.animationService.createTopDownRightLeftAnim('THRUST', playerTags.THRUST, 'player', playerAnimations.THRUST, 0, 13);
    this.animationService.createTopDownRightLeftAnim('IDLE', playerTags.IDLE, 'player', playerAnimations.IDLE, -1, 2);
    this.animationService.createTopDownRightLeftAnim('DEATH', playerTags.DEATH, 'player', playerAnimations.DEATH, 0);
    this.sprite.play(playerTags.IDLE + Direction.DOWN); // Animación por defecto
  }

  public playerAttack(useThrust = false, timeScale = 1) {
    if (this.isAttacking) return;
    this.isAttacking = true;
    const direction = this.getDirection();
    const tag = useThrust ? playerTags.THRUST : playerTags.ATTACK;
    this.sprite.play(tag + direction);
    // Velocidad de ataque: acelera SOLO esta animación y se restaura al terminar
    // (walk/idle comparten el mismo anims manager del sprite). Las capas de equipo
    // van conducidas por el progreso del cuerpo (syncLayers), así que siguen solas.
    this.sprite.anims.timeScale = timeScale;
    // Solo espada (slash): las piernas siguen su marcha mientras el torso ataca.
    if (!useThrust) this.beginLegsSplit(direction);
    this.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      this.isAttacking = false;
      this.sprite.anims.timeScale = 1;
      this.endLegsSplit();
      if (this.isMoving) {
        this.sprite.play(playerTags.WALK + this.currentDirection);
      } else {
        this.sprite.play(playerTags.IDLE + this.currentDirection);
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
    this.sprite.play(playerTags.IDLE + direction);
  }

  startAnimation(direction: Direction) {
    this.isMoving = true;
    this.currentDirection = direction;
    if (this.isAttacking) return;
    this.sprite.anims.play(playerTags.WALK + direction);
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
  }

  removeLayer(slotId: string): void {
    const layer = this.layers.get(slotId);
    if (layer?.active) layer.destroy();
    this.layers.delete(slotId);
    this.layerConfigs.delete(slotId);
    // Si se quita una capa durante un slash, su clon de piernas se va con ella.
    this.legsClones.get(slotId)?.forEach(p => { if (p?.active) p.destroy(); });
    this.legsClones.delete(slotId);
  }

  clearLayers(): void {
    this.layers.clear();
    this.layerConfigs.clear();
    this.legsClones.forEach(ps => ps.forEach(p => { if (p?.active) p.destroy(); }));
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
    // Las piernas del slash se animan aunque el jugador no lleve ninguna capa de
    // equipo, así que va antes del early-return de abajo.
    this.updateLegsSplit();
    if (this.layers.size === 0) return;
    if (!this.sprite?.active || !this.sprite.anims?.currentFrame) return;
    const currentAnimKey = this.sprite.anims.currentAnim?.key ?? '';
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
    // Otra vez tras pintar las capas: las manos de las armaduras copian su frame ya al día.
    this.updateLegsSplit();
  }

  // ── Split de piernas (slash de espada) ──────────────────────────────────────

  /** Copia de `src` (textura, frame, origen, escala, profundidad) recortada al
   *  rectángulo (x, y, w, h) del frame. */
  private makePiece(src: Phaser.GameObjects.Sprite, x: number, y: number, w: number, h: number): Phaser.GameObjects.Sprite {
    const p = this.mainScene.add.sprite(src.x, src.y, src.texture.key, src.frame.name);
    p.setOrigin(src.originX, src.originY);
    p.setScale(src.scaleX, src.scaleY);
    p.setDepth(src.depth);
    p.setAlpha(src.alpha);
    p.setCrop(x, y, w, h);
    return p;
  }

  /** Trozos de un sprite: [piernas franja, piernas abajo, mano izq., mano der.]. */
  private makeSplitPieces(src: Phaser.GameObjects.Sprite, dir: Direction): Phaser.GameObjects.Sprite[] {
    const { CUT, BAND, FRAME_W, FRAME_H } = Player;
    const [x0, x1] = Player.LEG_BOX[dir] ?? [22, 41];
    return [
      this.makePiece(src, x0, CUT, x1 - x0 + 1, BAND),
      this.makePiece(src, 0, CUT + BAND, FRAME_W, FRAME_H - CUT - BAND),
      this.makePiece(src, 0, CUT, x0, BAND),
      this.makePiece(src, x1 + 1, CUT, FRAME_W - x1 - 1, BAND),
    ];
  }

  /** Arranca el split: recorta el cuerpo (y armaduras alineadas) por la cadera y crea
   *  sus trozos de piernas y manos. updateLegsSplit() los mueve cada frame. */
  private beginLegsSplit(dir: Direction): void {
    if (!this.sprite?.active) return;
    this.endLegsSplit();                 // limpia un split previo, por si acaso
    this.legsSplitActive = true;
    this.legsSplitDir = dir;
    this.legsOffsetX = 0;
    const cropUpper = (s: Phaser.GameObjects.Sprite) => s.setCrop(0, 0, Player.FRAME_W, Player.CUT);

    cropUpper(this.sprite);
    this.legsClones.set('__body__', this.makeSplitPieces(this.sprite, dir));
    this.layers.forEach((layer, slotId) => {
      const cfg = this.layerConfigs.get(slotId);
      if (!cfg?.splitLegsOnSlash || !layer?.active) return;
      cropUpper(layer);
      this.legsClones.set(slotId, this.makeSplitPieces(layer, dir));
    });
  }

  /** Centro X (px de frame) de la cabeza: media de las columnas opacas de las filas
   *  10-23. Se cachea por textura:frame. OJO rendimiento: NUNCA textures.getPixelAlpha
   *  píxel a píxel (~0,15 ms cada uno → ~140 ms de parón por frame nuevo = tirones):
   *  se copia la franja de la cabeza a un canvas pequeño y se lee de UNA vez. */
  private static headCanvas: CanvasRenderingContext2D | null = null;
  private headCenter(textureKey: string, frame: string | number): number {
    const id = `${textureKey}:${frame}`;
    const cached = Player.headCenterCache.get(id);
    if (cached !== undefined) return cached;
    const Y0 = 10, ROWS = 14, W = Player.FRAME_W;
    let c = W / 2;
    try {
      const fr = this.mainScene.textures.getFrame(textureKey, frame);
      const img = fr?.source?.image as CanvasImageSource | undefined;
      if (!Player.headCanvas) {
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = ROWS;
        Player.headCanvas = cv.getContext('2d', { willReadFrequently: true });
      }
      const ctx = Player.headCanvas;
      if (fr && img && ctx) {
        ctx.clearRect(0, 0, W, ROWS);
        ctx.drawImage(img, fr.cutX, fr.cutY + Y0, W, ROWS, 0, 0, W, ROWS);
        const d = ctx.getImageData(0, 0, W, ROWS).data;
        let sum = 0, n = 0;
        for (let i = 3, p = 0; i < d.length; i += 4, p++) {
          if (d[i] > 10) { sum += p % W; n++; }
        }
        if (n) c = sum / n;
      }
    } catch { /* sin lectura de píxeles: piernas sin desplazar */ }
    Player.headCenterCache.set(id, c);
    return c;
  }

  /** Cada frame durante el slash: piernas con walk/idle (alineadas con el torso) y manos
   *  con el frame del slash. Posición y profundidad salen de la `y` ACTUAL del cuerpo
   *  (como syncLayers), no del `.depth` de la capa, que va un frame retrasado. */
  private updateLegsSplit(): void {
    if (!this.legsSplitActive) return;
    const dir = this.legsSplitDir;
    const moving = this.isMoving;
    const bodyScale = this.sprite.scaleX;
    const alpha = this.sprite.alpha;
    const baseX = this.sprite.x;
    const baseY = this.sprite.y;

    const body = this.legsClones.get('__body__');
    if (body?.[0]?.active) {
      const legsKey = (moving ? playerTags.WALK : playerTags.IDLE) + dir;
      this.driveLegs(body[0], legsKey, baseX, baseY, baseY, bodyScale, alpha);
      // Desplazamiento de las piernas: lo que el torso del slash se separa de su sitio.
      this.legsOffsetX = Math.round(
        this.headCenter(this.sprite.texture.key, this.sprite.frame.name)
        - this.headCenter(body[0].texture.key, body[0].frame.name)) * bodyScale;
      this.placePieces(body, this.sprite, baseX, baseY, baseY, bodyScale, alpha, this.legsOffsetX);
    }
    const prog = body?.[0]?.anims?.getProgress?.() ?? 0;

    this.legsClones.forEach((pieces, slotId) => {
      if (slotId === '__body__' || !pieces[0]?.active) return;
      const cfg = this.layerConfigs.get(slotId);
      const layer = this.layers.get(slotId);
      if (!cfg?.layerPrefix || !layer?.active) return;
      const offY  = cfg.layerOffsetY ?? 0;
      const depth = baseY + ((cfg.depth ?? 2) - 2);    // misma fórmula que syncLayers
      const scale = cfg.layerScale ?? bodyScale;
      const key   = cfg.layerPrefix + (moving ? 'walk_' : 'idle_') + dir;
      this.driveLegs(pieces[0], key, baseX, baseY + offY, depth, scale, alpha, prog);
      this.placePieces(pieces, layer, baseX, baseY + offY, depth, scale, alpha, this.legsOffsetX);
    });
  }

  /** Coloca los trozos: [1] copia el frame de piernas de [0] y va desplazado como él;
   *  las manos ([2], [3]) copian el frame del slash de `upper` y van con el torso. */
  private placePieces(
    pieces: Phaser.GameObjects.Sprite[], upper: Phaser.GameObjects.Sprite,
    x: number, y: number, depth: number, scale: number, alpha: number, legsDx: number,
  ): void {
    const [band, low, handL, handR] = pieces;
    band.setX(x + legsDx);
    if (low?.active) {
      low.setFrame(band.frame.name, false, false);
      low.setPosition(x + legsDx, y).setDepth(depth).setScale(scale, scale).setAlpha(alpha);
    }
    for (const h of [handL, handR]) {
      if (!h?.active) continue;
      h.setFrame(upper.frame.name, false, false);
      // Las manos van por ENCIMA de las piernas (en el slash están delante de la cadera).
      h.setPosition(x, y).setDepth(depth + 0.01).setScale(scale, scale).setAlpha(alpha);
    }
  }

  /** Coloca el trozo de piernas y le pone la animación walk/idle correspondiente. */
  private driveLegs(
    clone: Phaser.GameObjects.Sprite, animKey: string,
    x: number, y: number, depth: number, scale: number, alpha: number,
    syncProgress?: number,
  ): void {
    clone.setPosition(x, y);
    clone.setDepth(depth);
    clone.setScale(scale, scale);
    clone.setAlpha(alpha);
    if (this.mainScene.anims.exists(animKey)) {
      if (clone.anims.currentAnim?.key !== animKey) clone.play(animKey);
      if (syncProgress !== undefined && clone.anims.currentAnim) {
        clone.anims.setProgress(syncProgress);
      }
    }
  }

  /** Termina el split: quita el recorte del cuerpo y capas, y destruye los trozos. */
  private endLegsSplit(): void {
    if (!this.legsSplitActive && this.legsClones.size === 0) return;
    this.legsSplitActive = false;
    if (this.sprite?.active) this.sprite.setCrop();
    this.layers.forEach(layer => { if (layer?.active) layer.setCrop(); });
    this.legsClones.forEach(ps => ps.forEach(p => { if (p?.active) p.destroy(); }));
    this.legsClones.clear();
  }

}
